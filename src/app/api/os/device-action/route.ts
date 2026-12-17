import type { NextRequest } from "next/server";
import { db } from "@/lib/server/db";
import { handleError, json, readJson } from "@/lib/server/http";
import { deviceActionSchema, runDeviceAction } from "@/lib/server/services/device-actions";
import { playerFromBearer } from "@/lib/server/services/devices";
import { stateFor, wakeLater } from "@/lib/server/services/device-view";

/**
 * The board's buttons (see docs/life-os/DEVICE_CONTRACT.md). Only a device token that was created
 * with "let the buttons control the app" may call this, and only for the three actions in the schema.
 * A login cookie is NOT accepted here, so a web page can never trigger it (no cross-site risk).
 */
export async function POST(req: NextRequest) {
  try {
    const sql = db();
    const now = new Date();
    const who = await playerFromBearer(sql, req, now);
    if (!who) return json({ ok: false, error: "Invalid device token", code: "UNAUTHENTICATED" }, 401);
    if (!who.canControl) return json({ ok: false, error: "This token is read-only", code: "FORBIDDEN" }, 403);
    const input = await readJson(req, deviceActionSchema);
    const ctx = { sql, playerId: who.playerId, now };
    const result = await runDeviceAction(ctx, input);
    const res = json({ ...(await stateFor(ctx)), result });
    res.headers.set("cache-control", "no-store");
    wakeLater(ctx);
    return res;
  } catch (err) {
    return handleError(err);
  }
}
