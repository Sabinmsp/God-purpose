import "server-only";
import { z } from "zod";
import {
  MAX_SNOOZES_PER_DAY,
  PROOF_KEY_LIST,
  SNOOZE_MINUTES,
  SPECIALISTS,
  darwinHm,
  darwinInstant,
  hmSchema,
  missedScheduledDays,
  nextDueAt,
  pickFocus,
  stepMinutes,
  stepTitle,
  stepUrl,
  suggestSize,
  withinReminderHours,
  type CoachView,
  type GoalStepView,
  type PillarGoalView,
  type ProofKey,
} from "@/lib/shared/coach";
import type { PushPayload } from "@/lib/shared/nudge";
import { PILLARS, PILLAR_META, type Pillar } from "@/lib/shared/pillars";
import { addDays, daysBetween, isValidDate, localDate, weekdayOf } from "@/lib/shared/time";
import type { GameEvent } from "@/lib/shared/types";
import type { Q, Sql } from "../db";
import { AppError, badRequest, conflict, notFound } from "../errors";
import { mintStepToken, parseActionToken, verifyStepToken } from "../push/token";
import { STEP_COLUMNS, ensureStepQuest, type StepRow } from "./goalSteps";
import { mutate, today, type Ctx } from "./progress";
import { completeDailyInTx } from "./quests";
import { pushToPlayer } from "./reminders";
import { wellbeingSummary } from "./wellbeing";

/**
 * The goal coach behind the four pillar agents. Every change goes through
 * here, whether the AI asked for it with a tool or the player pressed a
 * button, so the rules are the same either way. Every query is scoped to the
 * player in `ctx`; ids coming from the AI or a browser are only ever looked
 * up together with that player.
 */

// ── Inputs (validated here, whoever calls) ─────────────────────────────────

const pillar = z.enum(PILLARS);
const text = (max: number) => z.string().trim().min(2).max(max);

export const saveGoalInput = z.object({
  pillar,
  title: text(100),
  doneDefinition: z.array(text(160)).min(1).max(5),
  deadline: z.string().refine(isValidDate, "must be YYYY-MM-DD").nullable(),
  sessionMinutes: z.number().int().min(5).max(240),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  remindAt: hmSchema,
  replacesCurrent: z.boolean(),
});
export type SaveGoalInput = z.infer<typeof saveGoalInput>;

export const nextStepInput = z.object({
  pillar,
  title: text(120),
  minutes: z.number().int().min(5).max(240),
  smallTitle: text(120),
  smallMinutes: z.number().int().min(2).max(240),
  proofKey: z.enum(PROOF_KEY_LIST as [ProofKey, ...ProofKey[]]).nullable(),
});
export type NextStepInput = z.infer<typeof nextStepInput>;

export const reminderInput = z.object({
  pillar,
  time: hmSchema.nullable(),
  date: z.string().refine(isValidDate, "must be YYYY-MM-DD").nullable(),
  inMinutes: z.number().int().min(5).max(24 * 60).nullable(),
  everyScheduledDay: z.boolean(),
});
export type ReminderInput = z.infer<typeof reminderInput>;

// ── Reads ─────────────────────────────────────────────────────────────────

interface GoalRow {
  pillar: Pillar;
  goal_id: string;
  title: string;
  target_date: string | null;
  done_definition: string[];
  session_minutes: number;
  days_of_week: number[];
  remind_at: string;
  created_at: Date;
}

const toStepView = (s: StepRow, remindAt: Date | null = null): GoalStepView => ({
  id: s.id,
  pillar: s.pillar,
  title: s.title,
  minutes: s.minutes,
  smallTitle: s.small_title,
  smallMinutes: s.small_minutes,
  size: s.size,
  proofKey: (s.proof_key as ProofKey | null) ?? null,
  status: s.status,
  proof: s.proof,
  completedOn: s.completed_on,
  remindAt: remindAt?.toISOString() ?? null,
});

async function goalRows(q: Q, playerId: string) {
  return q<GoalRow[]>`
    select pg.pillar, pg.goal_id, g.title, g.target_date, pg.done_definition, pg.session_minutes, pg.days_of_week, pg.remind_at, pg.created_at
    from pillar_goals pg join goals g on g.id = pg.goal_id
    where pg.player_id = ${playerId}
    order by array_position(array['mental','physical','spiritual','financial'], pg.pillar)
  `;
}

