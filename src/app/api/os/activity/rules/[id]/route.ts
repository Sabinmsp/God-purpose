import { authed, idParam, json } from "@/lib/server/http";
import { deleteRule, listRules } from "@/lib/server/services/activity";

export const DELETE = authed(async (ctx) => {
  await deleteRule(ctx, idParam(ctx.params));
  return json({ ok: true, rules: await listRules(ctx.sql, ctx.playerId) });
});
