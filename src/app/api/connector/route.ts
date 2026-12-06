import { authed, json } from "@/lib/server/http";
import { connectorStatus, revokeConnector, rotateConnector } from "@/lib/server/services/connector";

/** Whether the player has a Claude connector link, and when it was last used. */
export const GET = authed(async (ctx) => json({ ok: true, connector: await connectorStatus(ctx.sql, ctx.playerId) }));

/** Makes a new connector link (replacing any old one). The full URL is shown only in this response. */
export const POST = authed(async (ctx) => {
  const token = await rotateConnector(ctx);
  const host = ctx.req.headers.get("x-forwarded-host") ?? ctx.req.headers.get("host") ?? new URL(ctx.req.url).host;
  const proto = ctx.req.headers.get("x-forwarded-proto") ?? new URL(ctx.req.url).protocol.replace(":", "");
  return json({ ok: true, url: `${proto}://${host}/api/mcp/${token}`, connector: await connectorStatus(ctx.sql, ctx.playerId) });
});

/** Turns the connector off: the old link stops working at once. */
export const DELETE = authed(async (ctx) => {
  await revokeConnector(ctx);
  return json({ ok: true, connector: await connectorStatus(ctx.sql, ctx.playerId) });
});
