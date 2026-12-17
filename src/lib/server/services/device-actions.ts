import "server-only";
import { z } from "zod";
import { AppError } from "../errors";
import { getToday, pauseFocus, resumeFocus, startFocus, stopFocus } from "./lifeos";
import type { Ctx } from "./progress";
import { completeQuest } from "./quests";

/** The three physical buttons, and nothing else. A device cannot do anything not listed here. */
export const deviceActionSchema = z.object({
  action: z.enum(["toggle", "stop", "complete"]),
  taskId: z.uuid().optional(),
});
export type DeviceAction = z.infer<typeof deviceActionSchema>;

const FOCUS_MINUTES = 25;

/**
 * toggle   = right tap:  start a 25 min session on the shown task, or pause, or resume
 * stop     = left hold:  end the session, keeping the minutes
 * complete = right hold: mark the shown task done (same rules as the app: auto-verified tasks refuse)
 * Returns a short plain result for the screen. Harmless refusals are reported, not thrown.
 */
export async function runDeviceAction(ctx: Ctx, input: DeviceAction): Promise<string> {
  const t = await getToday(ctx);
  try {
    switch (input.action) {
      case "toggle":
        if (!t.focus) {
          await startFocus(ctx, input.taskId ?? null, FOCUS_MINUTES);
          return "started";
        }
        if (t.focus.status === "running") {
          await pauseFocus(ctx);
          return "paused";
        }
        await resumeFocus(ctx);
        return "resumed";
      case "stop":
        if (!t.focus) return "nothing to stop";
        await stopFocus(ctx);
        return "stopped";
      case "complete":
        if (!input.taskId) throw new AppError(400, "taskId is required", "VALIDATION");
        await completeQuest(ctx, input.taskId);
        return "done";
    }
  } catch (err) {
    if (err instanceof AppError && ["ALREADY_DONE", "AUTO_ONLY", "FOCUS_ACTIVE"].includes(err.code ?? "")) {
      return err.code === "AUTO_ONLY" ? "log it in the app" : err.code === "ALREADY_DONE" ? "already done" : "already running";
    }
    throw err;
  }
}
