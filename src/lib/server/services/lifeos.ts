import "server-only";
import {
  computeScore,
  estimateMinutes,
  pathToHundred,
  petEnergy,
  petState,
  type ScoreInput,
} from "@/lib/shared/lifeos/score";
import { nextAsk, type TaskTime } from "@/lib/shared/lifeos/ask";
import { deadlines } from "@/lib/shared/lifeos/deadlines";
import type { ContextKind, PlanInput, StepInput, TaskInput } from "@/lib/shared/lifeos/schemas";
import type { FocusView, LifeToday } from "@/lib/shared/lifeos/types";
import type { Pillar } from "@/lib/shared/pillars";
import { localClock } from "@/lib/shared/time";
import type { Q, Tx } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { activityFacts } from "./activity";
import { addStep as addSmallStep, followToday, STEP_MINUTES, syncFollow } from "./follow";
import { purposeToday } from "./purpose";
import { today, type Ctx } from "./progress";
import { ensureBoard, insertQuestDef, listDaily } from "./quests";
import { companionFacts, ownSteps } from "./rafa-facts";

export const DEFAULT_FOCUS_TARGET = 50;
export const DEFAULT_BEDTIME = 22 * 60 + 30;

/** One timer action at a time per player, so two tabs can't race. */
function locked<T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return ctx.sql.begin(async (tx) => {
    await tx`select id from players where id = ${ctx.playerId} for update`;
    return fn(tx);
  }) as Promise<T>;
}

interface FocusRow {
  id: string;
  daily_quest_id: string | null;
  local_date: string;
  planned_seconds: number;
  started_at: Date;
  paused_at: Date | null;
  paused_seconds: number;
  status: "running" | "paused";
}

const elapsedSeconds = (r: FocusRow, now: Date) => {
  const end = r.status === "paused" && r.paused_at ? r.paused_at : now;
  return Math.max(0, Math.floor((end.getTime() - r.started_at.getTime()) / 1000) - r.paused_seconds);
};

async function activeRow(q: Q, playerId: string) {
  const [row] = await q<FocusRow[]>`
    select id, daily_quest_id, local_date::text as local_date, planned_seconds, started_at, paused_at, paused_seconds, status
    from focus_sessions where player_id = ${playerId} and status in ('running', 'paused')
  `;
  return row;
}

/** A timer that has run out while nobody was looking is closed at the moment it ran out. */
async function finishIfDone(q: Q, ctx: Ctx) {
  const row = await activeRow(q, ctx.playerId);
  if (!row || row.status !== "running" || elapsedSeconds(row, ctx.now) < row.planned_seconds) return;
  const endedAt = new Date(row.started_at.getTime() + (row.paused_seconds + row.planned_seconds) * 1000);
  await q`
    update focus_sessions set status = 'completed', ended_at = ${endedAt}, focused_seconds = planned_seconds
    where id = ${row.id} and status = 'running'
  `;
}

export function startFocus(ctx: Ctx, dailyQuestId: string | null, minutes: number) {
  return locked(ctx, async (tx) => {
    await finishIfDone(tx, ctx);
    if (await activeRow(tx, ctx.playerId)) throw conflict("A focus session is already active", "FOCUS_ACTIVE");
    if (dailyQuestId) {
      const [q] = await tx`
        select id from daily_quests where id = ${dailyQuestId} and player_id = ${ctx.playerId} and local_date = ${today(ctx)}
      `;
      if (!q) throw notFound("That task is not on today's board");
    }
    await tx`
      insert into focus_sessions (player_id, daily_quest_id, local_date, planned_seconds, started_at, status)
      values (${ctx.playerId}, ${dailyQuestId}, ${today(ctx)}, ${minutes * 60}, ${ctx.now}, 'running')
    `;
  });
}

export function pauseFocus(ctx: Ctx) {
  return locked(ctx, async (tx) => {
    await finishIfDone(tx, ctx);
    const row = await activeRow(tx, ctx.playerId);
    if (row?.status !== "running") throw conflict("No running session to pause");
    await tx`update focus_sessions set status = 'paused', paused_at = ${ctx.now} where id = ${row.id}`;
  });
}

