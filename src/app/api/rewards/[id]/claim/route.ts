import { rewardClaimSchema } from "@/lib/shared/schemas";
import { authed, idParam, readJson } from "@/lib/server/http";
import { stateResponse } from "@/lib/server/respond";
import { claimStep } from "@/lib/server/services/rewards";

export const POST = authed(async (ctx) => {
  const { days } = await readJson(ctx.req, rewardClaimSchema);
  return stateResponse(ctx, await claimStep(ctx, idParam(ctx.params), days));
});
