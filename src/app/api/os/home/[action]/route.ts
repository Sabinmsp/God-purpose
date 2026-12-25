import { AppError } from "@/lib/server/errors";
import { authed, json, readJson } from "@/lib/server/http";
import { startBreak } from "@/lib/server/services/activity";
import { chooseVault } from "@/lib/server/services/goals";
import { addStep } from "@/lib/server/services/lifeos";
import { setRestDay } from "@/lib/server/services/quests";
import { getHome, letGo, reportStuck, saveOutcome, setTime } from "@/lib/server/services/rafa";
import { breakSchema, letGoSchema, outcomeSchema, restSchema, stepSchema, stuckSchema, timeSchema, vaultChoiceSchema } from "@/lib/shared/lifeos/schemas";

/** Everything you can tell Rafa. Each one saves your answer and returns the new screen. */
export const POST = authed(async (ctx) => {
  let advice;
  switch (ctx.params.action) {
    case "outcome":
      await saveOutcome(ctx, await readJson(ctx.req, outcomeSchema));
      break;
    case "stuck": {
      const { obstacle, dailyQuestId, note } = await readJson(ctx.req, stuckSchema);
      advice = await reportStuck(ctx, obstacle, dailyQuestId, note);
      break;
    }
    case "step":
      await addStep(ctx, await readJson(ctx.req, stepSchema));
      break;
    case "vault": // choosing a goal that already exists is a normal goal edit
      await chooseVault(ctx, (await readJson(ctx.req, vaultChoiceSchema)).vault);
      break;
    case "let_go":
      await letGo(ctx, (await readJson(ctx.req, letGoSchema)).dailyQuestId);
      break;
    case "time":
      await setTime(ctx, (await readJson(ctx.req, timeSchema)).minutes);
      break;
    case "break":
      await startBreak(ctx, (await readJson(ctx.req, breakSchema)).minutes);
      break;
    case "rest":
      await setRestDay(ctx, "all", (await readJson(ctx.req, restSchema)).on, "");
      break;
    default:
      throw new AppError(404, "Unknown action", "NOT_FOUND");
  }
  return json({ ok: true, home: await getHome(ctx), ...(advice ? { advice } : {}) });
});
