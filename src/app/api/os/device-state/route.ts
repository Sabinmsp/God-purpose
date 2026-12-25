import type { NextRequest } from "next/server";
import { authed, handleError, json } from "@/lib/server/http";
import { db } from "@/lib/server/db";
import { playerFromBearer } from "@/lib/server/services/devices";
import { stateFor, wakeLater } from "@/lib/server/services/device-view";

/**
 * The small, versioned answer a physical device needs (see docs/life-os/DEVICE_CONTRACT.md).
 * It carries no personal context. Two ways in:
 *  - your login session (the Device Studio page uses this), or
 *  - a revocable device token, which can read this one endpoint and nothing else.
 */
const withSession = authed(async (ctx) => json(await stateFor(ctx)));

export async function GET(req: NextRequest, route?: { params: Promise<Record<string, string>> }) {
  if (!req.headers.get("authorization")) return withSession(req, route);
  try {
    const sql = db();
    const now = new Date();
    const who = await playerFromBearer(sql, req, now);
    if (!who) return json({ ok: false, error: "Invalid device token", code: "UNAUTHENTICATED" }, 401);
    const ctx = { sql, playerId: who.playerId, now };
    const res = json(await stateFor(ctx));
    res.headers.set("cache-control", "no-store");
    wakeLater(ctx);
    return res;
  } catch (err) {
    return handleError(err);
  }
}
