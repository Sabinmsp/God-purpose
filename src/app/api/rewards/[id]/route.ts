import { rewardUpdateSchema } from "@/lib/shared/schemas";
import { authed, idParam, readJson } from "@/lib/server/http";
import { stateResponse } from "@/lib/server/respond";
import { removeReward, updateReward } from "@/lib/server/services/rewards";

export const PATCH = authed(async (ctx) => stateResponse(ctx, await updateReward(ctx, idParam(ctx.params), await readJson(ctx.req, rewardUpdateSchema))));

export const DELETE = authed(async (ctx) => stateResponse(ctx, await removeReward(ctx, idParam(ctx.params))));