async function loadStep(q: Q, playerId: string, stepId: string): Promise<StepRow> {
  if (!z.uuid().safeParse(stepId).success) throw notFound("Step not found");
  const [step] = await q<StepRow[]>`select ${q.unsafe(STEP_COLUMNS)} from goal_steps where id = ${stepId} and player_id = ${playerId}`;
  if (!step) throw notFound("Step not found");
  return step;
}

async function nextStepOf(q: Q, playerId: string, p: Pillar): Promise<StepRow | null> {
  const [step] = await q<StepRow[]>`
    select ${q.unsafe(STEP_COLUMNS)} from goal_steps where player_id = ${playerId} and pillar = ${p} and status = 'next'
  `;
  return step ?? null;
}

/** Everything the Today screen and the agents need to know about the four goals. */
export async function coachView(q: Q, playerId: string, now: Date, checkin?: { energy: number | null; focus: number | null } | null): Promise<CoachView> {
  const date = localDate(now);
  const [goals, steps, counts, reminders, won] = await Promise.all([
    goalRows(q, playerId),
    q<StepRow[]>`
      select ${q.unsafe(STEP_COLUMNS)} from (
        select *, row_number() over (partition by pillar, status order by coalesce(completed_at, created_at) desc) as rn
        from goal_steps where player_id = ${playerId} and status in ('next', 'done')
      ) s where rn <= 5
      order by coalesce(completed_at, created_at) desc
    `,
    q<{ pillar: Pillar; n: number; last: string | null }[]>`
      select pillar, count(*)::int as n, max(completed_on) as last from goal_steps
      where player_id = ${playerId} and status = 'done' group by pillar
    `,
    q<{ pillar: Pillar; kind: string; due_at: Date; step_id: string | null }[]>`
      select pillar, kind, due_at, step_id from goal_reminders
      where player_id = ${playerId} and status = 'scheduled' order by due_at
    `,
    q<{ pillar: Pillar }[]>`select distinct pillar from daily_quests where player_id = ${playerId} and local_date = ${date} and status = 'done'`,
  ]);
  const views: PillarGoalView[] = goals.map((g) => {
    const mine = steps.filter((s) => s.pillar === g.pillar);
    const next = mine.find((s) => s.status === "next") ?? null;
    const c = counts.find((r) => r.pillar === g.pillar);
    const due = reminders.filter((r) => r.pillar === g.pillar);
    const nextOnce = next ? due.find((r) => r.kind === "once" && r.step_id === next.id) : undefined;
    return {
      pillar: g.pillar,
      goalId: g.goal_id,
      title: g.title,
      doneDefinition: g.done_definition,
      deadline: g.target_date,
      sessionMinutes: g.session_minutes,
      daysOfWeek: g.days_of_week,
      remindAt: g.remind_at,
      nextReminderAt: due[0]?.due_at.toISOString() ?? null,
      next: next ? toStepView(next, nextOnce?.due_at ?? null) : null,
      done: mine.filter((s) => s.status === "done").map((s) => toStepView(s)),
      doneCount: c?.n ?? 0,
      missedDays: missedScheduledDays(g.days_of_week, c?.last ?? null, localDate(g.created_at), date),
    };
  });
  const scheduledToday = views.filter((v) => v.next && v.daysOfWeek.includes(weekdayOf(date)));
  const focus = pickFocus(
    (scheduledToday.length ? scheduledToday : views.filter((v) => v.next)).map((v) => ({
      pillar: v.pillar,
      lastDone: v.done[0]?.completedOn ?? null,
      wonToday: won.some((w) => w.pillar === v.pillar),
    })),
  );
  if (checkin === undefined) checkin = (await wellbeingSummary(q, playerId, date)).today;
  return { goals: views, focus, suggestedSize: suggestSize(checkin) };
}

// ── Changes ───────────────────────────────────────────────────────────────

