import "server-only";
import { adapt, earnAction, nextUnfinished, smallerStep, stepsFor, type Reason, type Stage } from "@/lib/shared/lifeos/follow";
import type { PromiseInput } from "@/lib/shared/lifeos/schemas";
import type { EarnView, FollowView } from "@/lib/shared/lifeos/types";
import type { Pillar } from "@/lib/shared/pillars";
import { addDays, daysBetween, localDate } from "@/lib/shared/time";
import type { Q, Tx } from "../db";
import { conflict, notFound } from "../errors";
import { today, type Ctx } from "./progress";
import { ensureBoard } from "./quests";

/** The same fixed XP as a task you add yourself, so a promise or a step is never a way to big rewards. */
const TASK_XP = 10;
/** A smaller step's timer: five minutes, then the board asks "Done?". */
export const STEP_MINUTES = 5;
const MAX_OPPORTUNITIES = 50;

/** One change at a time per player (the same lock the timers use), so the board and a browser can't race. */
function locked<T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return ctx.sql.begin(async (tx) => {
    await tx`select id from players where id = ${ctx.playerId} for update`;
    return fn(tx);
  }) as Promise<T>;
}

/**
 * A task for today only. Like a one-off you add yourself it is archived at once: it never comes back and does not count
 * towards the limit of repeating quests. Its own length sets its timer and when the "Done?" question comes.
 */
async function addOneOff(tx: Tx, ctx: Ctx, pillar: Pillar, title: string, minutes: number): Promise<string> {
  const date = today(ctx);
  await ensureBoard(tx, ctx.playerId, date);
  const [def] = await tx<{ id: string }[]>`
    insert into quest_definitions (player_id, pillar, title, xp, on_board, days_of_week, sort_order, archived_at)
    values (${ctx.playerId}, ${pillar}, ${title}, ${TASK_XP}, false, ${[0, 1, 2, 3, 4, 5, 6]}, 200, ${ctx.now})
    returning id
  `;
  const [dq] = await tx<{ id: string }[]>`
    insert into daily_quests (player_id, local_date, quest_def_id, pillar, title, xp)
    values (${ctx.playerId}, ${date}, ${def.id}, ${pillar}, ${title}, ${TASK_XP})
    returning id
  `;
  await tx`
    insert into day_plan_items (daily_quest_id, player_id, local_date, importance, minutes)
    values (${dq.id}, ${ctx.playerId}, ${date}, 2, ${minutes})
  `;
  return dq.id;
}

/**
 * Keeps the records in step, like the daily board itself. A promise whose task you finished (on the board, the
 * website or in the game) is done. An open promise is on today's board from its day on, until you finish or drop it.
 */
export async function syncFollow(tx: Tx, ctx: Ctx) {
  const date = today(ctx);
  await tx`
    update promises p set status = 'done', closed_at = coalesce(dq.completed_at, ${ctx.now})
    from follow_tasks f join daily_quests dq on dq.id = f.daily_quest_id
    where p.player_id = ${ctx.playerId} and p.status = 'open' and f.promise_id = p.id and f.kind = 'promise' and dq.status = 'done'
  `;
  // Ticked by mistake and undone the same day: open again (unless you have promised something else since).
  await tx`
    update promises p set status = 'open', closed_at = null
    where p.player_id = ${ctx.playerId} and p.status = 'done'
      and exists (select 1 from follow_tasks f join daily_quests dq on dq.id = f.daily_quest_id
                  where f.promise_id = p.id and f.kind = 'promise' and f.local_date = ${date} and dq.status = 'open')
      and not exists (select 1 from follow_tasks f join daily_quests dq on dq.id = f.daily_quest_id
                      where f.promise_id = p.id and f.kind = 'promise' and dq.status = 'done')
      and not exists (select 1 from promises o where o.player_id = ${ctx.playerId} and o.status = 'open')
  `;
  const [p] = await tx<{ id: string; title: string; pillar: Pillar; minutes: number }[]>`
    select id, title, pillar, minutes from promises where player_id = ${ctx.playerId} and status = 'open' and for_date <= ${date}
  `;
  if (!p) return;
  const [has] = await tx`select 1 from follow_tasks where promise_id = ${p.id} and kind = 'promise' and local_date = ${date}`;
  if (has) return;
  const id = await addOneOff(tx, ctx, p.pillar, p.title, p.minutes);
  await tx`
    insert into follow_tasks (daily_quest_id, player_id, kind, promise_id, local_date, created_at)
    values (${id}, ${ctx.playerId}, 'promise', ${p.id}, ${date}, ${ctx.now})
  `;
}

interface PromiseRow {
  id: string;
  title: string;
  why: string;
  done_when: string;
  for_date: string;
  at_minute: number | null;
  minutes: number;
  reason: string | null;
  created_at: Date;
  opportunity_id: string | null;
}

interface LinkRow {
  kind: "promise" | "step";
  local_date: string;
  parent_quest_id: string | null;
  id: string;
  title: string;
  status: string;
  completed_at: Date | null;
}

