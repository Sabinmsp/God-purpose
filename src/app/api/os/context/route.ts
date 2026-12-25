import { authed, json, readJson } from "@/lib/server/http";
import { addContext, listContext } from "@/lib/server/services/lifeos";
import { contextCreateSchema } from "@/lib/shared/lifeos/schemas";

export const GET = authed(async (ctx) => json({ ok: true, items: await listContext(ctx.sql, ctx.playerId) }));

export const POST = authed(async (ctx) => {
  const { kind, body } = await readJson(ctx.req, contextCreateSchema);
  await addContext(ctx, kind, body);
  return json({ ok: true, items: await listContext(ctx.sql, ctx.playerId) });
});
