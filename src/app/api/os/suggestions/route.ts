import { authed, json } from "@/lib/server/http";
import { briefingsToday, listSuggestions } from "@/lib/server/services/harness";

export const GET = authed(async (ctx) =>
  json({ ok: true, suggestions: await listSuggestions(ctx.sql, ctx.playerId, ctx.now), briefings: await briefingsToday(ctx.sql, ctx.playerId, ctx.now) }),
);
