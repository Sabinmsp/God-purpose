import { authed, idParam, json } from "@/lib/server/http";
import { listTokens, revokeToken } from "@/lib/server/services/devices";

export const DELETE = authed(async (ctx) => {
  await revokeToken(ctx, idParam(ctx.params));
  return json({ ok: true, tokens: await listTokens(ctx.sql, ctx.playerId) });
});
