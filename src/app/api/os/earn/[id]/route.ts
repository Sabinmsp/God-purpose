import { authed, idParam, json, readJson } from "@/lib/server/http";
import { deleteOpportunity, listOpportunities, updateOpportunity } from "@/lib/server/services/follow";
import { getToday } from "@/lib/server/services/lifeos";
import { opportunityPatchSchema } from "@/lib/shared/lifeos/schemas";

export const PATCH = authed(async (ctx) => {
  await updateOpportunity(ctx, idParam(ctx.params), await readJson(ctx.req, opportunityPatchSchema));
  return json({ ok: true, items: await listOpportunities(ctx.sql, ctx.playerId), today: await getToday(ctx) });
});

export const DELETE = authed(async (ctx) => {
  await deleteOpportunity(ctx, idParam(ctx.params));
  return json({ ok: true, items: await listOpportunities(ctx.sql, ctx.playerId), today: await getToday(ctx) });
});
