import "server-only";
import { chooseStep } from "@/lib/shared/lifeos/next-step";
import { goalDate, OBSTACLE_LESSON, rafaSays, REPEATED, stuckAdvice, type RafaSays, type StuckAdvice } from "@/lib/shared/lifeos/rafa";
import { hideAmounts } from "@/lib/shared/lifeos/purpose";
import type { Obstacle, OutcomeInput } from "@/lib/shared/lifeos/schemas";
import type { FocusView, LifeToday } from "@/lib/shared/lifeos/types";
import { PILLARS } from "@/lib/shared/pillars";
import { addDays } from "@/lib/shared/time";
import type { Q } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { listGoals, vaultGoalTitle, vaultsWithoutGoal } from "./goals";
import { answerNotYet, getToday, stopFocus } from "./lifeos";
import { proposePatterns } from "./memory";
import { today, type Ctx } from "./progress";
import { completeQuest } from "./quests";

/** A step for a goal, or one you wrote, is finished with a few words about what now exists. A daily habit is one tap. */
const needsWords = (t: { goal_id: string | null; carry: boolean }) => t.carry || t.goal_id !== null;

export interface GoalChoice {
  goalId: string | null;
  /** A savings vault that has no goal yet. Choosing it makes one. */
  vault: string | null;
  title: string;
}

/** Everything the home screen shows, and nothing more. Amounts in your goal's own words are covered. */
export interface HomeView {
  date: string;
  rafa: RafaSays;
  goal: { id: string; title: string; reason: string; progressPct: number | null; when: ReturnType<typeof goalDate> } | null;
  /** Only when no main goal is chosen: the goals you could put first. */
  choices: GoalChoice[];
  step: { id: string; title: string; minutes: number; firstStep: string; misses: number; own: boolean; goal: boolean; words: boolean } | null;
  focus: (FocusView & { title: string | null; words: boolean }) | null;
  /** A timer has ended and you have not said yet what came of it. */
  question: { taskId: string; title: string; sessionId: string; minutes: number; words: boolean } | null;
  /** You drifted during a session (only when you switched tracking on). */
  drift: string | null;
  time: { total: number; left: number } | null;
  usualMinutes: number | null;
  wins: boolean[];
}

/** Every goal and vault you could put first, the ones with a date before the others. */
async function goalChoices(ctx: Ctx, date: string): Promise<GoalChoice[]> {
  const goals = (await listGoals(ctx.sql, ctx.playerId, date)).filter((g) => g.status === "active");
  const vaults = await vaultsWithoutGoal(ctx.sql, ctx.playerId);
  return [
    ...goals.map((g) => ({ date: g.targetDate ?? g.vaultDate, choice: { goalId: g.id, vault: null, title: hideAmounts(g.title) } })),
    ...vaults.map((v) => ({ date: v.date, choice: { goalId: null, vault: v.key, title: hideAmounts(vaultGoalTitle(v.name)) } })),
  ]
    .sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"))
    .map((x) => x.choice);
}

/** The last timer that ended today without an answer. Under a minute is a mis-tap, not a session. */
async function openQuestion(ctx: Ctx, t: LifeToday): Promise<HomeView["question"]> {
  if (t.focus) return null;
  const [row] = await ctx.sql<{ id: string; task: string; title: string; seconds: number; goal_id: string | null; carry: boolean }[]>`
    select f.id, d.id as task, d.title, f.focused_seconds as seconds, q.goal_id, q.carry
    from focus_sessions f join daily_quests d on d.id = f.daily_quest_id join quest_definitions q on q.id = d.quest_def_id
    where f.player_id = ${ctx.playerId} and f.local_date = ${t.date} and f.ended_at is not null and f.focused_seconds >= 60
      and f.not_yet_at is null and d.status = 'open' and not q.auto_only
      and not exists (select 1 from action_log a where a.focus_session_id = f.id and a.kind <> 'stuck')
    order by f.ended_at desc limit 1
  `;
  return row ? { taskId: row.task, title: row.title, sessionId: row.id, minutes: Math.floor(row.seconds / 60), words: needsWords(row) } : null;
}