export function resumeFocus(ctx: Ctx) {
  return locked(ctx, async (tx) => {
    const row = await activeRow(tx, ctx.playerId);
    if (row?.status !== "paused" || !row.paused_at) throw conflict("No paused session to resume");
    const gap = Math.max(0, Math.floor((ctx.now.getTime() - row.paused_at.getTime()) / 1000));
    await tx`
      update focus_sessions set status = 'running', paused_at = null, paused_seconds = paused_seconds + ${gap}
      where id = ${row.id}
    `;
  });
}

/** Ends early. The minutes you did still count; it is not a completed session. */
export function stopFocus(ctx: Ctx) {
  return locked(ctx, async (tx) => {
    await finishIfDone(tx, ctx);
    const row = await activeRow(tx, ctx.playerId);
    if (!row) throw conflict("No active session to stop");
    const focused = Math.min(row.planned_seconds, elapsedSeconds(row, ctx.now));
    await tx`
      update focus_sessions set status = 'stopped', ended_at = ${ctx.now}, focused_seconds = ${focused}, paused_at = null
      where id = ${row.id}
    `;
  });
}

/**
 * "I'm stuck": a smaller version of the task you are on, as a task of its own, with a five-minute timer.
 * Which task: the one being timed, else the one you named (the board's chosen task), else an open smaller step, else
 * your promise. A running timer is stopped first: its minutes still count. The bigger task stays open.
 * Returns the step, or null when there is no open task to make smaller.
 */
export async function imStuck(ctx: Ctx, taskId: string | null): Promise<{ id: string; title: string } | null> {
  const t = await getToday(ctx);
  const id = t.focus?.dailyQuestId ?? taskId ?? t.follow?.openStep?.taskId ?? t.follow?.promise?.taskId ?? null;
  const parent = id ? t.tasks.find((x) => x.id === id && !x.done && !x.skipped) : undefined;
  if (!parent) return null;
  const step = await addSmallStep(ctx, parent);
  // Rafa's stuck log keeps one record of every "I'm stuck", from the board or the website. The board does not say
  // why, so this one is kept as "too big": the answer it gets is a smaller step.
  await ctx.sql`
    insert into action_log (player_id, local_date, kind, obstacle, task_title, daily_quest_id, quest_def_id, goal_id, note, created_at)
    select ${ctx.playerId}, ${t.date}, 'stuck', 'too_big', left(d.title, 200), d.id, d.quest_def_id, q.goal_id, '', ${ctx.now}
    from daily_quests d join quest_definitions q on q.id = d.quest_def_id
    where d.id = ${parent.id} and d.player_id = ${ctx.playerId}
  `;
  if (t.focus) await stopFocus(ctx);
  await startFocus(ctx, step.id, STEP_MINUTES);
  return step;
}

/** "Not yet": the task stays open, and you are not asked about it again until you give it more time. */
export async function answerNotYet(ctx: Ctx, dailyQuestId: string) {
  await ctx.sql`
    update focus_sessions set not_yet_at = ${ctx.now}
    where player_id = ${ctx.playerId} and local_date = ${today(ctx)} and daily_quest_id = ${dailyQuestId}
      and ended_at is not null and not_yet_at is null
  `;
}

export function savePlan(ctx: Ctx, input: PlanInput) {
  return locked(ctx, async (tx) => {
    const date = today(ctx);
    await ensureBoard(tx, ctx.playerId, date);
    const own = new Set((await listDaily(tx, ctx.playerId, date)).map((q) => q.id));
    const ids = input.items.map((i) => i.dailyQuestId);
    if (new Set(ids).size !== ids.length) throw badRequest("A task is listed twice");
    if (ids.some((id) => !own.has(id))) throw badRequest("A task is not on your board for today");
    await tx`
      insert into day_plans (player_id, local_date, focus_target_minutes, bedtime_minute, updated_at)
      values (${ctx.playerId}, ${date}, ${input.focusTargetMinutes}, ${input.bedtimeMinute}, ${ctx.now})
      on conflict (player_id, local_date) do update
        set focus_target_minutes = excluded.focus_target_minutes, bedtime_minute = excluded.bedtime_minute, updated_at = excluded.updated_at
    `;
    await tx`delete from day_plan_items where player_id = ${ctx.playerId} and local_date = ${date}`;
    for (const i of input.items) {
      await tx`
        insert into day_plan_items (daily_quest_id, player_id, local_date, importance, minutes)
        values (${i.dailyQuestId}, ${ctx.playerId}, ${date}, ${i.importance}, ${i.minutes})
      `;
    }
    await tx`
      insert into plan_revisions (player_id, local_date, snapshot, created_at)
      values (${ctx.playerId}, ${date}, ${tx.json(input as never)}, ${ctx.now})
    `;
  });
}