/** Replaces the pillar's waiting regular reminder with the next one on its schedule. */
async function rescheduleRegular(q: Q, playerId: string, p: Pillar, schedule: { daysOfWeek: number[]; remindAt: string }, after: Date) {
  await q`delete from goal_reminders where player_id = ${playerId} and pillar = ${p} and kind = 'regular' and status = 'scheduled'`;
  const due = nextDueAt(schedule, after);
  if (!due) return null;
  await q`insert into goal_reminders (player_id, pillar, kind, due_at, created_at) values (${playerId}, ${p}, 'regular', ${due}, ${after})`;
  return due;
}

/** Sets (or updates) the pillar's goal and its weekly plan, and schedules the first reminder. */
export async function saveGoal(ctx: Ctx, raw: SaveGoalInput) {
  const input = saveGoalInput.parse(raw);
  const date = today(ctx);
  if (input.deadline && input.deadline <= date) throw badRequest("The deadline must be after today");
  if (input.deadline && daysBetween(date, input.deadline) > 730) throw badRequest("Pick a deadline within two years");
  if (!withinReminderHours(input.remindAt)) throw badRequest("Reminders can only be between 06:00 and 22:30");
  const days = [...new Set(input.daysOfWeek)].sort();
  const description = input.doneDefinition.map((d) => `• ${d}`).join("\n");

  return ctx.sql.begin(async (tx) => {
    const [current] = await tx<{ goal_id: string }[]>`select goal_id from pillar_goals where player_id = ${ctx.playerId} and pillar = ${input.pillar} for update`;
    let goalId: string | undefined = current?.goal_id;
    if (current && input.replacesCurrent) {
      await tx`update goals set status = 'archived', updated_at = ${ctx.now} where id = ${current.goal_id} and player_id = ${ctx.playerId}`;
      await tx`update goal_steps set status = 'dropped' where player_id = ${ctx.playerId} and pillar = ${input.pillar} and status = 'next'`;
      goalId = undefined;
    }
    if (goalId) {
      await tx`
        update goals set title = ${input.title}, description = ${description}, target_date = ${input.deadline}, status = 'active', updated_at = ${ctx.now}
        where id = ${goalId} and player_id = ${ctx.playerId}
      `;
    } else {
      const [g] = await tx<{ id: string }[]>`
        insert into goals (player_id, pillar, title, description, unit, start_date, target_date, milestones, notes, sort_order)
        values (${ctx.playerId}, ${input.pillar}, ${input.title}, ${description}, '', ${date}, ${input.deadline}, ${tx.json([] as never)}, 'Set with your pillar coach', 1)
        returning id
      `;
      goalId = g.id;
    }
    await tx`
      insert into pillar_goals (player_id, pillar, goal_id, done_definition, session_minutes, days_of_week, remind_at, created_at, updated_at)
      values (${ctx.playerId}, ${input.pillar}, ${goalId}, ${input.doneDefinition}, ${input.sessionMinutes}, ${days}, ${input.remindAt}, ${ctx.now}, ${ctx.now})
      on conflict (player_id, pillar) do update set
        goal_id = excluded.goal_id, done_definition = excluded.done_definition, session_minutes = excluded.session_minutes,
        days_of_week = excluded.days_of_week, remind_at = excluded.remind_at, updated_at = excluded.updated_at
    `;
    const nextReminder = await rescheduleRegular(tx, ctx.playerId, input.pillar, { daysOfWeek: days, remindAt: input.remindAt }, ctx.now);
    return { goalId: goalId!, nextReminder, replaced: Boolean(current && input.replacesCurrent) };
  });
}

