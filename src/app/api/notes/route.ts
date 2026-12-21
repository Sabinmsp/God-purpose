import { noteSchema } from "@/lib/shared/schemas";
import { authed, json, readJson } from "@/lib/server/http";
import { createNote, listCards, listNotes } from "@/lib/server/services/notes";

const all = async (ctx: Parameters<Parameters<typeof authed>[0]>[0]) =>
  json({ ok: true, notes: await listNotes(ctx.sql, ctx.playerId), cards: await listCards(ctx.sql, ctx.playerId) });

export const GET = authed(all);

export const POST = authed(async (ctx) => {
  await createNote(ctx, await readJson(ctx.req, noteSchema));
  return all(ctx);
});
