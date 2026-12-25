import "server-only";
import { z } from "zod";
import { nextStep } from "@/lib/shared/lifeos/next-step";
import { timerMinutes } from "@/lib/shared/lifeos/score";
import { AppError } from "../errors";
import { answerNotYet, getToday, imStuck, pauseFocus, resumeFocus, startFocus, stopFocus } from "./lifeos";
import type { Ctx } from "./progress";
import { completeQuest } from "./quests";

/** What the two physical buttons can do, and nothing else. A device cannot do anything not listed here. */
export const deviceActionSchema = z.object({
  action: z.enum(["toggle", "stop", "complete", "not_yet", "stuck"]),
  taskId: z.uuid().optional(),
});
export type DeviceAction = z.infer<typeof deviceActionSchema>;

const FOCUS_MINUTES = 25;

/**
 * toggle   = right tap:  start a session as long as the shown task (none for food or logging), or pause, or resume
 * stop     = left hold:  end the session, keeping the minutes
 * complete = right hold: mark the shown task done (same rules as the app: auto-verified tasks refuse)
 * While the board shows "Done?" its buttons mean complete (right, yes) and not_yet (left): keep the task open.
 * stuck    = menu (both buttons held), "I'm stuck": a smaller step of the task as its own task, and a 5 minute timer.
 *            The bigger task stays open; finishing the step never finishes it.
 * Returns a short plain result for the screen. Harmless refusals are reported, not thrown.
 */
export async function runDeviceAction(ctx: Ctx, input: DeviceAction): Promise<string> {
  const t = await getToday(ctx);
  try {
    switch (input.action) {
      case "toggle":
        if (!t.focus) {
          const task = t.tasks.find((x) => x.id === input.taskId);
          // The length the board shows for this task: the shared next step may be shorter than the full task.
          const step = nextStep(t);
          const minutes = !task ? FOCUS_MINUTES : step?.id === task.id ? step.minutes : timerMinutes(task);
          if (minutes === 0) return "no timer: hold done";
          await startFocus(ctx, input.taskId ?? null, minutes);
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
      case "not_yet":
        if (!input.taskId) throw new AppError(400, "taskId is required", "VALIDATION");
        await answerNotYet(ctx, input.taskId);
        return "kept open";
      case "stuck":
        return (await imStuck(ctx, input.taskId ?? null)) ? "smaller step: 5 min" : "pick an open task";
    }
  } catch (err) {
    if (err instanceof AppError && ["ALREADY_DONE", "AUTO_ONLY", "FOCUS_ACTIVE"].includes(err.code ?? "")) {
      return err.code === "AUTO_ONLY" ? "log it in the app" : err.code === "ALREADY_DONE" ? "already done" : "already running";
    }
    throw err;
  }
}
