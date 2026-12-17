import { authed, json, readJson } from "@/lib/server/http";
import { briefingsToday, listSuggestions, runHarness } from "@/lib/server/services/harness";
import { briefingSchema } from "@/lib/shared/lifeos/harness-schemas";

/** "Run the agents now". Each manual run is recorded under its own key. */
export const POST = authed(async (ctx) => {
  const { briefing } = await readJson(ctx.req, briefingSchema);
  const r = await runHarness(ctx, { type: "manual", key: `manual:${ctx.now.getTime()}` }, { briefing: briefing ?? null });
  return json({
    ok: true,
    statuses: r.runs.map((x) => ({ agentId: x.agentId, status: x.status, mode: x.mode, error: x.error })),
    suggestions: await listSuggestions(ctx.sql, ctx.playerId, ctx.now),
    briefings: await briefingsToday(ctx.sql, ctx.playerId, ctx.now),
  });
});
