import { aiChatSchema } from "@/lib/shared/ai";
import { isPillar } from "@/lib/shared/pillars";
import { authed, json, readJson } from "@/lib/server/http";
import { aiStatus, clearChat, listActions, listMessages, listProposals, sendChat } from "@/lib/server/services/ai";

/** One conversation thread (?pillar=mental … or none for Four Wins AI), its actions, pending suggestions and AI status. */
export const GET = authed(async (ctx) => {
  const p = ctx.req.nextUrl.searchParams.get("pillar");
  const messages = await listMessages(ctx.sql, ctx.playerId, 60, isPillar(p) ? p : null);
  return json({
    ok: true,
    status: await aiStatus(ctx),
    messages,
    actions: await listActions(ctx.sql, ctx.playerId, messages.filter((m) => m.role === "assistant").map((m) => m.id)),
    proposals: await listProposals(ctx.sql, ctx.playerId),
  });
});

/** Sends one message to Four Wins AI or a pillar coach, with the player's real game data as context. */
export const POST = authed(async (ctx) => {
  const input = await readJson(ctx.req, aiChatSchema);
  const result = await sendChat(ctx, input);
  return json({ ok: true, ...result, status: await aiStatus(ctx) });
});

/** Deletes the conversation history (memories are managed separately). */
export const DELETE = authed(async (ctx) => {
  await clearChat(ctx);
  return json({ ok: true });
});