/** XP is fixed so the dashboard can't be used to give yourself big rewards. */
const TASK_XP = 10;

/**
 * Adds a task to today. It uses the game's own quest rules. A one-off is
 * archived straight away: it stays on today's board, never comes back, and
 * doesn't count towards the limit of repeating quests.
 */
export function addTask(ctx: Ctx, input: TaskInput) {
  return locked(ctx, (tx) => insertTask(tx, ctx, input));
}

/** A step you wrote for your main goal (or on its own, when you have none). It comes back each day until it is finished or let go. */
export function addStep(ctx: Ctx, input: StepInput) {
  return locked(ctx, async (tx) => {
    const [goal] = await tx<{ id: string; pillar: Pillar }[]>`
      select id, pillar from goals where player_id = ${ctx.playerId} and is_primary and status = 'active'
    `;
    const defId = await insertTask(tx, ctx, { title: input.title, pillar: goal?.pillar ?? "mental", everyDay: false }, goal?.id ?? null, input.minutes);
    await tx`
      update quest_definitions set carry = true, first_step = ${input.firstStep}, est_minutes = ${input.minutes}, created_at = ${ctx.now}
      where id = ${defId}
    `;
  });
}

async function insertTask(tx: Tx, ctx: Ctx, input: TaskInput, goalId: string | null = null, minutes = estimateMinutes(input.title)) {
  const date = today(ctx);
  await ensureBoard(tx, ctx.playerId, date);
  const defId = await insertQuestDef(tx, ctx, {
    pillar: input.pillar,
    title: input.title,
    xp: TASK_XP,
    onBoard: input.everyDay,
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    goalId,
    addToday: true,
  });
  if (!input.everyDay) await tx`update quest_definitions set archived_at = ${ctx.now} where id = ${defId}`;

  // With a saved plan, only listed tasks count, so list the new one.
  const [plan] = await tx`select 1 from day_plans where player_id = ${ctx.playerId} and local_date = ${date}`;
  if (!plan) return defId;
  await tx`
    insert into day_plan_items (daily_quest_id, player_id, local_date, importance, minutes)
    select id, player_id, local_date, 2, ${minutes} from daily_quests
    where player_id = ${ctx.playerId} and local_date = ${date} and quest_def_id = ${defId}
  `;
  await tx`
    insert into plan_revisions (player_id, local_date, snapshot, created_at)
    values (${ctx.playerId}, ${date}, ${tx.json({ added: input.title })}, ${ctx.now})
  `;
  return defId;
}

