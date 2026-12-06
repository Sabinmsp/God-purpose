import type { NextRequest } from "next/server";
import { db } from "@/lib/server/db";
import { handleError } from "@/lib/server/http";
import { handleMcpMessage } from "@/lib/server/mcp";
import { playerForToken } from "@/lib/server/services/connector";

/**
 * The player's personal Claude connector (MCP over Streamable HTTP). It does
 * not use the session cookie: the secret in the URL is the credential, made
 * and revoked in Settings → Connect Claude. Responses are plain JSON; there is
 * no server-to-client stream, so GET is not supported.
 */
type Route = { params: Promise<{ token: string }> };

const HEADERS = { "Cache-Control": "no-store", "Content-Type": "application/json" };
const rpcError = (status: number, code: number, message: string) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code, message } }), { status, headers: HEADERS });

export async function POST(req: NextRequest, route: Route) {
  try {
    const sql = db();
    const now = new Date();
    const { token } = await route.params;
    const playerId = await playerForToken(sql, token, now);
    if (!playerId) return rpcError(404, -32001, "This Four Wins connector link is not valid. Make a new one in Settings → Connect Claude.");

    const body = await req.text();
    if (body.length > 64_000) return rpcError(413, -32600, "Request too large");
    let raw: unknown;
    try {
      raw = JSON.parse(body);
    } catch {
      return rpcError(400, -32700, "Parse error");
    }

    const ctx = { sql, playerId, now };
    if (Array.isArray(raw)) {
      if (raw.length === 0 || raw.length > 20) return rpcError(400, -32600, "Invalid batch");
      const replies = [];
      for (const msg of raw) {
        const r = await handleMcpMessage(ctx, msg);
        if (r) replies.push(r);
      }
      return replies.length ? new Response(JSON.stringify(replies), { headers: HEADERS }) : new Response(null, { status: 202 });
    }
    const reply = await handleMcpMessage(ctx, raw);
    return reply ? new Response(JSON.stringify(reply), { headers: HEADERS }) : new Response(null, { status: 202 });
  } catch (err) {
    return handleError(err);
  }
}

const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export const GET = notAllowed;
export const DELETE = notAllowed;
