import { authed, json, readJson } from "@/lib/server/http";
import { radarConfig, radarView } from "@/lib/server/services/radar";
import { currentOutlook, currentWeather, setWeatherOverride, weatherConfig, weatherOverride, type RainLevel } from "@/lib/server/services/weather";
import { weatherOverrideSchema } from "@/lib/shared/lifeos/schemas";
import { describe } from "@/lib/shared/lifeos/weather";

const view = async (now: number) => {
  const w = await currentWeather(now);
  return { weather: w ? { ...w, words: describe(w) } : null, override: weatherOverride(now), outlook: currentOutlook(), radar: radarView(now, radarConfig(weatherConfig())) };
};

/** What the board's weather is right now, and whether you set it by hand. */
export const GET = authed(async (ctx) => json(await view(ctx.now.getTime())));

/** "It is raining here" / "not raining" / back to the forecast. Lasts a while, never stored. */
export const POST = authed(async (ctx) => {
  const b = await readJson(ctx.req, weatherOverrideSchema);
  const level: Record<string, RainLevel | null> = { none: 0, light: 1, heavy: 2, auto: null };
  setWeatherOverride(level[b.rain], ctx.now.getTime(), b.minutes);
  return json({ ok: true, ...(await view(ctx.now.getTime())) });
});
