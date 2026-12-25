/**
 * WeatherState for the renderer: the real reading (WeatherV1) turned into a few smooth numbers, and
 * the smoothing itself. Pure; board twin: src/journey/weather_env.h
 *
 * The scene never jumps when the real weather changes: each number glides toward its new target.
 */
import type { WeatherV1 } from "@/lib/shared/lifeos/weather";

export interface Env {
  /** 0..1 cloud cover. */
  cloud: number;
  /** 0..1 how hard it rains (0 none, ~0.4 light, ~0.9 heavy). */
  rain: number;
  /** 0..1 thunderstorm. */
  storm: number;
  /** 0..1 wind strength: nothing below a light breeze, full at 40 km/h. */
  wind: number;
  /** +1 the wind blows toward the right of the screen, -1 toward the left. */
  dir: 1 | -1;
  /** 0..1 how wet the ground is: puddles grow in rain and dry out slowly. */
  wet: number;
}

export const CALM: Env = { cloud: 0.15, rain: 0, storm: 0, wind: 0, dir: 1, wet: 0 };

/** The numbers to glide toward. With no weather data at all the world is calm and clear (and the header says so). */
export function envFromWeather(w: WeatherV1 | null): Omit<Env, "wet"> {
  if (!w) return { cloud: CALM.cloud, rain: 0, storm: 0, wind: 0, dir: 1 };
  // Wind blows FROM windDir. From the east side (1..179 degrees) it blows toward the left of the screen, otherwise toward the right.
  const toRight = w.windDir > 0 && w.windDir < 180 ? -1 : 1;
  return {
    cloud: Math.max(w.storm ? 1 : 0, w.rain === 2 ? 1 : w.rain === 1 ? 0.8 : 0, Math.min(1, w.cloud / 100)),
    rain: w.storm ? 1 : w.rain === 2 ? 0.9 : w.rain === 1 ? 0.4 : 0,
    storm: w.storm ? 1 : 0,
    wind: Math.max(0, Math.min(1, (w.windKmh - 8) / 32)),
    dir: toRight,
  };
}

/** One smoothing step of dtMs milliseconds. `tauMs` is how long a change takes to mostly arrive. */
export function stepEnv(cur: Env, target: Omit<Env, "wet">, dtMs: number, tauMs = 4000): Env {
  const k = 1 - Math.exp(-dtMs / tauMs);
  const g = (a: number, b: number) => a + (b - a) * k;
  const wet = target.rain > 0 ? Math.min(1, cur.wet + dtMs / 8000) : Math.max(0, cur.wet - dtMs / 90000);
  return { cloud: g(cur.cloud, target.cloud), rain: g(cur.rain, target.rain), storm: g(cur.storm, target.storm), wind: g(cur.wind, target.wind), dir: target.dir, wet };
}
