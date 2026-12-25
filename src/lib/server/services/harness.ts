import "server-only";
import { createHash } from "node:crypto";
import { runLifeManager, type Briefing, type ManagerResult, type RankedRec, type Voice } from "@/lib/harness/orchestrator";
import { callerFromEnv, providerFromEnv } from "@/lib/harness/provider";
import { loadAgentSpecs, loadSkillSpecs } from "@/lib/harness/specs";
import type { FinanceSummary, GoalRow, ToolEnv } from "@/lib/harness/tools";
import { AGENT_IDS, type AgentId } from "@/lib/harness/types";
import { localClock, localDate, startOfLocalDay } from "@/lib/shared/time";
import type { Q } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { activityFacts, startBreak, tickActivity } from "./activity";
import { listGoals } from "./goals";
import { getToday, savePlan, startFocus } from "./lifeos";
import { memoriesForTool } from "./memory";
import { today, type Ctx } from "./progress";
import { getReview, recentDigests, writeReview } from "./reviews";

const HOUR = 3_600_000;
const DAY_TOKEN_BUDGET = () => {
  const n = Number(process.env.LIFEOS_LLM_DAILY_TOKEN_BUDGET ?? 20_000);
  return Number.isFinite(n) ? n : 20_000;
};

// ── Where the agents' tools read from ───────────────────────────────────────