/** Today's income action and your promise, for the Today page and the board. No client names, no amounts. */
export async function followToday(q: Q, ctx: Ctx): Promise<{ follow: FollowView; earn: EarnView }> {
  const date = today(ctx);
  const opps = await q<{ id: string; stage: Stage; updated_at: Date }[]>`
    select id, stage, updated_at from opportunities where player_id = ${ctx.playerId} and stage not in ('paid', 'closed')
  `;
  const e = earnAction(opps.map((o) => ({ id: o.id, stage: o.stage, updatedAt: o.updated_at.toISOString() })));
  const earn: EarnView = { action: e.action, minutes: e.minutes, steps: [...e.steps], stage: e.stage, opportunityId: e.opportunityId };

  const [p] = await q<PromiseRow[]>`
    select id, title, why, done_when, for_date::text as for_date, at_minute, minutes, reason, created_at, opportunity_id
    from promises where player_id = ${ctx.playerId} and status = 'open'
  `;
  // Everything ever linked to the open promise (its days and steps), and today's smaller steps for any task.
  const mine = p
    ? await q<LinkRow[]>`
        select f.kind, f.local_date::text as local_date, f.parent_quest_id, dq.id, dq.title, dq.status, dq.completed_at
        from follow_tasks f join daily_quests dq on dq.id = f.daily_quest_id
        where f.player_id = ${ctx.playerId} and f.promise_id = ${p.id}
        order by f.created_at, dq.id
      `
    : [];
  const stepsToday = await q<LinkRow[]>`
    select f.kind, f.local_date::text as local_date, f.parent_quest_id, dq.id, dq.title, dq.status, dq.completed_at
    from follow_tasks f join daily_quests dq on dq.id = f.daily_quest_id
    where f.player_id = ${ctx.playerId} and f.kind = 'step' and f.local_date = ${date}
    order by f.created_at, dq.id
  `;

  const done = mine
    .filter((r) => r.kind === "step" && r.status === "done")
    .sort((a, b) => (a.completed_at?.getTime() ?? 0) - (b.completed_at?.getTime() ?? 0))
    .map((r) => r.title);
  const open = [...stepsToday].reverse().find((r) => r.status === "open");
  const task = mine.find((r) => r.kind === "promise" && r.local_date === date);
  // Calendar days since the day it was promised for, whether or not you opened the app in between.
  const carried = p ? Math.max(0, daysBetween(p.for_date, date)) : 0;

  const follow: FollowView = {
    promise: p
      ? {
          id: p.id,
          title: p.title,
          why: p.why,
          doneWhen: p.done_when,
          forDate: p.for_date,
          atMinute: p.at_minute,
          minutes: p.minutes,
          taskId: task?.id ?? null,
          carried,
          reason: p.reason,
          madeBefore: localDate(p.created_at) < date,
          opportunityId: p.opportunity_id,
        }
      : null,
    done,
    next: p ? nextUnfinished(stepsFor(p.title), done) : null,
    openStep: open ? { taskId: open.id, title: open.title, parentTaskId: open.parent_quest_id } : null,
  };
  return { follow, earn };
}

// ── Promises ─────────────────────────────────────────────────────────────────

/** One meaningful commitment at a time, for today or tomorrow. For today it is on the board at once. */
export function makePromise(ctx: Ctx, input: PromiseInput) {
  return locked(ctx, async (tx) => {
    const [open] = await tx`select 1 from promises where player_id = ${ctx.playerId} and status = 'open'`;
    if (open) throw conflict("You already have an open promise. Finish it or let it go first.", "PROMISE_OPEN");
    if (input.opportunityId) {
      const [o] = await tx`select 1 from opportunities where id = ${input.opportunityId} and player_id = ${ctx.playerId}`;
      if (!o) throw notFound("That opportunity is not on your list");
    }
    const forDate = input.when === "tomorrow" ? addDays(today(ctx), 1) : today(ctx);
    await tx`
      insert into promises (player_id, opportunity_id, title, why, done_when, for_date, at_minute, minutes, pillar, created_at)
      values (${ctx.playerId}, ${input.opportunityId ?? null}, ${input.title}, ${input.why}, ${input.doneWhen}, ${forDate},
              ${input.atMinute ?? null}, ${input.minutes}, ${input.pillar}, ${ctx.now})
    `;
    await syncFollow(tx, ctx);
  });
}

/** Let it go. Today's task for it is skipped (it never counts against you); what you finished stays recorded. */
export function dropPromise(ctx: Ctx, reason: Reason | null = null) {
  return locked(ctx, async (tx) => {
    const [p] = await tx<{ id: string }[]>`
      update promises set status = 'dropped', closed_at = ${ctx.now}, reason = coalesce(${reason}, reason)
      where player_id = ${ctx.playerId} and status = 'open' returning id
    `;
    if (!p) throw notFound("There is no open promise");
    await tx`
      update daily_quests set status = 'skipped'
      where status = 'open' and id in (select daily_quest_id from follow_tasks where promise_id = ${p.id} and kind = 'promise' and local_date = ${today(ctx)})
    `;
  });
}

