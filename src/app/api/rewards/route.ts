import { rewardCreateSchema } from "@/lib/shared/schemas";
import { authed, readJson } from "@/lib/server/http";
import { stateResponse } from "@/lib/server/respond";
import { createReward } from "@/lib/server/services/rewards";

export const POST = authed(async (ctx) => stateResponse(ctx, await createReward(ctx, await readJson(ctx.req, rewardCreateSchema))));