export function buildEnv(ctx: Ctx): ToolEnv {
  const clock = localClock(ctx.now);
  const date = today(ctx);
  const q = ctx.sql;
  return {
    now: ctx.now.getTime(),
    date,
    localMinute: clock.hour * 60 + clock.minute,
    today: () => getToday(ctx),
    async activity() {
      const f = await activityFacts(ctx);
      return { enabled: f.enabled, fresh: f.fresh, summary: f.summary, recovery: f.recovery, recoveryInput: f.recoveryInput, nudgesToday: f.nudgesToday };
    },
    async goals(): Promise<GoalRow[]> {
      // Progress comes from the real records (vault balances, logged weight, workouts), not a typed-in number.
      const list = await listGoals(q, ctx.playerId, date);
      return list
        .filter((g) => g.status === "active")
        .slice(0, 20)
        .map((g) => ({ id: g.id, title: g.title, pillar: g.pillar, targetDate: g.targetDate, progressPct: Math.round(g.progress * 100) }));
    },
    async finance(): Promise<FinanceSummary> {
      const [e] = await q<{ n: number; total: number }[]>`
        select count(*)::int as n, coalesce(sum(amount_cents), 0)::bigint as total
        from finance_entries where player_id = ${ctx.playerId} and occurred_on = ${date} and kind = 'expense' and deleted_at is null
      `;
      const savings = await q<{ id: string; name: string; saved: number; target: number; target_date: string | null }[]>`
        select g.id, g.name, coalesce(sum(l.amount_cents), 0)::bigint as saved, g.target_cents as target, g.target_date::text
        from savings_goals g left join savings_ledger l on l.goal_id = g.id
        where g.player_id = ${ctx.playerId} group by g.id order by g.sort_order, g.created_at
      `;
      return {
        expenseEntriesToday: e.n,
        expensesTodayCents: e.total,
        savings: savings.map((s) => ({ id: s.id, name: s.name, savedCents: s.saved, targetCents: s.target, targetDate: s.target_date })),
      };
    },
    // Only context you have confirmed. Imported, unconfirmed text never reaches an agent.
    context: () => q<{ id: string; kind: string; body: string }[]>`select id, kind, body from context_items where player_id = ${ctx.playerId} and verified order by kind, created_at limit 100`,
    async wellbeing() {
      const [r] = await q<{ sleep_minutes: number | null }[]>`select sleep_minutes from wellbeing_checkins where player_id = ${ctx.playerId} and local_date = ${date}`;
      return r ? { sleepMinutes: r.sleep_minutes } : null;
    },
    memories: (query, limit) => memoriesForTool(q, ctx.playerId, query, limit, ctx.now.getTime()),
    recentReviews: (days) => recentDigests(q, ctx.playerId, days),
    async yesterday() {
      const d = new Date(`${date}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      const r = await getReview(q, ctx.playerId, d.toISOString().slice(0, 10));
      if (!r) return null;
      const tr = r.timeAllocation.tracked;
      return {
        date: r.date,
        score: r.score,
        provisional: r.provisional,
        tasksDone: r.tasksDone,
        tasksPlanned: r.tasksPlanned,
        focusMinutes: r.timeAllocation.focusMinutes,
        focusTargetMinutes: r.timeAllocation.focusTargetMinutes,
        distractionMinutes: tr ? tr.distractionMinutes : null,
        budgetMinutes: tr ? tr.budgetMinutes : null,
        accomplishments: r.accomplishments.slice(0, 5),
        remaining: r.remaining.slice(0, 5),
        doneHours: r.doneHours,
      };
    },
  };
}

// ── What you have told us about the suggestions ─────────────────────────────

async function feedbackSignals(q: Q, playerId: string, date: string, now: Date) {
  const dismissed = await q<{ rec_key: string }[]>`
    select rec_key from agent_recommendations where player_id = ${playerId} and status = 'dismissed' and rec_key like ${"%:" + date}
  `;
  const since = new Date(now.getTime() - 14 * 24 * HOUR);
  const tally = await q<{ agent_id: string; kind: string; no: number; yes: number }[]>`
    select agent_id, kind,
           count(*) filter (where status = 'dismissed')::int as no,
           count(*) filter (where status = 'accepted')::int as yes
    from agent_recommendations where player_id = ${playerId} and created_at >= ${since}
    group by agent_id, kind
  `;
  const suppressed = new Set(tally.filter((t) => t.no >= 3 && t.yes === 0).map((t) => `${t.agent_id}:${t.kind}`));
  return { dismissedIds: new Set(dismissed.map((d) => d.rec_key)), suppressedKinds: suppressed };
}

export async function tokensUsedToday(q: Q, playerId: string, now: Date) {
  const [r] = await q<{ tokens: number; cost: number }[]>`
    select coalesce(sum(tokens_in + tokens_out), 0)::int as tokens, coalesce(sum(cost_micros), 0)::bigint as cost
    from agent_runs where player_id = ${playerId} and started_at >= ${startOfLocalDay(localDate(now))}
  `;
  return { tokens: r.tokens, costMicros: Number(r.cost) };
}

// ── Running the agents and keeping a record ─────────────────────────────────

export interface Trigger {
  type: string;
  key: string;
}

export async function runHarness(ctx: Ctx, trigger: Trigger, opts: { briefing?: Briefing } = {}): Promise<ManagerResult> {
  const date = today(ctx);
  const used = await tokensUsedToday(ctx.sql, ctx.playerId, ctx.now);
  const llm = callerFromEnv(process.env, Math.max(0, DAY_TOKEN_BUDGET() - used.tokens));
  const signals = await feedbackSignals(ctx.sql, ctx.playerId, date, ctx.now);
  const result = await runLifeManager(buildEnv(ctx), llm, loadAgentSpecs(), loadSkillSpecs(), { ...signals, briefing: opts.briefing ?? null });
  await record(ctx, trigger, result);
  return result;
}

async function record(ctx: Ctx, trigger: Trigger, result: ManagerResult) {
  const date = today(ctx);
  await ctx.sql.begin(async (tx) => {
    await tx`select id from players where id = ${ctx.playerId} for update`;
    const t = tx as unknown as Q;
    const runIds = new Map<AgentId, string>();
    for (const run of result.runs) {
      const decisions =
        run.agentId === "life-manager" ? { suppressed: result.suppressed, deferred: result.deferred, conflicts: result.conflicts, voices: result.voices } : {};
      const [row] = await t<{ id: string }[]>`
        insert into agent_runs (player_id, agent_id, trigger_type, trigger_key, status, mode, started_at, finished_at, steps, evidence, decisions, model, tokens_in, tokens_out, cost_micros, retries, error)
        values (${ctx.playerId}, ${run.agentId}, ${trigger.type}, ${trigger.key}, ${run.status}, ${run.mode}, ${ctx.now}, now(), ${run.steps},
                ${tx.json(run.evidence as never)}, ${tx.json(decisions as never)}, ${run.model}, ${run.tokensIn}, ${run.tokensOut}, ${run.costMicros}, ${run.retries}, ${run.error})
        on conflict (player_id, agent_id, trigger_key) do update set
          status = excluded.status, mode = excluded.mode, finished_at = excluded.finished_at, steps = excluded.steps, evidence = excluded.evidence,
          decisions = excluded.decisions, model = excluded.model, tokens_in = excluded.tokens_in, tokens_out = excluded.tokens_out,
          cost_micros = excluded.cost_micros, retries = excluded.retries, error = excluded.error
        returning id
      `;
      runIds.set(run.agentId, row.id);
      await t`delete from skill_executions where run_id = ${row.id}`;
      await t`delete from tool_calls where run_id = ${row.id}`;
      for (const s of run.skills) {
        await t`insert into skill_executions (run_id, player_id, skill, ok, denied, ms, summary, error) values (${row.id}, ${ctx.playerId}, ${s.skill}, ${s.ok}, ${s.denied}, ${s.ms}, ${s.summary}, ${s.error})`;
      }
      for (const c of run.tools) {
        await t`insert into tool_calls (run_id, player_id, tool, args, ok, denied, ms, error) values (${row.id}, ${ctx.playerId}, ${c.tool}, ${tx.json((c.args ?? {}) as never)}, ${c.ok}, ${c.denied}, ${c.ms}, ${c.error})`;
      }
    }

    const live = new Set<string>();
    for (const r of result.recommendations) {
      live.add(r.id);
      await t`
        insert into agent_recommendations (player_id, run_id, agent_id, rec_key, kind, action, reason, evidence_ids, goal, estimated_minutes, priority, confidence,
                                           requires_confirmation, task_id, payload, rank, status, expires_at, created_at)
        values (${ctx.playerId}, ${runIds.get(r.agentId) ?? null}, ${r.agentId}, ${r.id}, ${r.kind}, ${r.action}, ${r.reason}, ${tx.json(r.evidenceIds)}, ${r.goal},
                ${r.estimatedMinutes}, ${r.priority}, ${r.confidence}, ${r.requiresConfirmation}, ${r.taskId}, ${r.payload === undefined ? null : tx.json(r.payload as never)},
                ${r.rank}, 'pending', ${new Date(r.expiresAt)}, ${ctx.now})
        on conflict (player_id, rec_key) do update set
          run_id = excluded.run_id, action = excluded.action, reason = excluded.reason, evidence_ids = excluded.evidence_ids, goal = excluded.goal,
          estimated_minutes = excluded.estimated_minutes, priority = excluded.priority, confidence = excluded.confidence, payload = excluded.payload,
          rank = excluded.rank, expires_at = excluded.expires_at, defer_reason = null,
          status = case when agent_recommendations.status in ('superseded', 'deferred', 'expired') then 'pending' else agent_recommendations.status end
      `;
    }
    // What the Life Manager set aside is kept, with the reason, so you can see why.
    const deferredRecs = new Map<string, { reason: string }>(result.deferred.map((d) => [d.recId, { reason: d.reason }]));
    for (const run of result.runs) {
      for (const r of run.recommendations) {
        const d = deferredRecs.get(r.id);
        if (!d || live.has(r.id)) continue;
        live.add(r.id);
        await t`
          insert into agent_recommendations (player_id, run_id, agent_id, rec_key, kind, action, reason, evidence_ids, goal, estimated_minutes, priority, confidence,
                                             requires_confirmation, task_id, payload, rank, status, defer_reason, expires_at, created_at)
          values (${ctx.playerId}, ${runIds.get(r.agentId) ?? null}, ${r.agentId}, ${r.id}, ${r.kind}, ${r.action}, ${r.reason}, ${tx.json(r.evidenceIds)}, ${r.goal},
                  ${r.estimatedMinutes}, ${r.priority}, ${r.confidence}, ${r.requiresConfirmation}, ${r.taskId}, ${r.payload === undefined ? null : tx.json(r.payload as never)},
                  0, 'deferred', ${d.reason}, ${new Date(r.expiresAt)}, ${ctx.now})
          on conflict (player_id, rec_key) do update set
            status = case when agent_recommendations.status = 'pending' then 'deferred' else agent_recommendations.status end,
            defer_reason = case when agent_recommendations.status = 'pending' then ${d.reason} else agent_recommendations.defer_reason end
        `;
      }
    }
    // Older suggestions from today that nobody proposed this time are replaced, and stale ones expire.
    await t`
      update agent_recommendations set status = 'superseded', resolved_at = ${ctx.now}
      where player_id = ${ctx.playerId} and status = 'pending' and rec_key like ${"%:" + date} and rec_key <> all(${[...live]})
    `;
    await t`update agent_recommendations set status = 'expired', resolved_at = ${ctx.now} where player_id = ${ctx.playerId} and status = 'pending' and expires_at < ${ctx.now}`;
  });
}

// ── The pet's voice ─────────────────────────────────────────────────────────

/**
 * What each specialist last said today, through the pet, if that suggestion is still open.
 * A line about something you already did or turned down is not repeated.
 */
export async function mentorVoices(q: Q, playerId: string, now: Date): Promise<{ pillar: string; say: string }[]> {
  const [run] = await q<{ voices: Voice[] | null }[]>`
    select decisions -> 'voices' as voices from agent_runs
    where player_id = ${playerId} and agent_id = 'life-manager' and finished_at >= ${startOfLocalDay(localDate(now))}
    order by finished_at desc limit 1
  `;
  const voices = run?.voices ?? [];
  if (!voices.length) return [];
  const open = await q<{ rec_key: string }[]>`
    select rec_key from agent_recommendations
    where player_id = ${playerId} and rec_key = any(${voices.map((v) => v.recId)}) and status in ('pending', 'deferred')
  `;
  const live = new Set(open.map((o) => o.rec_key));
  return voices.filter((v) => live.has(v.recId)).map((v) => ({ pillar: v.pillar, say: v.say }));
}

/**
 * The board keeps the agents awake when no browser tab is open: at most once a minute per
 * player, after its answer has been sent, so a slow model never delays the screen.
 */
const lastWake = new Map<string, number>();
export async function wakeAgents(ctx: Ctx, activity: Parameters<typeof tickActivity>[1] = {}) {
  const last = lastWake.get(ctx.playerId) ?? 0;
  if (ctx.now.getTime() - last < 60_000) return;
  lastWake.set(ctx.playerId, ctx.now.getTime());
  try {
    // Read new activity too, so distraction reminders reach the board with no dashboard open.
    // It does nothing while tracking is switched off.
    await tickActivity(ctx, activity);
  } catch {
    // No activity is not a reason to stop the agents.
  }
  try {
    await processEvents(ctx);
  } catch {
    // The agents are a helper. The board works without them.
  }
}

// ── Events: things that happen, and wake the agents ─────────────────────────

interface DetectedEvent {
  key: string;
  type: string;
  payload: Record<string, string | number>;
}

async function detectEvents(ctx: Ctx): Promise<DetectedEvent[]> {
  const date = today(ctx);
  const q = ctx.sql;
  const clock = localClock(ctx.now);
  const minute = clock.hour * 60 + clock.minute;
  const events: DetectedEvent[] = [];

  const done = await q<{ id: string; pillar: string }[]>`
    select id, pillar from daily_quests where player_id = ${ctx.playerId} and local_date = ${date} and status = 'done' order by completed_at
  `;
  const winSeen = new Set<string>();
  for (const d of done) {
    events.push({ key: `task_completed:${d.id}`, type: "task_completed", payload: { taskId: d.id } });
    if (!winSeen.has(d.pillar)) {
      winSeen.add(d.pillar);
      events.push({ key: `daily_win_completed:${d.pillar}:${date}`, type: "daily_win_completed", payload: { pillar: d.pillar } });
    }
  }
  const sessions = await q<{ id: string; status: string }[]>`select id, status from focus_sessions where player_id = ${ctx.playerId} and local_date = ${date}`;
  for (const s of sessions) {
    events.push({ key: `focus_started:${s.id}`, type: "focus_started", payload: { sessionId: s.id } });
    if (s.status === "completed") events.push({ key: `focus_completed:${s.id}`, type: "focus_completed", payload: { sessionId: s.id } });
  }
  const nudges = await q<{ id: string }[]>`select id from intervention_events where player_id = ${ctx.playerId} and created_at >= ${startOfLocalDay(localDate(ctx.now))}`;
  for (const n of nudges) events.push({ key: `distraction_threshold_exceeded:${n.id}`, type: "distraction_threshold_exceeded", payload: { interventionId: n.id } });
  const [rev] = await q<{ n: number; last: string | null }[]>`select count(*)::int as n, max(id)::text as last from plan_revisions where player_id = ${ctx.playerId} and local_date = ${date}`;
  if (rev.n > 0) events.push({ key: `schedule_changed:${date}:${rev.last}`, type: "schedule_changed", payload: { revisions: rev.n } });
  const goals = await q<{ id: string; target_date: string }[]>`
    select id, target_date::text from goals where player_id = ${ctx.playerId} and status = 'active' and target_date between ${date}::date and (${date}::date + 3)
  `;
  for (const g of goals) events.push({ key: `deadline_approaching:${g.id}:${date}`, type: "deadline_approaching", payload: { goalId: g.id, targetDate: g.target_date } });

  const [plan] = await q<{ bedtime_minute: number }[]>`select bedtime_minute from day_plans where player_id = ${ctx.playerId} and local_date = ${date}`;
  const bedtime = plan?.bedtime_minute ?? 22 * 60 + 30;
  if (minute >= 6 * 60 && minute < 12 * 60) events.push({ key: `morning_briefing:${date}`, type: "morning_briefing", payload: {} });
  if (minute >= bedtime - 120) events.push({ key: `evening_review:${date}`, type: "evening_review", payload: {} });
  return events;
}

/**
 * Record new events (each real-world event only once), then run the agents once for the batch.
 * If the run fails the events stay unprocessed and the next tick tries again.
 */
export async function processEvents(ctx: Ctx): Promise<{ events: string[]; ran: boolean }> {
  const date = today(ctx);
  for (const e of await detectEvents(ctx)) {
    await ctx.sql`
      insert into harness_events (player_id, key, type, payload, created_at)
      values (${ctx.playerId}, ${e.key}, ${e.type}, ${ctx.sql.json(e.payload)}, ${ctx.now})
      on conflict (player_id, key) do nothing
    `;
  }
  const pending = await ctx.sql<{ id: string; key: string; type: string }[]>`
    select id, key, type from harness_events
    where player_id = ${ctx.playerId} and processed_at is null and created_at >= ${new Date(ctx.now.getTime() - 6 * HOUR)} order by created_at, key
  `;
  if (!pending.length) return { events: [], ran: false };
  const types = new Set(pending.map((p) => p.type));
  const briefing: Briefing = types.has("evening_review") ? "evening" : types.has("morning_briefing") ? "morning" : null;
  const key = `events:${createHash("sha256").update(pending.map((p) => p.key).join("|")).digest("hex").slice(0, 16)}`;
  const result = await runHarness(ctx, { type: [...types][0], key }, { briefing });
  if (briefing === "evening") {
    const reflection = reflectionOf(result);
    await writeReview(ctx, { reflection, finalise: true });
  }
  await ctx.sql`update harness_events set processed_at = ${ctx.now} where id = any(${pending.map((p) => p.id)})`;
  void date;
  return { events: pending.map((p) => p.key), ran: true };
}

function reflectionOf(result: ManagerResult): { text: string; source: "rules" | "model" } | null {
  const rec = result.recommendations.find((r) => r.action === "Evening review");
  const p = rec?.payload as { text?: string; source?: "rules" | "model" } | undefined;
  return p?.text ? { text: p.text, source: p.source ?? "rules" } : null;
}

/** "Write my daily review now" from the page: run the agents for the evening, then store the review. */
export async function runDailyReview(ctx: Ctx, finalise: boolean) {
  const key = `daily_review_requested:${ctx.now.getTime()}`;
  const result = await runHarness(ctx, { type: "daily_review_requested", key }, { briefing: "evening" });
  return writeReview(ctx, { reflection: reflectionOf(result), finalise });
}

// ── Reading it back ─────────────────────────────────────────────────────────

export interface SuggestionView {
  id: string;
  agentId: AgentId;
  kind: string;
  action: string;
  reason: string;
  evidenceIds: string[];
  goal: string;
  estimatedMinutes: number;
  priority: "low" | "normal" | "high";
  confidence: number;
  requiresConfirmation: boolean;
  status: string;
  deferReason: string | null;
  expiresAt: string;
  taskId: string | null;
  rank: number;
  payload: unknown;
}

interface RecRow {
  id: string;
  agent_id: AgentId;
  kind: string;
  action: string;
  reason: string;
  evidence_ids: string[];
  goal: string;
  estimated_minutes: number;
  priority: "low" | "normal" | "high";
  confidence: number;
  requires_confirmation: boolean;
  status: string;
  defer_reason: string | null;
  expires_at: Date;
  task_id: string | null;
  rank: number;
  payload: unknown;
}
const toView = (r: RecRow): SuggestionView => ({
  id: r.id,
  agentId: r.agent_id,
  kind: r.kind,
  action: r.action,
  reason: r.reason,
  evidenceIds: r.evidence_ids,
  goal: r.goal,
  estimatedMinutes: r.estimated_minutes,
  priority: r.priority,
  confidence: r.confidence,
  requiresConfirmation: r.requires_confirmation,
  status: r.status,
  deferReason: r.defer_reason,
  expiresAt: r.expires_at.toISOString(),
  taskId: r.task_id,
  rank: r.rank,
  payload: r.payload,
});

const REC_COLUMNS = (q: Q) => q`id, agent_id, kind, action, reason, evidence_ids, goal, estimated_minutes, priority, confidence, requires_confirmation, status, defer_reason, expires_at, task_id, rank, payload`;

/** Open suggestions for the Today page, best first. Reflections and facts are not "suggestions". */
export async function listSuggestions(q: Q, playerId: string, now: Date, limit = 4): Promise<SuggestionView[]> {
  const rows = await q<RecRow[]>`
    select ${REC_COLUMNS(q)} from agent_recommendations
    where player_id = ${playerId} and status = 'pending' and expires_at > ${now} and kind not in ('info', 'reflect')
    order by rank desc, created_at desc limit ${limit}
  `;
  return rows.map(toView);
}

export async function briefingsToday(q: Q, playerId: string, now: Date): Promise<SuggestionView[]> {
  const rows = await q<RecRow[]>`
    select ${REC_COLUMNS(q)} from agent_recommendations
    where player_id = ${playerId} and kind = 'reflect' and status <> 'dismissed' and created_at >= ${startOfLocalDay(localDate(now))} order by created_at desc limit 3
  `;
  return rows.map(toView);
}

export async function recentRecommendations(q: Q, playerId: string, limit = 30): Promise<SuggestionView[]> {
  const rows = await q<RecRow[]>`
    select ${REC_COLUMNS(q)} from agent_recommendations where player_id = ${playerId} order by created_at desc, rank desc limit ${limit}
  `;
  return rows.map(toView);
}

export async function agentsOverview(ctx: Ctx) {
  const q = ctx.sql;
  const specs = loadAgentSpecs();
  const provider = providerFromEnv();
  const since = startOfLocalDay(localDate(ctx.now));
  const used = await tokensUsedToday(q, ctx.playerId, ctx.now);

  const last = await q<
    { agent_id: AgentId; id: string; status: string; mode: string; started_at: Date; steps: number; error: string | null; model: string | null; tokens: number; cost: number; retries: number }[]
  >`
    select distinct on (agent_id) agent_id, id, status, mode, started_at, steps, error, model, (tokens_in + tokens_out)::int as tokens, cost_micros::bigint as cost, retries
    from agent_runs where player_id = ${ctx.playerId} order by agent_id, started_at desc
  `;
  const pending = await q<{ agent_id: AgentId; n: number }[]>`
    select agent_id, count(*)::int as n from agent_recommendations
    where player_id = ${ctx.playerId} and status = 'pending' and expires_at > ${ctx.now} and kind not in ('info', 'reflect') group by agent_id
  `;
  const pendingBy = new Map(pending.map((p) => [p.agent_id, p.n]));
  const lastBy = new Map(last.map((l) => [l.agent_id, l]));

  const agents = AGENT_IDS.map((id) => {
    const spec = specs.get(id);
    const run = lastBy.get(id);
    let state: "running" | "waiting" | "idle" | "unavailable" = "idle";
    if (!spec) state = "unavailable";
    else if (run?.status === "running") state = "running";
    else if (run?.status === "failed") state = "unavailable";
    else if ((pendingBy.get(id) ?? 0) > 0) state = "waiting";
    return {
      id,
      name: spec?.name ?? id,
      purpose: spec?.purpose ?? "",
      tools: spec?.tools ?? [],
      skills: spec?.skills ?? [],
      triggers: spec?.triggers ?? [],
      state,
      pending: pendingBy.get(id) ?? 0,
      lastRun: run
        ? { id: run.id, status: run.status, mode: run.mode, at: run.started_at.toISOString(), steps: run.steps, error: run.error, model: run.model, tokens: run.tokens, costMicros: Number(run.cost), retries: run.retries }
        : null,
    };
  });

  const runs = await q<
    { id: string; agent_id: AgentId; trigger_type: string; status: string; mode: string; started_at: Date; steps: number; tokens: number; cost: number; error: string | null; skills: number; tools: number; denied: number }[]
  >`
    select r.id, r.agent_id, r.trigger_type, r.status, r.mode, r.started_at, r.steps, (r.tokens_in + r.tokens_out)::int as tokens, r.cost_micros::bigint as cost, r.error,
           (select count(*)::int from skill_executions s where s.run_id = r.id) as skills,
           (select count(*)::int from tool_calls c where c.run_id = r.id) as tools,
           ((select count(*)::int from skill_executions s where s.run_id = r.id and s.denied) + (select count(*)::int from tool_calls c where c.run_id = r.id and c.denied)) as denied
    from agent_runs r where r.player_id = ${ctx.playerId} and r.started_at >= ${new Date(ctx.now.getTime() - 3 * 24 * HOUR)} order by r.started_at desc limit 25
  `;
  const [week] = await q<{ runs: number; failed: number; tokens: number; cost: number }[]>`
    select count(*)::int as runs, count(*) filter (where status in ('failed', 'degraded'))::int as failed,
           coalesce(sum(tokens_in + tokens_out), 0)::int as tokens, coalesce(sum(cost_micros), 0)::bigint as cost
    from agent_runs where player_id = ${ctx.playerId} and started_at >= ${new Date(ctx.now.getTime() - 7 * 24 * HOUR)}
  `;
  void since;
  return {
    provider: provider ? { mode: "llm" as const, id: provider.id, model: provider.model } : { mode: "deterministic" as const, id: null, model: null },
    budget: { dailyTokens: DAY_TOKEN_BUDGET(), usedTokens: used.tokens, usedCostMicros: used.costMicros },
    week: { runs: week.runs, problems: week.failed, tokens: week.tokens, costMicros: Number(week.cost) },
    agents,
    runs: runs.map((r) => ({ id: r.id, agentId: r.agent_id, trigger: r.trigger_type, status: r.status, mode: r.mode, at: r.started_at.toISOString(), steps: r.steps, tokens: r.tokens, costMicros: Number(r.cost), error: r.error, skills: r.skills, tools: r.tools, denied: r.denied })),
    recommendations: await recentRecommendations(q, ctx.playerId),
  };
}

export async function runDetail(q: Q, playerId: string, runId: string) {
  const [run] = await q<{ id: string; agent_id: string; status: string; trigger_type: string; evidence: unknown; decisions: unknown; error: string | null; started_at: Date }[]>`
    select id, agent_id, status, trigger_type, evidence, decisions, error, started_at from agent_runs where id = ${runId} and player_id = ${playerId}
  `;
  if (!run) throw notFound("Run not found");
  const skills = await q`select skill, ok, denied, ms, summary, error from skill_executions where run_id = ${runId} order by created_at, id`;
  const tools = await q`select tool, args, ok, denied, ms, error from tool_calls where run_id = ${runId} order by created_at, id`;
  return { id: run.id, agentId: run.agent_id, status: run.status, trigger: run.trigger_type, at: run.started_at.toISOString(), error: run.error, evidence: run.evidence, decisions: run.decisions, skills, tools };
}

// ── Acting on a suggestion: the permission layer ────────────────────────────
// Agents only propose. A suggestion changes something ONLY when you accept it here, and only
// the few kinds below can do anything. Everything else is acknowledged and nothing more.

export async function resolveRecommendation(ctx: Ctx, id: string, action: "accept" | "dismiss", confirmed = false) {
  const [rec] = await ctx.sql<{ id: string; kind: string; status: string; expires_at: Date; requires_confirmation: boolean; task_id: string | null; estimated_minutes: number; payload: unknown }[]>`
    select id, kind, status, expires_at, requires_confirmation, task_id, estimated_minutes, payload
    from agent_recommendations where id = ${id} and player_id = ${ctx.playerId}
  `;
  if (!rec) throw notFound("Suggestion not found");
  if (rec.status !== "pending") throw conflict("That suggestion is already closed");
  if (action === "dismiss") {
    await ctx.sql`update agent_recommendations set status = 'dismissed', resolved_at = ${ctx.now} where id = ${id} and status = 'pending'`;
    return { effect: "dismissed" };
  }
  if (rec.expires_at < ctx.now) {
    await ctx.sql`update agent_recommendations set status = 'expired', resolved_at = ${ctx.now} where id = ${id} and status = 'pending'`;
    throw conflict("That suggestion has expired", "EXPIRED");
  }
  if (rec.requires_confirmation && !confirmed) throw badRequest("This needs your explicit confirmation", "CONFIRM_REQUIRED");

  let effect = "acknowledged";
  switch (rec.kind) {
    case "start_focus":
      await startFocus(ctx, rec.task_id, Math.min(Math.max(rec.estimated_minutes || 25, 5), 50));
      effect = "focus started";
      break;
    case "take_break":
      await startBreak(ctx, Math.min(Math.max(rec.estimated_minutes || 10, 5), 30));
      effect = "break started";
      break;
    case "plan": {
      const p = rec.payload as { items?: { taskId: string; importance: number; minutes: number }[]; focusTargetMinutes?: number } | null;
      if (!p?.items || p.focusTargetMinutes === undefined) throw badRequest("That plan is incomplete");
      const t = await getToday(ctx);
      await savePlan(ctx, {
        focusTargetMinutes: p.focusTargetMinutes,
        bedtimeMinute: t.plan.bedtimeMinute,
        items: p.items.map((i) => ({ dailyQuestId: i.taskId, importance: i.importance, minutes: i.minutes })),
      });
      effect = "plan saved";
      break;
    }
    default:
      // do_task, break_down, log_record, wind_down, return_to_task, reflect, info: advice only.
      break;
  }
  await ctx.sql`update agent_recommendations set status = 'accepted', resolved_at = ${ctx.now} where id = ${id} and status = 'pending'`;
  return { effect };
}

export type { RankedRec };
