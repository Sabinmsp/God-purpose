import { authed, json, readJson } from "@/lib/server/http";
import { getToday, savePlan } from "@/lib/server/services/lifeos";
import { planSchema } from "@/lib/shared/lifeos/schemas";

export const PUT = authed(async (ctx) => {
  await savePlan(ctx, await readJson(ctx.req, planSchema));
  return json({ ok: true, today: await getToday(ctx) });
});
