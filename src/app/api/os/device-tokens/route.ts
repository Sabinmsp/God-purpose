import { z } from "zod";
import { authed, json, readJson } from "@/lib/server/http";
import { createToken, listTokens } from "@/lib/server/services/devices";

export const GET = authed(async (ctx) => json({ ok: true, tokens: await listTokens(ctx.sql, ctx.playerId) }));

/** The token is returned once, here. Only its hash is stored. */
export const POST = authed(async (ctx) => {
  const { label, canControl } = await readJson(ctx.req, z.object({ label: z.string().trim().min(1).max(40), canControl: z.boolean().optional() }));
  const token = await createToken(ctx, label, canControl ?? false);
  return json({ ok: true, token, tokens: await listTokens(ctx.sql, ctx.playerId) });
});
