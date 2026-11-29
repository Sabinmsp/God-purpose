import type { NextRequest } from "next/server";
import { cronAllowed } from "@/lib/server/cron";
import { db } from "@/lib/server/db";
import { errorResponse, handleError, json } from "@/lib/server/http";
import { runGoalReminders } from "@/lib/server/services/coach";

/**
 * Sends the goal-step reminders that are due. Meant to be called every few
 * minutes by a scheduler (for example cron-job.org, see the README). It takes
 * no input and each reminder is claimed before sending, so extra or
 * overlapping calls never double-send; the most a stranger without
 * CRON_SECRET could do is make a due reminder go out a few minutes early.
 */
export async function GET(req: NextRequest) {
  if (!cronAllowed(req)) return errorResponse(401, "Unauthorized", "UNAUTHENTICATED");
  try {
    return json({ ok: true, ...(await runGoalReminders(db(), new Date(), req.nextUrl.origin)) });
  } catch (err) {
    return handleError(err);
  }
}
