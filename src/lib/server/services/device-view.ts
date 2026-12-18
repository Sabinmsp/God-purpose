import "server-only";
import { after } from "next/server";
import { deviceState, safeBrief } from "@/lib/shared/lifeos/device";
import { localClock } from "@/lib/shared/time";
import { briefingsToday, mentorVoices, wakeAgents } from "./harness";
import { worldFacts } from "./world";
import { getToday } from "./lifeos";
import { currentWeather, refreshWeatherIfDue, weatherConfig } from "./weather";
import { radarConfig, refreshRadarIfDue } from "./radar";
import type { Ctx } from "./progress";

/**
 * The morning look back at yesterday, as short lines for the board. Only between 06:00 and 12:00, only while today's
 * briefing exists and you have not dismissed it, and only the pre-shortened lines (never the full text).
 */
async function morningBrief(ctx: Ctx): Promise<string[]> {
  const hour = localClock(ctx.now).hour;
  if (hour < 6 || hour >= 12) return [];
  const b = (await briefingsToday(ctx.sql, ctx.playerId, ctx.now)).find((x) => x.action === "Morning briefing");
  return safeBrief((b?.payload as { yesterday?: { brief?: unknown } } | null)?.yesterday?.brief);
}

/** The device answer: today, plus what each of the four agents is saying through the pet. */
export async function stateFor(ctx: Ctx) {
  return deviceState(
    await getToday(ctx),
    ctx.now,
    await mentorVoices(ctx.sql, ctx.playerId, ctx.now),
    await worldFacts(ctx.sql, ctx.playerId, ctx.now),
    await currentWeather(ctx.now.getTime()),
    await morningBrief(ctx),
  );
}

/** After the answer is sent, let the agents catch up (at most once a minute). Outside a request (tests) this is skipped. */
export function wakeLater(ctx: Ctx) {
  try {
    after(async () => {
      await refreshWeatherIfDue(ctx.now.getTime()); // outside the answer, so a slow network never slows the board
      await refreshRadarIfDue(ctx.now.getTime(), radarConfig(weatherConfig())); // the Bureau radar, at most every 5 minutes
      await wakeAgents(ctx);
    });
  } catch {
    // not inside a request
  }
}