export async function getToday(ctx: Ctx): Promise<LifeToday> {
  const date = today(ctx);
  await ensureBoard(ctx.sql, ctx.playerId, date);
  await locked(ctx, async (tx) => {
    await finishIfDone(tx, ctx);
    await syncFollow(tx, ctx); // an open promise is on today's board, a finished one is closed
  });
  const q = ctx.sql;

  const quests = await listDaily(q, ctx.playerId, date);
  const [plan] = await q<{ focus_target_minutes: number; bedtime_minute: number }[]>`
    select focus_target_minutes, bedtime_minute from day_plans where player_id = ${ctx.playerId} and local_date = ${date}
  `;
  const items = await q<{ daily_quest_id: string; importance: number; minutes: number }[]>`
    select daily_quest_id, importance, minutes from day_plan_items where player_id = ${ctx.playerId} and local_date = ${date}
  `;
  const byId = new Map(items.map((i) => [i.daily_quest_id, i]));
  const own = await ownSteps(q, ctx.playerId, quests.map((d) => d.questDefId));
  const tasks = quests.map((d) => {
    const item = byId.get(d.id);
    const skipped = d.status === "skipped";
    return {
      id: d.id,
      title: d.title,
      pillar: d.pillar,
      done: d.status === "done",
      // Until you choose, everything on today's board counts. Skipping removes it.
      planned: !skipped && (plan ? Boolean(item) : true),
      importance: item?.importance ?? 2,
      minutes: item?.minutes ?? own.get(d.questDefId)?.minutes ?? estimateMinutes(d.title),
      autoOnly: d.autoOnly,
      skipped,
    };
  });

  const active = await activeRow(q, ctx.playerId);
  const [sums] = await q<{ seconds: number; sessions: number }[]>`
    select coalesce(sum(focused_seconds), 0)::int as seconds,
           count(*) filter (where status = 'completed')::int as sessions
    from focus_sessions where player_id = ${ctx.playerId} and local_date = ${date}
  `;
  // A session left running over midnight belongs to the day it started.
  const live = active && active.local_date === date ? Math.min(active.planned_seconds, elapsedSeconds(active, ctx.now)) : 0;
  const focusMinutes = Math.floor((sums.seconds + live) / 60);
  const focus: FocusView | null = active
    ? {
        id: active.id,
        status: active.status,
        dailyQuestId: active.daily_quest_id,
        plannedSeconds: active.planned_seconds,
        remainingSeconds: Math.max(0, active.planned_seconds - elapsedSeconds(active, ctx.now)),
      }
    : null;

  // "Done?" is never asked while a timer is going. Newest first, so the question is about what you just did.
  const times = active
    ? []
    : await q<TaskTime[]>`
        select daily_quest_id as "taskId", coalesce(sum(focused_seconds), 0)::int as seconds
        from focus_sessions
        where player_id = ${ctx.playerId} and local_date = ${date} and daily_quest_id is not null and ended_at is not null
        group by daily_quest_id
        having bool_or(not_yet_at is null)
        order by max(ended_at) desc
      `;

  const [ended] = await q<{ at: Date | null }[]>`
    select max(ended_at) as at from focus_sessions where player_id = ${ctx.playerId} and local_date = ${date} and status = 'completed'
  `;
  const [last] = await q<{ at: Date | null }[]>`
    select max(completed_at) as at from daily_quests where player_id = ${ctx.playerId} and local_date = ${date} and status = 'done'
  `;

  // Vaults with a target date become deadlines (balances always from the ledger).
  const vaults = await q<{ key: string; name: string; target_cents: number; saved_cents: number; start_date: string; target_date: string }[]>`
    select g.key, g.name, g.target_cents::float8 as target_cents, coalesce(sum(l.amount_cents), 0)::float8 as saved_cents,
           g.start_date::text as start_date, g.target_date::text as target_date
    from savings_goals g left join savings_ledger l on l.goal_id = g.id
    where g.player_id = ${ctx.playerId} and g.target_date is not null
    group by g.id
  `;

  const act = await activityFacts(ctx);
  const { follow, earn } = await followToday(q, ctx);
  const clock = localClock(ctx.now);
  const bedtime = plan?.bedtime_minute ?? DEFAULT_BEDTIME;
  const input: ScoreInput = {
    tasks,
    focusMinutes,
    focusTargetMinutes: plan?.focus_target_minutes ?? DEFAULT_FOCUS_TARGET,
    // null while ActivityWatch is off, stale or has too little data: unknown, never guessed.
    balance: act.balance,
    weights: act.settings.scoreWeights ?? undefined,
  };
  const score = computeScore(input);
  const purposeDay = await purposeToday(ctx, act, { tasks, focus, score, bedtimeMinute: bedtime, localMinute: clock.hour * 60 + clock.minute, date });
  const companion = await companionFacts(ctx, act, quests, own, focusMinutes);
  const petInput = {
    hour: clock.hour,
    focus: active?.status ?? null,
    secondsSinceLastWin: last.at ? Math.floor((ctx.now.getTime() - last.at.getTime()) / 1000) : null,
    score,
    tasksDone: tasks.filter((t) => t.done).length,
    focusSessions: sums.sessions,
    balance: input.balance,
    // Grumpy only briefly after a reminder, then encouraging; happy again once you return.
    distractedNow: act.recovery.distractedNow && purposeDay.grumpyNow,
    returned: purposeDay.returned,
  };

  return {
    date,
    time: { hour: clock.hour, minute: clock.minute },
    tasks,
    plan: { saved: Boolean(plan), focusTargetMinutes: input.focusTargetMinutes, bedtimeMinute: bedtime },
    focus,
    ask: nextAsk(tasks, times),
    deadlines: deadlines(
      vaults.map((v) => ({ key: v.key, name: v.name, targetCents: v.target_cents, savedCents: v.saved_cents, startDate: v.start_date, targetDate: v.target_date })),
      date,
    ),
    work: {
      goalMinutes: act.settings.workGoalMinutes,
      sinceSessionMinutes: ended.at ? Math.max(0, Math.floor((ctx.now.getTime() - ended.at.getTime()) / 60_000)) : null,
      weeklySavingCents: act.settings.weeklySavingCents,
    },
    focusMinutes,
    focusSessions: sums.sessions,
    score,
    path: pathToHundred(input, Math.max(0, bedtime - (clock.hour * 60 + clock.minute))),
    pet: { state: petState(petInput), energy: petEnergy(petInput) },
    activity: {
      enabled: act.enabled,
      fresh: act.fresh,
      lastSyncAt: act.lastSuccessAt ? new Date(act.lastSuccessAt).toISOString() : null,
      error: act.error,
      trackedMinutes: act.summary.trackedMinutes,
      productiveMinutes: act.summary.productiveMinutes,
      distractionMinutes: act.summary.distractionMinutes,
      plannedBreakMinutes: act.summary.plannedBreakMinutes,
      budgetMinutes: act.settings.distractionBudgetMinutes,
      distractedNow: act.recovery.distractedNow,
    },
    intervention: purposeDay.intervention,
    encouragement: purposeDay.encouragement,
    companion,
    follow,
    earn,
  };
}

