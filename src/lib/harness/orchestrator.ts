/**
 * The Life Manager. It runs the four specialists, then does what no single specialist can:
 * drops what you have already said no to, puts rest first near bedtime, makes sure the
 * day's suggestions fit in the time that is left, settles clashes, and picks ONE next action.
 * It also proposes a realistic plan (never saved without your say-so) and writes briefings.
 */
import { MIN_TRACKED_MINUTES } from "../shared/lifeos/activity";
import { nextStep } from "../shared/lifeos/next-step";
import { PILLARS, type Pillar } from "../shared/pillars";
import { SPECIALISTS } from "./agents";
import type { ModelCaller } from "./provider";
import { runAgent, type RecDraft, type RunContext } from "./runtime";
import { PRIORITY_WEIGHT, WORK_KINDS, type AgentId, type AgentRunTrace, type AgentSpec, type Recommendation, type RecKind, type SkillSpec } from "./types";
import type { ToolEnv } from "./tools";

export type Briefing = "morning" | "evening" | "weekly" | null;

export interface ManagerOptions {
  /** Recommendation ids you dismissed today. */
  dismissedIds?: ReadonlySet<string>;
  /** "agent:kind" pairs you have dismissed repeatedly. They are not shown again for now. */
  suppressedKinds?: ReadonlySet<string>;
  briefing?: Briefing;
  maxSteps?: number;
}

export type RankedRec = Recommendation & { rank: number };
export interface Decision {
  recId: string;
  action: string;
  reason: string;
}
export interface Conflict {
  winner: string;
  loser: string;
  reason: string;
}
export interface ManagerResult {
  runs: AgentRunTrace[];
  /** Everything worth showing, best first. */
  recommendations: RankedRec[];
  /** The single thing to do now, or null when there is nothing to push. */
  nextBest: RankedRec | null;
  suppressed: Decision[];
  deferred: Decision[];
  conflicts: Conflict[];
  /** What the desk pet says for each pillar this run (one line per specialist with a suggestion). */
  voices: Voice[];
}
export interface Voice {
  pillar: Pillar;
  say: string;
  source: "rules" | "model";
  /** The suggestion it is about. */
  recId: string;
}

const KIND_BOOST: Record<RecKind, number> = {
  wind_down: 120,
  return_to_task: 60,
  plan: 40,
  take_break: 30,
  start_focus: 10,
  do_task: 5,
  log_record: 0,
  break_down: -5,
  reflect: -20,
  info: -50,
};

export function rankOf(r: Recommendation): number {
  return Math.round(PRIORITY_WEIGHT[r.priority] * 100 + r.confidence * 50 + KIND_BOOST[r.kind] - Math.min(r.estimatedMinutes, 60) / 4);
}

/** Cache each read so every agent sees the same snapshot of the day, and it is read once. */
export function memoEnv(env: ToolEnv): ToolEnv {
  const once = <T>(f: () => Promise<T>) => {
    let p: Promise<T> | undefined;
    return () => (p ??= f());
  };
  return {
    ...env,
    today: once(() => env.today()),
    activity: once(() => env.activity()),
    goals: once(() => env.goals()),
    finance: once(() => env.finance()),
    context: once(() => env.context()),
    wellbeing: once(() => env.wellbeing()),
    yesterday: once(() => env.yesterday()),
  };
}

// ── The Life Manager's own behaviour ────────────────────────────────────────