/** Agrees the next concrete step (with a smaller version) and puts it on today's board. */
export async function setNextStep(ctx: Ctx, raw: NextStepInput) {
  const input = nextStepInput.parse(raw);
  return ctx.sql.begin(async (tx) => {
    const [goal] = await tx<{ goal_id: string; session_minutes: number }[]>`
      select goal_id, session_minutes from pillar_goals where player_id = ${ctx.playerId} and pillar = ${input.pillar} for update
    `;
    if (!goal) throw conflict(`There is no ${PILLAR_META[input.pillar].name} goal yet. Save the goal first.`, "NO_GOAL");
    if (input.minutes > goal.session_minutes) throw badRequest(`That step takes ${input.minutes} min but the player has ${goal.session_minutes} min per session. Make it fit.`);
    if (input.smallMinutes >= input.minutes) throw badRequest("The smaller version must take less time than the full step");
    if (input.smallTitle.toLowerCase() === input.title.toLowerCase()) throw badRequest("The smaller version must be a different, smaller action");
    await tx`update goal_steps set status = 'dropped' where player_id = ${ctx.playerId} and pillar = ${input.pillar} and status = 'next'`;
    const [step] = await tx<StepRow[]>`
      insert into goal_steps (player_id, pillar, goal_id, title, minutes, small_title, small_minutes, proof_key, created_at)
      values (${ctx.playerId}, ${input.pillar}, ${goal.goal_id}, ${input.title}, ${input.minutes}, ${input.smallTitle}, ${input.smallMinutes}, ${input.proofKey}, ${ctx.now})
      returning ${tx.unsafe(STEP_COLUMNS)}
    `;
    const questId = await ensureStepQuest(tx, ctx.playerId, step, today(ctx));
    return { step: toStepView(step), onBoardToday: Boolean(questId) };
  });
}

/** Switches a waiting step between its full and smaller version. */
export async function resizeStep(ctx: Ctx, stepId: string, size: "full" | "small") {
  return ctx.sql.begin(async (tx) => {
    const step = await loadStep(tx, ctx.playerId, stepId);
    if (step.status !== "next") throw conflict("Only the waiting step can be changed");
    const [updated] = await tx<StepRow[]>`update goal_steps set size = ${size} where id = ${step.id} returning ${tx.unsafe(STEP_COLUMNS)}`;
    await ensureStepQuest(tx, ctx.playerId, updated, today(ctx));
    return toStepView(updated);
  });
}

/**
 * Records that a step was really done, once. It finishes the step's quest on
 * today's board, so XP, streaks and the Story follow the usual rules.
 */
export async function completeStep(ctx: Ctx, stepId: string, note = "") {
  let step: StepRow | null = null;
  let xpCounted = true;
  const events: GameEvent[] = await mutate(ctx, async (tx) => {
    const s = await loadStep(tx, ctx.playerId, stepId);
    if (s.status === "done") throw conflict(`Already recorded as done on ${s.completed_on}`, "ALREADY_DONE");
    if (s.status === "dropped") throw conflict("That step was replaced by a newer one", "STEP_REPLACED");
    await tx`update goal_steps set proof = 'confirmed', note = ${note.slice(0, 300)} where id = ${s.id}`;
    const questId = await ensureStepQuest(tx, ctx.playerId, s, today(ctx));
    let out: GameEvent[] = [];
    if (questId) out = await completeDailyInTx(tx, ctx, questId);
    else xpCounted = false;
    // Covers the no-XP case (this pillar's goal-step quest was already won today).
    await tx`
      update goal_steps set status = 'done', completed_at = ${ctx.now}, completed_on = ${today(ctx)}
      where id = ${s.id} and status = 'next'
    `;
    await tx`update goal_reminders set status = 'cancelled' where player_id = ${ctx.playerId} and step_id = ${s.id} and kind = 'once' and status = 'scheduled'`;
    [step] = await tx<StepRow[]>`select ${tx.unsafe(STEP_COLUMNS)} from goal_steps where id = ${s.id}`;
    return out;
  });
  const xp = events.reduce((n, e) => (e.type === "xp" ? n + e.amount : n), 0);
  return { step: toStepView(step!), events, xp, xpCounted };
}

