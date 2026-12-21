import { authed, idParam, json } from "@/lib/server/http";
import { deleteCard, listCards, listNotes } from "@/lib/server/services/notes";

export const DELETE = authed(async (ctx) => {
  await deleteCard(ctx, idParam(ctx.params));
  return json({ ok: true, notes: await listNotes(ctx.sql, ctx.playerId), cards: await listCards(ctx.sql, ctx.playerId) });
});
