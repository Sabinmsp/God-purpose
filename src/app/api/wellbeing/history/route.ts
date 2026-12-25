import { addDays, localDate } from "@/lib/shared/time";
import { phoneDaysSchema } from "@/lib/shared/wellbeing";
import { authed, json, readJson } from "@/lib/server/http";
import { stateResponse } from "@/lib/server/respond";
import { checkinsBetween, savePhoneDays } from "@/lib/server/services/wellbeing";

/** The last 30 days of check-ins, to show what is already filled in. */
export const GET = authed(async (ctx) => {
  const today = localDate(ctx.now);
  return json({ ok: true, days: await checkinsBetween(ctx.sql, ctx.playerId, addDays(today, -29), today) });
});

/** Fills in steps, screen time and sleep for past days. */
export const POST = authed(async (ctx) => {
  const { days } = await readJson(ctx.req, phoneDaysSchema);
  await savePhoneDays(ctx, days);
  return stateResponse(ctx);
});