/** "Remind me later": one extra reminder for this step, a little later. */
export async function snoozeStep(sql: Sql, playerId: string, stepId: string, now: Date, minutes = SNOOZE_MINUTES) {
  return sql.begin(async (tx) => {
    const step = await loadStep(tx, playerId, stepId);
    if (step.status !== "next") throw conflict("That step is no longer waiting", "STEP_NOT_WAITING");
    const [{ n }] = await tx<{ n: number }[]>`
      select count(*)::int as n from goal_reminders
      where player_id = ${playerId} and step_id = ${step.id} and kind = 'once' and created_at >= ${darwinInstant(localDate(now), "00:00")}
    `;
    if (n >= MAX_SNOOZES_PER_DAY) throw conflict(`That's ${MAX_SNOOZES_PER_DAY} snoozes today. Try the smaller step instead.`, "SNOOZE_LIMIT");
    const due = new Date(now.getTime() + minutes * 60_000);
    if (!withinReminderHours(darwinHm(due)) || localDate(due) !== localDate(now)) {
      throw conflict("That would be too late tonight. Your next regular reminder will bring it back.", "TOO_LATE");
    }
    await tx`update goal_reminders set status = 'cancelled' where player_id = ${playerId} and step_id = ${step.id} and kind = 'once' and status = 'scheduled'`;
    await tx`
      insert into goal_reminders (player_id, pillar, kind, due_at, step_id, created_at)
      values (${playerId}, ${step.pillar}, 'once', ${due}, ${step.id}, ${now})
    `;
    return { dueAt: due, step: toStepView(step, due) };
  });
}

/** Sets a one-off reminder, or changes the regular reminder time for every scheduled day. */
export async function scheduleReminder(ctx: Ctx, raw: ReminderInput) {
  const input = reminderInput.parse(raw);
  return ctx.sql.begin(async (tx) => {
    const [goal] = await tx<{ days_of_week: number[]; remind_at: string }[]>`
      select days_of_week, remind_at from pillar_goals where player_id = ${ctx.playerId} and pillar = ${input.pillar} for update
    `;
    if (!goal) throw conflict(`There is no ${PILLAR_META[input.pillar].name} goal yet. Save the goal first.`, "NO_GOAL");
    if (input.everyScheduledDay) {
      if (!input.time) throw badRequest("Give the new daily time as HH:MM");
      if (!withinReminderHours(input.time)) throw badRequest("Reminders can only be between 06:00 and 22:30");
      await tx`update pillar_goals set remind_at = ${input.time}, updated_at = ${ctx.now} where player_id = ${ctx.playerId} and pillar = ${input.pillar}`;
      const due = await rescheduleRegular(tx, ctx.playerId, input.pillar, { daysOfWeek: goal.days_of_week, remindAt: input.time }, ctx.now);
      return { kind: "regular" as const, dueAt: due };
    }
    let due: Date;
    if (input.inMinutes != null) due = new Date(ctx.now.getTime() + input.inMinutes * 60_000);
    else if (input.time) due = darwinInstant(input.date ?? today(ctx), input.time);
    else throw badRequest("Give either a time (HH:MM, optionally with a date) or a number of minutes from now");
    if (due <= ctx.now) throw badRequest("That time has already passed");
    if (due.getTime() - ctx.now.getTime() > 14 * 86_400_000) throw badRequest("One-off reminders can be at most 14 days ahead");
    if (!withinReminderHours(darwinHm(due))) throw badRequest("Reminders can only be between 06:00 and 22:30");
    const step = await nextStepOf(tx, ctx.playerId, input.pillar);
    const [{ n }] = await tx<{ n: number }[]>`
      select count(*)::int as n from goal_reminders where player_id = ${ctx.playerId} and pillar = ${input.pillar} and kind = 'once' and status = 'scheduled'
    `;
    if (n >= 3) throw conflict("This pillar already has 3 one-off reminders waiting");
    await tx`
      insert into goal_reminders (player_id, pillar, kind, due_at, step_id, created_at)
      values (${ctx.playerId}, ${input.pillar}, 'once', ${due}, ${step?.id ?? null}, ${ctx.now})
    `;
    return { kind: "once" as const, dueAt: due };
  });
}

/** What the agent reads before deciding: the goal, the steps, the misses, today's energy. */
export async function readPillar(ctx: Ctx, p: Pillar) {
  const view = await coachView(ctx.sql, ctx.playerId, ctx.now);
  const goal = view.goals.find((g) => g.pillar === p) ?? null;
  const checkin = (await wellbeingSummary(ctx.sql, ctx.playerId, today(ctx))).today;
  return {
    pillar: p,
    specialist: SPECIALISTS[p].name,
    today: today(ctx),
    goal,
    suggestedSize: view.suggestedSize,
    checkinToday: checkin ? { energy: checkin.energy, focus: checkin.focus, sleepMinutes: checkin.sleepMinutes } : null,
    isFocusToday: view.focus === p,
  };
}

