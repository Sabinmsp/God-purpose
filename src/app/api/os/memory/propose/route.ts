import { SKILLS } from "@/lib/harness/skills";
import { ModelCaller } from "@/lib/harness/provider";
import { authed, json } from "@/lib/server/http";
import { listMemories, proposePatterns } from "@/lib/server/services/memory";
import { recentDigests } from "@/lib/server/services/reviews";

/** Look at the last two weeks and suggest patterns. They stay candidates until you approve them. */
export const POST = authed(async (ctx) => {
  const days = await recentDigests(ctx.sql, ctx.playerId, 14);
  const week = await SKILLS["generate-weekly-review"](days, { llm: new ModelCaller(null), specs: new Map() });
  const added = await proposePatterns(ctx, week.patterns);
  return json({ ok: true, added, headline: week.headline, memories: await listMemories(ctx.sql, ctx.playerId) });
});
