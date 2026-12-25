import { authed, json } from "@/lib/server/http";
import { activityFacts, hourlyTimeline, listRules } from "@/lib/server/services/activity";
import { CATEGORY_LABELS } from "@/lib/shared/lifeos/activity";

export const GET = authed(async (ctx) => {
  const a = await activityFacts(ctx);
  return json({
    ok: true,
    enabled: a.enabled,
    fresh: a.fresh,
    lastSyncAt: a.lastSuccessAt ? new Date(a.lastSuccessAt).toISOString() : null,
    error: a.error,
    sources: a.sources,
    summary: a.summary,
    timeline: hourlyTimeline(a.rows),
    breaks: a.breaks.map((b) => ({ start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString() })),
    rules: await listRules(ctx.sql, ctx.playerId),
    categories: CATEGORY_LABELS,
  });
});
