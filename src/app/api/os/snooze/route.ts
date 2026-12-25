import { authed, json, readJson } from "@/lib/server/http";
import { snooze } from "@/lib/server/services/activity";
import { snoozeSchema } from "@/lib/shared/lifeos/schemas";

export const POST = authed(async (ctx) => {
  await snooze(ctx, (await readJson(ctx.req, snoozeSchema)).minutes);
  return json({ ok: true });
});
