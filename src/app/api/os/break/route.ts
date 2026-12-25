import { authed, json, readJson } from "@/lib/server/http";
import { startBreak } from "@/lib/server/services/activity";
import { getToday } from "@/lib/server/services/lifeos";
import { breakSchema } from "@/lib/shared/lifeos/schemas";

export const POST = authed(async (ctx) => {
  await startBreak(ctx, (await readJson(ctx.req, breakSchema)).minutes);
  return json({ ok: true, today: await getToday(ctx) });
});