export async function getHome(ctx: Ctx): Promise<HomeView> {
  const t = await getToday(ctx);
  const c = t.companion!;
  const question = await openQuestion(ctx, t);
  const step = chooseStep(t);
  const task = step && t.tasks.find((x) => x.id === step.id);
  const note = step && c.tasks[step.id];
  return {
    date: t.date,
    rafa: rafaSays(t, Boolean(question)),
    goal: c.goal && { id: c.goal.id, title: hideAmounts(c.goal.title), reason: hideAmounts(c.goal.reason), progressPct: c.goal.progressPct, when: goalDate(c.goal, t.date) },
    choices: c.goal ? [] : await goalChoices(ctx, t.date),
    step: step && task ? { id: task.id, title: task.title, minutes: step.minutes, firstStep: note?.firstStep ?? "", misses: note?.misses ?? 0, own: Boolean(note?.own), goal: Boolean(note?.goal), words: Boolean(note?.words) } : null,
    focus: t.focus && { ...t.focus, title: t.tasks.find((x) => x.id === t.focus?.dailyQuestId)?.title ?? null, words: Boolean(t.focus.dailyQuestId && c.tasks[t.focus.dailyQuestId]?.words) },
    question,
    drift: t.focus && t.intervention ? t.intervention.id : null,
    time: c.time,
    usualMinutes: c.usualMinutes,
    wins: PILLARS.map((p) => t.score.winPillars[p]),
  };
}

/** The task a record is about. Only today's own tasks can be answered for. */
async function taskRow(ctx: Ctx, dailyQuestId: string) {
  const [row] = await ctx.sql<{ id: string; title: string; def: string; goal_id: string | null; carry: boolean; status: string }[]>`
    select d.id, d.title, d.quest_def_id as def, q.goal_id, q.carry, d.status
    from daily_quests d join quest_definitions q on q.id = d.quest_def_id
    where d.id = ${dailyQuestId} and d.player_id = ${ctx.playerId} and d.local_date = ${today(ctx)}
  `;
  if (!row) throw notFound("That task is not on today's list");
  return row;
}

/**
 * "What did you actually finish?" A timer never answers this for you. Finished ticks the task and saves your words
 * with it, in one transaction. Not finished keeps the task open. Neither ever counts as money.
 */
export async function saveOutcome(ctx: Ctx, input: OutcomeInput) {
  const task = await taskRow(ctx, input.dailyQuestId);
  if (input.finished && needsWords(task) && input.note.length < 2) throw badRequest("Say in a few words what now exists");
  if (input.sessionId) {
    const [s] = await ctx.sql`select id from focus_sessions where id = ${input.sessionId} and player_id = ${ctx.playerId} and daily_quest_id = ${task.id}`;
    if (!s) throw notFound("That session is not about this task");
  }
  const log = async (q: Q) => {
    await q`
      insert into action_log (player_id, local_date, kind, task_title, daily_quest_id, quest_def_id, goal_id, focus_session_id, note, link, created_at)
      values (${ctx.playerId}, ${today(ctx)}, ${input.finished ? "finished" : "unfinished"}, ${task.title.slice(0, 200)}, ${task.id}, ${task.def},
              ${task.goal_id}, ${input.sessionId}, ${input.note}, ${input.link}, ${ctx.now})
      on conflict do nothing
    `;
  };
  if (!input.finished) {
    await log(ctx.sql);
    await answerNotYet(ctx, task.id); // the board stops asking too
    return;
  }
  // Finishing ends a timer that is still going on this task; the minutes you did are kept.
  const [live] = await ctx.sql`
    select id from focus_sessions where player_id = ${ctx.playerId} and daily_quest_id = ${task.id} and status in ('running', 'paused')
  `;
  await completeQuest(ctx, task.id, log);
  if (live) await stopFocus(ctx).catch(() => {}); // it may have run out by itself in the meantime
}

