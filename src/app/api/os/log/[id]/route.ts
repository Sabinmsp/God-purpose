import { authed, idParam, json, readJson } from "@/lib/server/http";
import { deleteLog, listLog, updateLog } from "@/lib/server/services/rafa";
import { outcomePatchSchema } from "@/lib/shared/lifeos/schemas";

export const PATCH = authed(async (ctx) => {
  await updateLog(ctx, idParam(ctx.params), await readJson(ctx.req, outcomePatchSchema));
  return json({ ok: true, log: await listLog(ctx.sql, ctx.playerId) });
});

export const DELETE = authed(async (ctx) => {
  await deleteLog(ctx, idParam(ctx.params));
  return json({ ok: true, log: await listLog(ctx.sql, ctx.playerId) });
});
