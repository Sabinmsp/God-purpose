import { cardAnswerSchema } from "@/lib/shared/schemas";
import { authed, idParam, json, readJson } from "@/lib/server/http";
import { answerCard, listCards, listNotes } from "@/lib/server/services/notes";

export const POST = authed(async (ctx) => {
  await answerCard(ctx, idParam(ctx.params), (await readJson(ctx.req, cardAnswerSchema)).correct);
  return json({ ok: true, notes: await listNotes(ctx.sql, ctx.playerId), cards: await listCards(ctx.sql, ctx.playerId) });
});
