import { noteSchema } from "@/lib/shared/schemas";
import { authed, idParam, json, readJson } from "@/lib/server/http";
import { deleteNote, listCards, listNotes, updateNote } from "@/lib/server/services/notes";

const all = async (ctx: Parameters<Parameters<typeof authed>[0]>[0]) =>
  json({ ok: true, notes: await listNotes(ctx.sql, ctx.playerId), cards: await listCards(ctx.sql, ctx.playerId) });

export const PUT = authed(async (ctx) => {
  await updateNote(ctx, idParam(ctx.params), await readJson(ctx.req, noteSchema));
  return all(ctx);
});

export const DELETE = authed(async (ctx) => {
  await deleteNote(ctx, idParam(ctx.params));
  return all(ctx);
});
