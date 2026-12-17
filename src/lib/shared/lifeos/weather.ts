import { z } from "zod";

/**
 * Real weather for the board's little world. The Mac fetches it from Open-Meteo (see
 * services/weather.ts); the board never talks to the internet for weather and never asks during
 * drawing. This file is pure: it turns Open-Meteo's answer into the small, bounded WeatherV1 that
 * goes into the device state. The answer is outside data, so every number is validated and clamped
 * and nothing in it is ever treated as an instruction.
 *
 * The weather is an estimate for the configured place (a weather model), not a measurement at your window.
 */
export interface WeatherV1 {
  /** Whole degrees Celsius. */
  tempC: number;
  /** Cloud cover, 0..100. */
  cloud: number;
  /** 0 none, 1 light rain (drops and puddles), 2 heavy rain (the dog shelters). */
  rain: 0 | 1 | 2;
  /** Thunderstorm: the dog goes into its little house. */
  storm: boolean;
  /** Wind speed in km/h, and the direction it blows FROM, in degrees (0 = north, 90 = east). */
  windKmh: number;
  windDir: number;
  /** Local sunrise and sunset, minutes after midnight. */
  sunrise: number;
  sunset: number;
  /** How old this reading is, in minutes, and whether that is too old to trust (more than 45). */
  ageMin: number;
  stale: boolean;
}

export const STALE_AFTER_MIN = 45;
export const DEFAULT_SUNRISE = 6 * 60 + 30;
export const DEFAULT_SUNSET = 18 * 60 + 30;

const num = (min: number, max: number) => z.number().finite().min(min).max(max);
/** What we accept from Open-Meteo's `current` and `daily` blocks. Anything else is ignored. */
export const openMeteoSchema = z.object({
  current: z.object({
    temperature_2m: num(-90, 70),
    precipitation: num(0, 500).optional(),
    weather_code: z.number().int().min(0).max(99).optional(),
    cloud_cover: num(0, 100).optional(),
    wind_speed_10m: num(0, 400).optional(),
    wind_direction_10m: num(0, 360).optional(),
  }),
  daily: z
    .object({ sunrise: z.array(z.string().max(32)).max(3).optional(), sunset: z.array(z.string().max(32)).max(3).optional() })
    .optional(),
});

/** "2026-12-17T05:58" (already local to the place, because we ask for timezone=auto) -> minutes after midnight. */
export function minutesOfIso(iso: string | undefined): number | null {
  const m = /T(\d{2}):(\d{2})/.exec(iso ?? "");
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 0 && v < 1440 ? v : null;
}

const HEAVY_MM = 4; // mm in the last hour, from which rain counts as heavy

/** Open-Meteo answer -> the reading, or null when it is not what we expect. */
export function fromOpenMeteo(raw: unknown): Omit<WeatherV1, "ageMin" | "stale"> | null {
  const p = openMeteoSchema.safeParse(raw);
  if (!p.success) return null;
  const c = p.data.current;
  const code = c.weather_code ?? 0;
  const mm = c.precipitation ?? 0;
  const storm = code >= 95;
  // WMO codes: 51-57 drizzle, 61-67 rain, 80-82 showers, 95-99 thunderstorm. Heavy: 65, 67, 82, thunder, or many mm.
  const wet = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || storm || mm >= 0.1;
  const heavy = storm || code === 65 || code === 67 || code === 82 || mm >= HEAVY_MM;
  const cloudFromCode = code >= 3 ? 80 : code === 2 ? 50 : code === 1 ? 20 : 0;
  const sunrise = minutesOfIso(p.data.daily?.sunrise?.[0]) ?? DEFAULT_SUNRISE;
  const sunset = minutesOfIso(p.data.daily?.sunset?.[0]) ?? DEFAULT_SUNSET;
  return {
    tempC: Math.round(c.temperature_2m),
    cloud: Math.round(c.cloud_cover ?? cloudFromCode),
    rain: wet ? (heavy ? 2 : 1) : 0,
    storm,
    windKmh: Math.round(c.wind_speed_10m ?? 0),
    windDir: Math.round(c.wind_direction_10m ?? 0) % 360,
    sunrise: Math.min(sunrise, 12 * 60),
    sunset: Math.max(sunset, 12 * 60),
  };
}

/** The reading with its age: `fetchedAt` is when the Mac last got it, `now` is the moment of the answer. */
export function withAge(w: Omit<WeatherV1, "ageMin" | "stale">, fetchedAt: number, now: number): WeatherV1 {
  const ageMin = Math.max(0, Math.round((now - fetchedAt) / 60_000));
  return { ...w, ageMin, stale: ageMin > STALE_AFTER_MIN };
}

/** A short plain word for the dashboard, never used for drawing. */
export function describe(w: WeatherV1): string {
  if (w.storm) return "thunderstorm";
  if (w.rain === 2) return "heavy rain";
  if (w.rain === 1) return "light rain";
  if (w.windKmh >= 30) return "windy";
  return w.cloud >= 70 ? "cloudy" : w.cloud >= 30 ? "partly cloudy" : "sunny";
}