function lifeManager(opts: ManagerOptions, specialists: AgentRunTrace[] = [], voices: Voice[] = []) {
  return async (h: RunContext): Promise<RecDraft[]> => {
    const t = await h.tool("get_today");
    const act = await h.tool("get_activity_summary");
    const goals = await h.tool("get_goals");
    const out: RecDraft[] = [];
    const main = t.companion?.goal;
    const step = nextStep(t);
    // Your main goal's next step, chosen by the same rule the home screen and the board use, so nobody disagrees.
    if (main && step && t.companion?.tasks[step.id]?.goal && !t.companion.restDay) {
      out.push({
        kind: step.minutes ? "start_focus" : "do_task",
        action: `Next for your main goal: ${step.title}`,
        reason: (main.reason ? `You said why it matters: "${main.reason}"` : `It moves "${main.title}" forward.`).slice(0, 400),
        evidenceIds: [`task:${step.id}`, "time:now", ...(goals.some((g) => g.id === main.id) ? [`goal:${main.id}`] : [])],
        goal: main.title.slice(0, 120),
        estimatedMinutes: step.minutes,
        priority: "high",
        confidence: 0.9,
        taskId: step.id,
        key: "main-goal",
      });
    }
    const minute = t.time.hour * 60 + t.time.minute;
    const available = Math.max(0, t.plan.bedtimeMinute - minute - 60);
    const balance = act.enabled && act.fresh && act.summary.trackedMinutes >= MIN_TRACKED_MINUTES ? { distractionMinutes: act.summary.distractionMinutes, budgetMinutes: t.activity.budgetMinutes } : null;
    const progress = await h.skill("evaluate-progress", { score: t.score.score, path: t.path });
    const open = t.tasks.filter((x) => !x.done && !x.skipped);

    // Propose a realistic plan when there is none, or the one you have cannot be done.
    if (open.length && (!t.plan.saved || progress.status === "unrealistic")) {
      const plan = await h.skill("plan-day", { tasks: t.tasks, focusMinutes: t.focusMinutes, focusTargetMinutes: t.plan.focusTargetMinutes, availableMinutes: available, balance });
      if (plan.items.length) {
        out.push({
          kind: "plan",
          action: t.plan.saved ? "Make today's plan smaller" : "Save a plan for today",
          reason: [progress.summary, ...plan.notes].join(" ").slice(0, 400),
          evidenceIds: ["plan:today", "time:now", "score:today", ...plan.items.map((i) => `task:${i.taskId}`).slice(0, 8)],
          goal: "Finish today with a realistic plan",
          estimatedMinutes: 2,
          priority: t.plan.saved ? "high" : "normal",
          confidence: 0.7,
          requiresConfirmation: true,
          payload: { items: plan.items, focusTargetMinutes: plan.focusTargetMinutes, expectedScore: plan.expectedScore, realistic: plan.realistic },
          key: "plan",
          ttlMinutes: 180,
        });
      }
    }

    if (opts.briefing === "morning") {
      const wins = await h.skill("review-four-wins", { tasks: t.tasks, winPillars: t.score.winPillars });
      // Look back before looking forward: yesterday's saved review and the lessons you already approved.
      const yFacts = await h.tool("get_yesterday");
      const mems = await h.tool("get_memories", { query: "lesson focus morning", limit: 5 });
      const back = await h.skill("learn-from-yesterday", {
        yesterday: yFacts,
        openToday: open.map((x) => ({ id: x.id, title: x.title, minutes: x.minutes })),
        savedLessons: mems.filter((m) => m.layer !== "episodic").map((m) => m.body),
      });
      const today = `${open.length} open task${open.length === 1 ? "" : "s"}, focus target ${t.plan.focusTargetMinutes} min. ${wins.summary} ${progress.summary}`;
      out.push({
        kind: "reflect",
        action: "Morning briefing",
        reason: `${back.headline} ${today}`.slice(0, 400),
        evidenceIds: ["plan:today", "score:today", "time:now", "review:yesterday"],
        goal: "Start the day with a clear picture",
        estimatedMinutes: 0,
        priority: "normal",
        confidence: 0.9,
        key: "morning",
        ttlMinutes: 6 * 60,
        payload: { text: `${back.available ? "" : `${back.headline} `}${wins.summary} ${progress.summary}`, pillars: PILLARS.map((p) => ({ pillar: p, won: t.score.winPillars[p] })), yesterday: back },
      });
    }

    if (opts.briefing === "evening") {
      const refl = await h.skill("generate-daily-reflection", {
        score: t.score.score,
        provisional: t.score.provisional,
        doneTitles: t.tasks.filter((x) => x.done).map((x) => x.title),
        remainingTitles: open.map((x) => x.title),
        focusMinutes: t.focusMinutes,
        sessions: t.focusSessions,
        distractionMinutes: act.enabled && act.fresh ? t.activity.distractionMinutes : null,
        plannedBreakMinutes: t.activity.plannedBreakMinutes,
      });
      out.push({
        kind: "reflect",
        action: "Evening review",
        reason: refl.text.slice(0, 400),
        evidenceIds: ["score:today", "focus:today", "time:now"],
        goal: "Close the day honestly",
        estimatedMinutes: 5,
        priority: "normal",
        confidence: 0.9,
        key: "evening",
        ttlMinutes: 8 * 60,
        payload: { text: refl.text, source: refl.source },
      });
    }

    if (opts.briefing === "weekly") {
      const days = await h.tool("get_recent_reviews", { days: 7 });
      const week = await h.skill("generate-weekly-review", days);
      out.push({
        kind: "reflect",
        action: "Weekly review",
        reason: week.headline.slice(0, 400),
        evidenceIds: days.length ? days.map((d) => `review:${d.date}`).slice(0, 12) : ["time:now"],
        goal: "See the week's real pattern",
        estimatedMinutes: 10,
        priority: "low",
        confidence: days.length >= 3 ? 0.8 : 0.4,
        key: "weekly",
        ttlMinutes: 24 * 60,
        payload: week,
      });
    }

    // The pet speaks for the four specialists: each one's best suggestion you have not turned down.
    const tops = specialists.flatMap((run) => {
      const best = run.recommendations
        .filter((r) => !opts.dismissedIds?.has(r.id) && !opts.suppressedKinds?.has(`${r.agentId}:${r.kind}`))
        .sort((a, b) => rankOf(b) - rankOf(a))[0];
      return best ? [{ pillar: run.agentId as Pillar, action: best.action, reason: best.reason, recId: best.id }] : [];
    });
    const said = await h.skill("speak-as-mentors", { items: tops.map(({ pillar, action, reason }) => ({ pillar, action, reason })) });
    for (const line of said.lines) {
      const top = tops.find((x) => x.pillar === line.pillar);
      if (top) voices.push({ ...line, recId: top.recId });
    }
    return out;
  };
}

