import { authed, idParam, json, readJson } from "@/lib/server/http";
import { deleteContext, listContext, updateContext } from "@/lib/server/services/lifeos";
import { contextPatchSchema } from "@/lib/shared/lifeos/schemas";

export const PATCH = authed(async (ctx) => {
  await updateContext(ctx, idParam(ctx.params), await readJson(ctx.req, contextPatchSchema));
  return json({ ok: true, items: await listContext(ctx.sql, ctx.playerId) });
});

export const DELETE = authed(async (ctx) => {
  await deleteContext(ctx, idParam(ctx.params));
  return json({ ok: true, items: await listContext(ctx.sql, ctx.playerId) });
});
