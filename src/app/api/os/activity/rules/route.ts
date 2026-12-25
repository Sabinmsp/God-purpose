import { authed, json, readJson } from "@/lib/server/http";
import { addRule, listRules } from "@/lib/server/services/activity";
import { activityRuleSchema } from "@/lib/shared/lifeos/schemas";

export const POST = authed(async (ctx) => {
  await addRule(ctx, await readJson(ctx.req, activityRuleSchema));
  return json({ ok: true, rules: await listRules(ctx.sql, ctx.playerId) });
});
