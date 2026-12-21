import { cardsCreateSchema } from "@/lib/shared/schemas";
import { authed, json, readJson } from "@/lib/server/http";
import { createCards, listCards, listNotes } from "@/lib/server/services/notes";

export const POST = authed(async (ctx) => {
  await createCards(ctx, await readJson(ctx.req, cardsCreateSchema));
  return json({ ok: true, notes: await listNotes(ctx.sql, ctx.playerId), cards: await listCards(ctx.sql, ctx.playerId) });
});
