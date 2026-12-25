import { authed, json, readJson } from "@/lib/server/http";
import { addOpportunity, listOpportunities } from "@/lib/server/services/follow";
import { getToday } from "@/lib/server/services/lifeos";
import { opportunityCreateSchema } from "@/lib/shared/lifeos/schemas";

/** Your short list of people you could earn from. Only this page sees the names: never the board, never the agents. */
export const GET = authed(async (ctx) => json({ ok: true, items: await listOpportunities(ctx.sql, ctx.playerId) }));

export const POST = authed(async (ctx) => {
  await addOpportunity(ctx, await readJson(ctx.req, opportunityCreateSchema));
  return json({ ok: true, items: await listOpportunities(ctx.sql, ctx.playerId), today: await getToday(ctx) });
});
