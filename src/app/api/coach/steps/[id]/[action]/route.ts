import { AppError } from "@/lib/server/errors";
import { authed, idParam } from "@/lib/server/http";
import { stateResponse } from "@/lib/server/respond";
import { completeStep, resizeStep, snoozeStep } from "@/lib/server/services/coach";

/**
 * The goal step buttons on the Today screen: Make it smaller / full size,
 * Remind me later, and I did it (confirming work done offline). The same
 * coach service runs the agent's tools, so the rules are identical.
 */
export const POST = authed(async (ctx) => {
  const id = idParam(ctx.params);
  switch (ctx.params.action) {
    case "smaller":
      await resizeStep(ctx, id, "small");
      return stateResponse(ctx);
    case "full":
      await resizeStep(ctx, id, "full");
      return stateResponse(ctx);
    case "later":
      await snoozeStep(ctx.sql, ctx.playerId, id, ctx.now);
      return stateResponse(ctx);
    case "done":
      return stateResponse(ctx, (await completeStep(ctx, id)).events);
    default:
      throw new AppError(404, "Unknown step action", "NOT_FOUND");
  }
});
