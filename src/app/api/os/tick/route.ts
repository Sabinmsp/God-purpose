import { authed, json } from "@/lib/server/http";
import { tickActivity } from "@/lib/server/services/activity";
import { briefingsToday, listSuggestions, processEvents } from "@/lib/server/services/harness";
import { getToday } from "@/lib/server/services/lifeos";

/**
 * The dashboard calls this about once a minute: read new activity, decide on a nudge,
 * wake the agents if something new happened, and return today.
 * The agents are a helper. If they fail, the dashboard still works.
 */
export const POST = authed(async (ctx) => {
  const { sync } = await tickActivity(ctx);
  let agents: { events: string[]; ran: boolean; error?: string } = { events: [], ran: false };
  try {
    agents = await processEvents(ctx);
  } catch (err) {
    agents = { events: [], ran: false, error: err instanceof Error ? err.message : "The agents could not run" };
  }
  return json({
    ok: true,
    sync,
    agents,
    today: await getToday(ctx),
    suggestions: await listSuggestions(ctx.sql, ctx.playerId, ctx.now),
    briefings: await briefingsToday(ctx.sql, ctx.playerId, ctx.now),
  });
});
