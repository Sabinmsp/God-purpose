import "server-only";
import { after } from "next/server";
import { deviceState, safeBrief } from "@/lib/shared/lifeos/device";
import { promiseMorning } from "@/lib/shared/lifeos/follow";
import { localClock } from "@/lib/shared/time";
import { briefingsToday, mentorVoices, wakeAgents } from "./harness";
import { worldFacts } from "./world";
import { getToday } from "./lifeos";
import { currentWeather, refreshWeatherIfDue, weatherConfig } from "./weather";
import { radarConfig, refreshRadarIfDue } from "./radar";
import { purposeSources } from "./purpose";
import { retrievePurpose, FACTOR_IDS, type FactorId } from "@/lib/shared/lifeos/purpose";
import { goalMask, type VisionV1 } from "@/lib/shared/lifeos/vision";
import type { LifeToday } from "@/lib/shared/lifeos/types";
import type { Ctx } from "./progress";

/**
 * The morning lines for the board, only between 06:00 and 12:00. First the promise you made on an earlier day (what you
 * promised, the last step you finished, the next one: Rafa remembers where you stopped), then the look back at
 * yesterday while today's briefing exists and you have not dismissed it. Short lines only, never the full text.
 */
async function morningBrief(ctx: Ctx, t: LifeToday): Promise<string[]> {
  const hour = localClock(ctx.now).hour;
  if (hour < 6 || hour >= 12) return [];
  const f = t.follow;
  const promised = promiseMorning(f?.promise ?? null, f?.done ?? [], f?.next ?? null);
  const b = (await briefingsToday(ctx.sql, ctx.playerId, ctx.now)).find((x) => x.action === "Morning briefing");
  const yesterday = (b?.payload as { yesterday?: { brief?: unknown } } | null)?.yesterday?.brief;
  return safeBrief([...promised, ...(Array.isArray(yesterday) ? yesterday : [])]);
}

/**
 * Which of your purposes the world shows, and which one an open reminder is about. Only what you confirmed
 * (goals and confirmed context), read the same way as the reminders. Two small numbers: never any text or amount.
 */
async function visionOf(ctx: Ctx, t: LifeToday): Promise<VisionV1 | null> {
  const src = await purposeSources(ctx);
  const ids: FactorId[] = retrievePurpose({ contexts: src.contexts, goals: src.goals, today: src.date }).factors.map((f) => f.id);
  const f = t.intervention?.reminder?.factor;
  const focus = f && (FACTOR_IDS as readonly string[]).includes(f) ? FACTOR_IDS.indexOf(f as FactorId) : null;
  return ids.length === 0 && focus === null ? null : { goals: goalMask(ids), focus };
}

/** The device answer: today, plus what each of the four agents is saying through the pet. */
export async function stateFor(ctx: Ctx) {
  const today = await getToday(ctx);
  return deviceState(
    today,
    ctx.now,
    await mentorVoices(ctx.sql, ctx.playerId, ctx.now),
    await worldFacts(ctx.sql, ctx.playerId, ctx.now),
    await currentWeather(ctx.now.getTime()),
    await morningBrief(ctx, today),
    await visionOf(ctx, today),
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