/** Your answer to "what's in the way?". The promise gets smaller or shorter, or you let it go. Returns the one line to show. */
export async function answerWhy(ctx: Ctx, reason: Reason): Promise<string> {
  const [p] = await ctx.sql<{ id: string; minutes: number }[]>`select id, minutes from promises where player_id = ${ctx.playerId} and status = 'open'`;
  if (!p) throw notFound("There is no open promise");
  const a = adapt(reason, p.minutes);
  if (a.drop) {
    await dropPromise(ctx, reason);
    return a.say;
  }
  await locked(ctx, async (tx) => {
    await tx`update promises set reason = ${reason}, minutes = ${a.minutes} where id = ${p.id}`;
    // Today's timer for it gets the new length too.
    await tx`
      update day_plan_items set minutes = ${a.minutes}
      where daily_quest_id in (select daily_quest_id from follow_tasks where promise_id = ${p.id} and kind = 'promise' and local_date = ${today(ctx)})
    `;
  });
  return a.say;
}

// ── "I'm stuck" ──────────────────────────────────────────────────────────────

/**
 * The smaller step for a task, as a task of its own on today's board, so finishing it never finishes the bigger one.
 * For your promise it is the next unfinished step of its plan; for any other task, a smaller version of its words.
 * A step that is already there is used again; a task that already is a step stays itself.
 */
export function addStep(ctx: Ctx, parent: { id: string; title: string; pillar: Pillar }) {
  return locked(ctx, async (tx) => {
    const date = today(ctx);
    const [link] = await tx<{ kind: string; promise_id: string | null }[]>`
      select kind, promise_id from follow_tasks where daily_quest_id = ${parent.id} and player_id = ${ctx.playerId}
    `;
    if (link?.kind === "step") return { id: parent.id, title: parent.title };
    let title = smallerStep(parent.title);
    const promiseId = link?.kind === "promise" ? link.promise_id : null;
    if (promiseId) {
      const [p] = await tx<{ title: string }[]>`select title from promises where id = ${promiseId}`;
      const done = await tx<{ title: string }[]>`
        select dq.title from follow_tasks f join daily_quests dq on dq.id = f.daily_quest_id
        where f.promise_id = ${promiseId} and f.kind = 'step' and dq.status = 'done'
      `;
      title = nextUnfinished(stepsFor(p.title), done.map((d) => d.title)) ?? `First 5 min: ${p.title}`.slice(0, 80);
    }
    const [same] = await tx<{ id: string }[]>`
      select dq.id from follow_tasks f join daily_quests dq on dq.id = f.daily_quest_id
      where f.player_id = ${ctx.playerId} and f.kind = 'step' and f.local_date = ${date} and dq.status = 'open' and lower(dq.title) = lower(${title})
    `;
    if (same) return { id: same.id, title };
    const id = await addOneOff(tx, ctx, parent.pillar, title, STEP_MINUTES);
    await tx`
      insert into follow_tasks (daily_quest_id, player_id, kind, promise_id, parent_quest_id, local_date, created_at)
      values (${id}, ${ctx.playerId}, 'step', ${promiseId}, ${parent.id}, ${date}, ${ctx.now})
    `;
    return { id, title };
  });
}

// ── Opportunities (the website only: names never reach the board) ────────────

export interface OpportunityView {
  id: string;
  title: string;
  stage: Stage;
  updatedAt: Date;
}

export function listOpportunities(q: Q, playerId: string) {
  return q<OpportunityView[]>`
    select id, title, stage, updated_at as "updatedAt" from opportunities where player_id = ${playerId}
    order by (stage in ('paid', 'closed')), updated_at desc, id limit ${MAX_OPPORTUNITIES}
  `;
}

export async function addOpportunity(ctx: Ctx, input: { title: string; stage: Stage }) {
  const [{ n }] = await ctx.sql<{ n: number }[]>`select count(*)::int as n from opportunities where player_id = ${ctx.playerId}`;
  if (n >= MAX_OPPORTUNITIES) throw conflict("That's a long list. Remove a closed one first.");
  await ctx.sql`
    insert into opportunities (player_id, title, stage, created_at, updated_at)
    values (${ctx.playerId}, ${input.title}, ${input.stage}, ${ctx.now}, ${ctx.now})
  `;
}

/** Moving a stage records nothing else: "Paid" is not money until you add the payment in Money yourself. */
export async function updateOpportunity(ctx: Ctx, id: string, patch: { title?: string; stage?: Stage }) {
  const rows = await ctx.sql`
    update opportunities set title = coalesce(${patch.title ?? null}, title), stage = coalesce(${patch.stage ?? null}, stage), updated_at = ${ctx.now}
    where id = ${id} and player_id = ${ctx.playerId} returning id
  `;
  if (!rows.length) throw notFound("That opportunity is not on your list");
}

export async function deleteOpportunity(ctx: Ctx, id: string) {
  const rows = await ctx.sql`delete from opportunities where id = ${id} and player_id = ${ctx.playerId} returning id`;
  if (!rows.length) throw notFound("That opportunity is not on your list");
}