// ── Arbitration (pure, so it is easy to test) ───────────────────────────────

export function arbitrate(
  recs: Recommendation[],
  ctx: { minutesLeftToBed: number },
  opts: ManagerOptions = {},
): Omit<ManagerResult, "runs" | "voices"> {
  const suppressed: Decision[] = [];
  const deferred: Decision[] = [];
  const conflicts: Conflict[] = [];
  const kept: RankedRec[] = [];

  for (const r of recs) {
    if (opts.dismissedIds?.has(r.id)) {
      suppressed.push({ recId: r.id, action: r.action, reason: "You dismissed this today." });
      continue;
    }
    if (opts.suppressedKinds?.has(`${r.agentId}:${r.kind}`)) {
      suppressed.push({ recId: r.id, action: r.action, reason: "You dismissed this kind of suggestion several times, so it is paused." });
      continue;
    }
    kept.push({ ...r, rank: rankOf(r) });
  }

  // Rest comes first: near bedtime, nothing competes for working time.
  const nearBed = ctx.minutesLeftToBed <= 60;
  let live = kept;
  if (nearBed) {
    live = [];
    for (const r of kept) {
      if (WORK_KINDS.has(r.kind) && r.kind !== "return_to_task") {
        deferred.push({ recId: r.id, action: r.action, reason: "Bedtime is close, so rest comes first." });
      } else if (r.kind === "return_to_task") {
        deferred.push({ recId: r.id, action: r.action, reason: "Bedtime is close, so rest comes first." });
      } else live.push(r);
    }
  }

  // One recommendation per task, and one "start focus" at a time.
  live.sort((a, b) => b.rank - a.rank);
  const byTask = new Map<string, RankedRec>();
  let focusStart: RankedRec | null = null;
  const settled: RankedRec[] = [];
  for (const r of live) {
    if (WORK_KINDS.has(r.kind) && r.taskId && r.kind !== "break_down") {
      const prior = byTask.get(r.taskId);
      if (prior) {
        conflicts.push({ winner: prior.id, loser: r.id, reason: `${prior.agentId} and ${r.agentId} both suggested the same task; the stronger one stays.` });
        continue;
      }
      byTask.set(r.taskId, r);
    }
    if (r.kind === "start_focus" || r.kind === "return_to_task") {
      if (focusStart) {
        conflicts.push({ winner: focusStart.id, loser: r.id, reason: "Only one focus session can run at a time." });
        continue;
      }
      focusStart = r;
    }
    settled.push(r);
  }

  // The day's work suggestions must fit in the time left before the wind-down hour.
  let budget = Math.max(0, ctx.minutesLeftToBed - 60);
  let first = true;
  const fitted: RankedRec[] = [];
  for (const r of settled) {
    if (WORK_KINDS.has(r.kind) && r.kind !== "break_down") {
      if (!first && r.estimatedMinutes > budget) {
        deferred.push({ recId: r.id, action: r.action, reason: `It needs ${r.estimatedMinutes} min and only ${budget} min remain before wind-down.` });
        continue;
      }
      first = false;
      budget = Math.max(0, budget - r.estimatedMinutes);
    }
    fitted.push(r);
  }

  const nextBest = fitted.find((r) => r.kind !== "info" && r.kind !== "reflect") ?? null;
  return { recommendations: fitted, nextBest, suppressed, deferred, conflicts };
}

// ── Putting it together ─────────────────────────────────────────────────────

export async function runLifeManager(
  env: ToolEnv,
  llm: ModelCaller,
  agents: Map<AgentId, AgentSpec>,
  skills: Map<string, SkillSpec>,
  opts: ManagerOptions = {},
): Promise<ManagerResult> {
  const shared = memoEnv(env);
  const runOpts = { maxSteps: opts.maxSteps };

  const specialistRuns = await Promise.all(
    SPECIALISTS.map((s) => {
      const spec = agents.get(s.id);
      if (!spec) throw new Error(`Missing AGENT.md for ${s.id}`);
      return runAgent(spec, s.run, shared, llm, skills, runOpts);
    }),
  );
  const managerSpec = agents.get("life-manager");
  if (!managerSpec) throw new Error("Missing AGENT.md for life-manager");
  const voices: Voice[] = [];
  const managerRun = await runAgent(managerSpec, lifeManager(opts, specialistRuns, voices), shared, llm, skills, runOpts);

  const all = [...specialistRuns, managerRun].flatMap((r) => r.recommendations);
  const t = await shared.today();
  const minutesLeftToBed = t.plan.bedtimeMinute - (t.time.hour * 60 + t.time.minute);
  const decided = arbitrate(all, { minutesLeftToBed }, opts);
  return { runs: [...specialistRuns, managerRun], ...decided, voices };
}
