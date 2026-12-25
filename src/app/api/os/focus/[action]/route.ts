import { AppError } from "@/lib/server/errors";
import { authed, json, readJson } from "@/lib/server/http";
import { answerNotYet, getToday, pauseFocus, resumeFocus, startFocus, stopFocus } from "@/lib/server/services/lifeos";
import { focusStartSchema, notYetSchema } from "@/lib/shared/lifeos/schemas";

export const POST = authed(async (ctx) => {
  switch (ctx.params.action) {
    case "start": {
      const { dailyQuestId, minutes } = await readJson(ctx.req, focusStartSchema);
      await startFocus(ctx, dailyQuestId ?? null, minutes);
      break;
    }
    case "pause":
      await pauseFocus(ctx);
      break;
    case "resume":
      await resumeFocus(ctx);
      break;
    case "stop":
      await stopFocus(ctx);
      break;
    case "not_yet": // the other answer, "yes", is the normal way to complete a task
      await answerNotYet(ctx, (await readJson(ctx.req, notYetSchema)).dailyQuestId);
      break;
    default:
      throw new AppError(404, "Unknown focus action", "NOT_FOUND");
  }
  return json({ ok: true, today: await getToday(ctx) });
});
