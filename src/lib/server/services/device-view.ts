import "server-only";
import { after } from "next/server";
import { deviceState } from "@/lib/shared/lifeos/device";
import { mentorVoices, wakeAgents } from "./harness";
import { worldFacts } from "./world";
import { getToday } from "./lifeos";
import { currentWeather, refreshWeatherIfDue } from "./weather";
import type { Ctx } from "./progress";

/** The device answer: today, plus what each of the four agents is saying through the pet. */
export async function stateFor(ctx: Ctx) {
  return deviceState(await getToday(ctx), ctx.now, await mentorVoices(ctx.sql, ctx.playerId, ctx.now), await worldFacts(ctx.sql, ctx.playerId, ctx.now), await currentWeather(ctx.now.getTime()));
}

/** After the answer is sent, let the agents catch up (at most once a minute). Outside a request (tests) this is skipped. */
export function wakeLater(ctx: Ctx) {
  try {
    after(async () => {
      await refreshWeatherIfDue(ctx.now.getTime()); // outside the answer, so a slow network never slows the board
      await wakeAgents(ctx);
    });
  } catch {
    // not inside a request
  }
}
