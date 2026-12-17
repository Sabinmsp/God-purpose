/**
 * DayNightCycle: where the sun is and what colour the sky is, from the minute of the day and the REAL
 * sunrise and sunset of the configured place. Pure maths, no drawing. Board twin: src/journey/day_night.h
 *
 *   night -> dawn at sunrise -> day (2 h later) ... day -> dusk at sunset -> night (2 h later)
 *
 * With sunrise 06:30 and sunset 18:30 it is exactly the sky the first Living World had.
 */
import { mix, type Rgb } from "./worldGen";

const NIGHT: [Rgb, Rgb] = [[8, 12, 40], [35, 40, 90]];
const DAWN: [Rgb, Rgb] = [[120, 100, 175], [250, 175, 120]];
const DAY: [Rgb, Rgb] = [[90, 170, 235], [190, 228, 250]];
const DUSK: [Rgb, Rgb] = [[110, 80, 160], [250, 150, 100]];

export interface Sky {
  top: Rgb;
  bottom: Rgb;
  /** 0 = full daylight, 1 = full night. */
  night: number;
}

/** Blend between neighbouring parts of the day so the sky changes slowly, never jumps. */
export function skyFor(minute: number, sunrise: number, sunset: number): Sky {
  const h = minute / 60, sr = sunrise / 60, ss = sunset / 60;
  const stops: [number, [Rgb, Rgb]][] = [[0, NIGHT], [sr - 1.5, NIGHT], [sr, DAWN], [sr + 2, DAY], [ss - 2, DAY], [ss, DUSK], [ss + 2, NIGHT], [24, NIGHT]];
  for (let i = 0; i < stops.length - 1; i++) {
    const [h0, c0] = stops[i], [h1, c1] = stops[i + 1];
    if (h >= h0 && h <= h1) {
      const f = h1 === h0 ? 0 : (h - h0) / (h1 - h0);
      const night = h < sr - 1.5 || h >= ss + 2 ? 1 : h < sr ? 1 - (h - (sr - 1.5)) / 1.5 : h >= ss ? (h - ss) / 2 : 0;
      return { top: mix(c0[0], c1[0], f), bottom: mix(c0[1], c1[1], f), night };
    }
  }
  return { top: NIGHT[0], bottom: NIGHT[1], night: 1 };
}

/** How far the sun is across the sky: 0 at sunrise, 1 at sunset. */
export const sunProgress = (minute: number, sunrise: number, sunset: number) => Math.max(0, Math.min(1, (minute - sunrise) / (sunset - sunrise)));

/** 0..1, strongest at sunset: the hour before it and half an hour after. Walking slows and the light goes golden. */
export function sunsetGlow(minute: number, sunset: number): number {
  const d = minute - sunset;
  return d < -60 || d > 30 ? 0 : d < 0 ? 1 + d / 60 : 1 - d / 30;
}

/** The dog sleeps from two hours after sunset until just before sunrise, and wakes (with a stretch) as the light returns. */
export const isRestTime = (minute: number, sunrise: number, sunset: number) => minute < sunrise - 10 || minute >= sunset + 90;