/** Records what got in the way and answers with one practical change. Saying it often becomes a memory only if you approve. */
export async function reportStuck(ctx: Ctx, obstacle: Obstacle, dailyQuestId: string | null, note: string): Promise<StuckAdvice> {
  const task = dailyQuestId ? await taskRow(ctx, dailyQuestId) : null;
  const advice = stuckAdvice(obstacle, await getToday(ctx), task?.id ?? null);
  const date = today(ctx);
  await ctx.sql`
    insert into action_log (player_id, local_date, kind, obstacle, task_title, daily_quest_id, quest_def_id, goal_id, note, created_at)
    values (${ctx.playerId}, ${date}, 'stuck', ${obstacle}, ${(task?.title ?? "").slice(0, 200)}, ${task?.id ?? null}, ${task?.def ?? null}, ${task?.goal_id ?? null}, ${note}, ${ctx.now})
  `;
  const lesson = OBSTACLE_LESSON[obstacle];
  if (lesson) {
    const days = await ctx.sql<{ d: string }[]>`
      select distinct local_date::text as d from action_log
      where player_id = ${ctx.playerId} and kind = 'stuck' and obstacle = ${obstacle} and local_date > ${addDays(date, -14)} order by d
    `;
    if (days.length >= REPEATED) await proposePatterns(ctx, [{ text: lesson, lesson, evidenceDates: days.map((r) => r.d) }]);
  }
  return advice;
}

/** "I have two hours today." Counted from now, so what you already did today is not taken off it. */
export async function setTime(ctx: Ctx, minutes: number | null) {
  const done = minutes === null ? 0 : (await getToday(ctx)).focusMinutes;
  const day = minutes === null ? null : today(ctx);
  await ctx.sql`
    insert into lifeos_settings (player_id, available_minutes, available_on, available_after) values (${ctx.playerId}, ${minutes}, ${day}, ${done})
    on conflict (player_id) do update set
      available_minutes = coalesce(excluded.available_minutes, lifeos_settings.available_minutes),
      available_on = excluded.available_on, available_after = excluded.available_after, updated_at = ${ctx.now}
  `;
}

/** Letting a step go is a decision, not a failure: it leaves the list, and what you recorded about it stays. */
export async function letGo(ctx: Ctx, dailyQuestId: string) {
  const task = await taskRow(ctx, dailyQuestId);
  if (!task.carry) throw conflict("Only a step you wrote can be let go here. Repeating missions are changed in the game.");
  await ctx.sql.begin(async (tx) => {
    await tx`update quest_definitions set carry = false where id = ${task.def} and player_id = ${ctx.playerId}`;
    await tx`update daily_quests set status = 'skipped' where id = ${task.id} and status = 'open'`;
  });
}

export interface LogEntry {
  id: string;
  date: string;
  kind: "finished" | "unfinished" | "stuck";
  title: string;
  obstacle: Obstacle | null;
  note: string;
  link: string;
  goalId: string | null;
}

export async function listLog(q: Q, playerId: string, limit = 60): Promise<LogEntry[]> {
  return q<LogEntry[]>`
    select id, local_date::text as date, kind, task_title as title, obstacle, note, link, goal_id as "goalId"
    from action_log where player_id = ${playerId} order by created_at desc, id limit ${limit}
  `;
}

export async function updateLog(ctx: Ctx, id: string, patch: { note?: string; link?: string }) {
  const rows = await ctx.sql`
    update action_log set note = coalesce(${patch.note ?? null}, note), link = coalesce(${patch.link ?? null}, link)
    where id = ${id} and player_id = ${ctx.playerId} returning id
  `;
  if (!rows.length) throw notFound("Record not found");
}

export async function deleteLog(ctx: Ctx, id: string) {
  const rows = await ctx.sql`delete from action_log where id = ${id} and player_id = ${ctx.playerId} returning id`;
  if (!rows.length) throw notFound("Record not found");
}