// ── The scheduler ─────────────────────────────────────────────────────────

/** A reminder that is this late is not sent (the moment passed); the schedule moves on. */
const STALE_MS = 3 * 60 * 60 * 1000;

export interface GoalReminderRun {
  claimed: number;
  sent: number;
  delivered: number;
  skipped: number;
}

/**
 * Sends every goal reminder that is due. Called every few minutes by the
 * scheduler, with or without the game open. Each due row is claimed with one
 * UPDATE first, so two runs at once can never send the same reminder. If
 * several pillars are due together the player gets one notification, for the
 * pillar that deserves the effort most, sized to today's energy.
 */
export async function runGoalReminders(sql: Sql, now: Date, origin?: string): Promise<GoalReminderRun> {
  const run: GoalReminderRun = { claimed: 0, sent: 0, delivered: 0, skipped: 0 };
  const stale = await sql<{ id: string; player_id: string; pillar: Pillar; kind: string }[]>`
    update goal_reminders set status = 'skipped'
    where status = 'scheduled' and due_at < ${new Date(now.getTime() - STALE_MS)}
    returning id, player_id, pillar, kind
  `;
  run.skipped += stale.length;
  const claimed = await sql<{ id: string; player_id: string; pillar: Pillar; kind: "regular" | "once"; step_id: string | null }[]>`
    update goal_reminders set status = 'sending'
    where status = 'scheduled' and due_at <= ${now}
    returning id, player_id, pillar, kind, step_id
  `;
  run.claimed = claimed.length;

  const byPlayer = new Map<string, (typeof claimed)[number][]>();
  for (const r of claimed) byPlayer.set(r.player_id, [...(byPlayer.get(r.player_id) ?? []), r]);
  // Regular reminders always move on to the next scheduled day, sent or not.
  const reschedule = [...stale.filter((r) => r.kind === "regular"), ...claimed.filter((r) => r.kind === "regular")];

  for (const [playerId, rows] of byPlayer) {
    try {
      const sentId = await sendForPlayer(sql, playerId, rows, now, origin);
      if (sentId) {
        run.sent++;
        const [{ delivered }] = await sql<{ delivered: number }[]>`select delivered from goal_reminders where id = ${sentId}`;
        run.delivered += delivered;
      }
      run.skipped += rows.filter((r) => r.id !== sentId).length;
    } catch (err) {
      console.error("[goal-reminders] failed for a player", err);
      await sql`update goal_reminders set status = 'skipped' where id in ${sql(rows.map((r) => r.id))} and status = 'sending'`;
    }
  }

  for (const r of reschedule) {
    const [g] = await sql<{ days_of_week: number[]; remind_at: string }[]>`
      select days_of_week, remind_at from pillar_goals where player_id = ${r.player_id} and pillar = ${r.pillar}
    `;
    if (!g) continue;
    const due = nextDueAt({ daysOfWeek: g.days_of_week, remindAt: g.remind_at }, now);
    if (due) {
      await sql`
        insert into goal_reminders (player_id, pillar, kind, due_at, created_at) values (${r.player_id}, ${r.pillar}, 'regular', ${due}, ${now})
        on conflict do nothing
      `;
    }
  }
  return run;
}

