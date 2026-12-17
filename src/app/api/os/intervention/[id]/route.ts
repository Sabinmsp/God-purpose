import { authed, idParam, json, readJson } from "@/lib/server/http";
import { respondToIntervention } from "@/lib/server/services/activity";
import { getToday } from "@/lib/server/services/lifeos";
import { interventionResponseSchema } from "@/lib/shared/lifeos/schemas";

export const POST = authed(async (ctx) => {
  const { action } = await readJson(ctx.req, interventionResponseSchema);
  await respondToIntervention(ctx, idParam(ctx.params), action);
  return json({ ok: true, today: await getToday(ctx) });
});
