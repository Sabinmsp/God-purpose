import { MENTOR_IDS, aiChatSchema, type MentorId } from "@/lib/shared/ai";
import { authed, json, readJson } from "@/lib/server/http";
import { aiStatus, clearChat, listMessages, listProposals, sendChat } from "@/lib/server/services/ai";

/** `?mentor=iris` picks a mentor's conversation; anything else is the all-round companion. */
function mentorOf(req: Request): MentorId | null {
  const m = new URL(req.url).searchParams.get("mentor");
  return (MENTOR_IDS as readonly string[]).includes(m ?? "") ? (m as MentorId) : null;
}

/** Conversation history, pending suggestions and whether the AI is configured. */
export const GET = authed(async (ctx) =>
  json({
    ok: true,
    status: await aiStatus(ctx),
    messages: await listMessages(ctx.sql, ctx.playerId, 60, mentorOf(ctx.req)),
    proposals: await listProposals(ctx.sql, ctx.playerId),
  }),
);

/** Sends one message to Four Wins AI (or one of its mentors) with the player's real game data as context. */
export const POST = authed(async (ctx) => {
  const input = await readJson(ctx.req, aiChatSchema);
  const result = await sendChat(ctx, input);
  return json({ ok: true, ...result, status: await aiStatus(ctx) });
});

/** Deletes conversation history: `?mentor=iris|rafa|hana|otto|guide` for one, none for all (memories are managed separately). */
export const DELETE = authed(async (ctx) => {
  const raw = new URL(ctx.req.url).searchParams.get("mentor");
  await clearChat(ctx, raw === null ? "all" : mentorOf(ctx.req));
  return json({ ok: true });
});
