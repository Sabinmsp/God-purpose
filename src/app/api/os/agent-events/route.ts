import type { NextRequest } from "next/server";
import { errorResponse, handleError, json, readJson } from "@/lib/server/http";
import { agentStore, hookSecret, secretMatches } from "@/lib/server/services/claude-sessions";
import { AgentEventSchema } from "@/lib/shared/lifeos/agentState";

/**
 * Receives one Claude Code hook event (already reduced to a project name, a tool category and a few flags by
 * scripts/claude-hooks/lg_hook.py). Authenticated by the shared secret, not by a login: hooks are not a browser.
 * The schema is strict: a payload with a prompt, a command or a path in it is refused, not stored.
 */
export async function POST(req: NextRequest) {
  try {
    const secret = hookSecret();
    if (!secret) return errorResponse(503, "Claude hooks are not set up on this computer", "HOOKS_OFF");
    const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!secretMatches(bearer, secret)) return errorResponse(401, "Invalid hook secret", "UNAUTHENTICATED");
    const ev = await readJson(req, AgentEventSchema);
    const s = agentStore().ingest({ ...ev, simulated: undefined }, Date.now()); // only the dashboard may create simulated events
    return json({ ok: true, status: s.status });
  } catch (err) {
    return handleError(err);
  }
}
