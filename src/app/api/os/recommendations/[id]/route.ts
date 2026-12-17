import { authed, idParam, json, readJson } from "@/lib/server/http";
import { listSuggestions, resolveRecommendation } from "@/lib/server/services/harness";
import { getToday } from "@/lib/server/services/lifeos";
import { recommendationActionSchema } from "@/lib/shared/lifeos/harness-schemas";

/** Accept or dismiss a suggestion. This is the only way an agent's idea can change anything. */
export const POST = authed(async (ctx) => {
  const { action, confirmed } = await readJson(ctx.req, recommendationActionSchema);
  const result = await resolveRecommendation(ctx, idParam(ctx.params), action, confirmed ?? false);
  return json({ ok: true, ...result, today: await getToday(ctx), suggestions: await listSuggestions(ctx.sql, ctx.playerId, ctx.now) });
});