// ── Personal context ─────────────────────────────────────────────────────────

export interface ContextItem {
  id: string;
  kind: ContextKind;
  body: string;
  source: "user" | "import";
  verified: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export async function listContext(q: Q, playerId: string): Promise<ContextItem[]> {
  return q<ContextItem[]>`
    select id, kind, body, source, verified, created_at as "createdAt", updated_at as "updatedAt"
    from context_items where player_id = ${playerId} order by kind, created_at, id
  `;
}

export async function addContext(ctx: Ctx, kind: ContextKind, body: string, source: "user" | "import" = "user") {
  const [{ n }] = await ctx.sql<{ n: number }[]>`select count(*)::int as n from context_items where player_id = ${ctx.playerId}`;
  if (n >= 500) throw conflict("That's a lot of context. Delete some items first.");
  // Typed by the player = verified. Imported = unverified until they confirm it.
  const rows = await ctx.sql`
    insert into context_items (player_id, kind, body, source, verified, created_at, updated_at)
    values (${ctx.playerId}, ${kind}, ${body}, ${source}, ${source === "user"}, ${ctx.now}, ${ctx.now})
    on conflict (player_id, kind, body) do nothing
    returning id
  `;
  return rows.length > 0;
}

export async function updateContext(ctx: Ctx, id: string, patch: { body?: string; verified?: boolean }) {
  // Editing the words is the player speaking, so it becomes theirs and verified.
  const rows = await ctx.sql`
    update context_items set
      body = coalesce(${patch.body ?? null}, body),
      source = case when ${patch.body !== undefined} then 'user' else source end,
      verified = case when ${patch.body !== undefined} then true else coalesce(${patch.verified ?? null}, verified) end,
      updated_at = ${ctx.now}
    where id = ${id} and player_id = ${ctx.playerId}
    returning id
  `;
  if (!rows.length) throw notFound("Item not found");
}

export async function deleteContext(ctx: Ctx, id: string) {
  const rows = await ctx.sql`delete from context_items where id = ${id} and player_id = ${ctx.playerId} returning id`;
  if (!rows.length) throw notFound("Item not found");
}
