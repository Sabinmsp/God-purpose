import { authed, json, readJson } from "@/lib/server/http";
import { runDailyReview } from "@/lib/server/services/harness";
import { getReview, listReviewDates } from "@/lib/server/services/reviews";
import { today } from "@/lib/server/services/progress";
import { reviewSchema } from "@/lib/shared/lifeos/harness-schemas";

export const GET = authed(async (ctx) => {
  const date = ctx.req.nextUrl.searchParams.get("date") ?? today(ctx);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ ok: false, error: "Bad date" }, 400);
  return json({ ok: true, review: await getReview(ctx.sql, ctx.playerId, date), dates: await listReviewDates(ctx.sql, ctx.playerId) });
});

/** Write (or refresh) today's review. "finalise" marks the day as closed. */
export const POST = authed(async (ctx) => {
  const { finalise } = await readJson(ctx.req, reviewSchema);
  const review = await runDailyReview(ctx, finalise ?? false);
  return json({ ok: true, review, dates: await listReviewDates(ctx.sql, ctx.playerId) });
});
