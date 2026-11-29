import type { NextRequest } from "next/server";
import { pushGoalSchema } from "@/lib/shared/schemas";
import { db } from "@/lib/server/db";
import { checkMutationRequest, handleError, json, readJson } from "@/lib/server/http";
import { snoozeFromToken } from "@/lib/server/services/coach";

/**
 * The "Later" button on a goal-step notification, called by the service
 * worker. Like /api/push/act there is no session check: the signed token,
 * which can only snooze that one step, is the authorisation.
 */
export async function POST(req: NextRequest) {
  const blocked = checkMutationRequest(req);
  if (blocked) return blocked;
  try {
    const { token } = await readJson(req, pushGoalSchema);
    return json({ ok: true, payload: await snoozeFromToken(db(), token, new Date()) });
  } catch (err) {
    return handleError(err);
  }
}