async function sendForPlayer(
  sql: Sql,
  playerId: string,
  rows: { id: string; pillar: Pillar; kind: "regular" | "once"; step_id: string | null }[],
  now: Date,
  origin?: string,
): Promise<string | null> {
  const view = await coachView(sql, playerId, now);
  const date = localDate(now);
  const eligible = rows.filter((r) => {
    const g = view.goals.find((v) => v.pillar === r.pillar);
    if (!g) return false;
    // A one-off reminder for a step that is already done (or replaced) stays quiet.
    if (r.kind === "once" && r.step_id && g.next?.id !== r.step_id) return false;
    // Nothing to nag about if today's step for this pillar is already done.
    return !g.done.some((s) => s.completedOn === date) || Boolean(g.next && r.kind === "once");
  });
  const pick = pickFocus(
    eligible.map((r) => {
      const g = view.goals.find((v) => v.pillar === r.pillar)!;
      return { pillar: r.pillar, lastDone: g.done[0]?.completedOn ?? null, wonToday: !g.next };
    }),
  );
  const chosen = eligible.find((r) => r.pillar === pick) ?? null;
  const others = rows.filter((r) => r !== chosen);
  if (others.length) {
    await sql`update goal_reminders set status = ${chosen ? "merged" : "skipped"} where id in ${sql(others.map((r) => r.id))}`;
  }
  if (!chosen) return null;

  const g = view.goals.find((v) => v.pillar === chosen.pillar)!;
  let payload: PushPayload;
  if (g.next) {
    const step = g.next.size === "full" && view.suggestedSize === "small" ? { ...g.next, size: "small" as const } : g.next;
    if (step.size !== g.next.size) {
      await sql`update goal_steps set size = 'small' where id = ${step.id} and player_id = ${playerId} and status = 'next'`;
    }
    const [row] = await sql<StepRow[]>`select ${sql.unsafe(STEP_COLUMNS)} from goal_steps where id = ${step.id}`;
    await ensureStepQuest(sql, playerId, row, date);
    const lines = [
      `${stepTitle(step)} · ${stepMinutes(step)} min`,
      step.size === "small" && view.suggestedSize === "small"
        ? "Low-energy day, so here's the smaller version."
        : g.missedDays > 0
          ? "Pick up where you left off. One step is enough."
          : `Toward: ${g.title}`,
    ];
    payload = {
      title: `🎯 ${SPECIALISTS[g.pillar].name}: time for your step`,
      items: [{ body: lines.join("\n"), token: null }],
      fallback: lines.join("\n"),
      undo: null,
      url: stepUrl(step.id),
      goal: { start: stepUrl(step.id), later: mintStepToken(playerId, step.id, now) },
    };
  } else {
    const body = `You finished your last ${PILLAR_META[g.pillar].name} step. Ask ${SPECIALISTS[g.pillar].name} for the next one toward “${g.title}”.`;
    payload = { title: "🎯 Plan your next step", items: [], fallback: body, undo: null, url: `/?view=today&ask=${g.pillar}` };
  }
  const delivered = await pushToPlayer(sql, playerId, payload, now, origin);
  await sql`
    update goal_reminders set status = 'sent', sent_at = ${now}, delivered = ${delivered}, step_id = coalesce(step_id, ${g.next?.id ?? null})
    where id = ${chosen.id}
  `;
  return chosen.id;
}

/** The notification's "Later" button. Authorised by the signed step token alone. */
export async function snoozeFromToken(sql: Sql, token: string, now: Date): Promise<PushPayload> {
  const parsed = parseActionToken(token);
  if (!parsed) throw new AppError(403, "This reminder can't be used", "BAD_TOKEN");
  const [row] = await sql<{ player_id: string }[]>`select player_id from goal_steps where id = ${parsed.questId}`;
  const verdict = row ? verifyStepToken(parsed, row.player_id, now) : "bad";
  if (!row || verdict === "bad") throw new AppError(403, "This reminder can't be used", "BAD_TOKEN");
  if (verdict === "expired") throw new AppError(410, "This reminder is from another day. Open Four Wins for today's step.", "EXPIRED");
  const url = stepUrl(parsed.questId);
  try {
    const { dueAt, step } = await snoozeStep(sql, row.player_id, parsed.questId, now);
    return {
      title: `⏰ Later it is: ${darwinHm(dueAt)}`,
      items: [],
      fallback: `${stepTitle(step)}. I'll remind you again at ${darwinHm(dueAt)}.`,
      undo: null,
      url,
      goal: { start: url, later: null },
    };
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
    return { title: "Four Wins", items: [], fallback: err.message, undo: null, url, goal: { start: url, later: null } };
  }
}

/** The Darwin date of the next day on the schedule, for friendly wording. */
export const nextScheduledDate = (daysOfWeek: number[], from: string) => {
  for (let i = 0; i < 8; i++) if (daysOfWeek.includes(weekdayOf(addDays(from, i)))) return addDays(from, i);
  return null;
};
