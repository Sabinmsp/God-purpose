import "server-only";
import { buildReview, type ReviewContent } from "@/lib/shared/lifeos/review";
import { localClock } from "@/lib/shared/time";
import type { DayDigest } from "@/lib/harness/tools";
import type { Q } from "../db";
import { activityFacts } from "./activity";
import { getToday } from "./lifeos";
import { today, type Ctx } from "./progress";

export interface StoredReview extends ReviewContent {
  date: string;
  reflection: string;
  reflectionSource: "rules" | "model";
  finalised: boolean;
}

/** Hours (local) at which today's tasks were completed. */
async function doneHoursOf(q: Q, playerId: string, date: string): Promise<number[]> {
  const rows = await q<{ completed_at: Date }[]>`
    select completed_at from daily_quests where player_id = ${playerId} and local_date = ${date} and status = 'done' and completed_at is not null
  `;
  return rows.map((r) => localClock(r.completed_at).hour);
}

/** Build and store today's review. Re-running updates it. */
export async function writeReview(ctx: Ctx, opts: { reflection?: { text: string; source: "rules" | "model" } | null; finalise?: boolean } = {}): Promise<StoredReview> {
  const date = today(ctx);
  const t = await getToday(ctx);
  const facts = await activityFacts(ctx);
  const content = buildReview({
    today: t,
    categoryMinutes: facts.enabled && facts.fresh ? facts.summary.minutesByCategory : null,
    doneHours: await doneHoursOf(ctx.sql, ctx.playerId, date),
  });
  const tracked = content.timeAllocation.tracked;
  const reflection = opts.reflection ?? { text: fallbackReflection(content), source: "rules" as const };
  await ctx.sql`
    insert into daily_reviews (player_id, local_date, score, provisional, score_parts, accomplishments, remaining, time_allocation, observations, suggestions,
                               reflection, reflection_source, tasks_done, tasks_planned, focus_minutes, distraction_minutes, done_hours, finalised, created_at, updated_at)
    values (${ctx.playerId}, ${date}, ${content.score}, ${content.provisional}, ${ctx.sql.json(content.scoreParts)}, ${ctx.sql.json(content.accomplishments)},
            ${ctx.sql.json(content.remaining)}, ${ctx.sql.json(content.timeAllocation)}, ${ctx.sql.json(content.observations as unknown as Record<string, string>[])}, ${ctx.sql.json(content.suggestions)},
            ${reflection.text}, ${reflection.source}, ${content.tasksDone}, ${content.tasksPlanned}, ${content.timeAllocation.focusMinutes},
            ${tracked ? tracked.distractionMinutes : null}, ${ctx.sql.json(content.doneHours)}, ${opts.finalise ?? false}, ${ctx.now}, ${ctx.now})
    on conflict (player_id, local_date) do update set
      score = excluded.score, provisional = excluded.provisional, score_parts = excluded.score_parts, accomplishments = excluded.accomplishments,
      remaining = excluded.remaining, time_allocation = excluded.time_allocation, observations = excluded.observations, suggestions = excluded.suggestions,
      reflection = excluded.reflection, reflection_source = excluded.reflection_source, tasks_done = excluded.tasks_done, tasks_planned = excluded.tasks_planned,
      focus_minutes = excluded.focus_minutes, distraction_minutes = excluded.distraction_minutes, done_hours = excluded.done_hours,
      finalised = daily_reviews.finalised or excluded.finalised, updated_at = excluded.updated_at
  `;
  if (opts.finalise) {
    // One short factual line goes into episodic memory, so later days can look back.
    const line = `${date}: score ${content.score ?? "unknown"}${content.provisional ? " (provisional)" : ""}, ${content.tasksDone}/${content.tasksPlanned} commitments, ${content.timeAllocation.focusMinutes} focus min.`;
    await ctx.sql`
      insert into memories (player_id, layer, body, source, status, evidence, created_at, updated_at)
      values (${ctx.playerId}, 'episodic', ${line}, 'review', 'active', ${ctx.sql.json([date])}, ${ctx.now}, ${ctx.now})
      on conflict (player_id, layer, body) do nothing
    `;
  }
  return { ...content, date, reflection: reflection.text, reflectionSource: reflection.source, finalised: opts.finalise ?? false };
}

function fallbackReflection(c: ReviewContent) {
  return `You completed ${c.tasksDone} of ${c.tasksPlanned} commitments and focused for ${c.timeAllocation.focusMinutes} min.${c.score !== null ? ` Score${c.provisional ? " (provisional)" : ""}: ${c.score}/100.` : ""}`;
}

interface ReviewRow {
  local_date: string;
  score: number | null;
  provisional: boolean;
  score_parts: StoredReview["scoreParts"];
  accomplishments: string[];
  remaining: string[];
  time_allocation: StoredReview["timeAllocation"];
  observations: StoredReview["observations"];
  suggestions: string[];
  reflection: string;
  reflection_source: "rules" | "model";
  tasks_done: number;
  tasks_planned: number;
  done_hours: number[];
  finalised: boolean;
}

const toStored = (r: ReviewRow): StoredReview => ({
  date: r.local_date,
  score: r.score,
  provisional: r.provisional,
  scoreParts: r.score_parts,
  accomplishments: r.accomplishments,
  remaining: r.remaining,
  timeAllocation: r.time_allocation,
  observations: r.observations,
  suggestions: r.suggestions,
  reflection: r.reflection,
  reflectionSource: r.reflection_source,
  tasksDone: r.tasks_done,
  tasksPlanned: r.tasks_planned,
  doneHours: r.done_hours,
  finalised: r.finalised,
});

export async function getReview(q: Q, playerId: string, date: string): Promise<StoredReview | null> {
  const [r] = await q<ReviewRow[]>`
    select local_date::text, score, provisional, score_parts, accomplishments, remaining, time_allocation, observations, suggestions, reflection, reflection_source,
           tasks_done, tasks_planned, done_hours, finalised
    from daily_reviews where player_id = ${playerId} and local_date = ${date}
  `;
  return r ? toStored(r) : null;
}

export async function listReviewDates(q: Q, playerId: string, limit = 30): Promise<{ date: string; score: number | null; provisional: boolean }[]> {
  return q`select local_date::text as date, score, provisional from daily_reviews where player_id = ${playerId} order by local_date desc limit ${limit}`.then(
    (rows) => rows as unknown as { date: string; score: number | null; provisional: boolean }[],
  );
}

/** Short summaries of recent days, for the weekly review and for patterns. */
export async function recentDigests(q: Q, playerId: string, days: number): Promise<DayDigest[]> {
  const rows = await q<{ local_date: string; score: number | null; tasks_done: number; tasks_planned: number; focus_minutes: number; distraction_minutes: number | null; done_hours: number[] }[]>`
    select local_date::text, score, tasks_done, tasks_planned, focus_minutes, distraction_minutes, done_hours
    from daily_reviews where player_id = ${playerId} order by local_date desc limit ${Math.min(Math.max(days, 1), 31)}
  `;
  return rows
    .reverse()
    .map((r) => ({ date: r.local_date, score: r.score, tasksDone: r.tasks_done, tasksPlanned: r.tasks_planned, focusMinutes: r.focus_minutes, distractionMinutes: r.distraction_minutes, doneHours: r.done_hours }));
}

export async function deleteReviews(ctx: Ctx) {
  await ctx.sql`delete from daily_reviews where player_id = ${ctx.playerId}`;
}
