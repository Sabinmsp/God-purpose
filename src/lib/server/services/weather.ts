import "server-only";
import { radarConfig, radarView, resetRadar } from "./radar";
import { fromOpenMeteo, outlookFrom, withAge, type OutlookDay, type WeatherV1 } from "@/lib/shared/lifeos/weather";

/**
 * WeatherService: real weather for the board's little world, from Open-Meteo.
 *
 *  - The only thing sent out is a rounded latitude and longitude (about 1 km). No name, no token, no activity.
 *  - It is fetched here, on the Mac, at most every 15 minutes. The board never fetches weather and nothing
 *    is ever requested while a frame is being drawn.
 *  - The last good answer is kept (the local cache). If the internet is gone the cache is used and
 *    marked stale once it is over 45 minutes old; if there never was one the answer is null.
 *  - Configure in .env.local: LIFEOS_WEATHER=off, LIFEOS_WEATHER_LAT, LIFEOS_WEATHER_LON. Default: Darwin, Australia.
 */
export interface WeatherConfig {
  enabled: boolean;
  lat: number;
  lon: number;
  /** IANA name (Australia/Darwin) or "auto". */
  timezone: string;
}

export const DARWIN = { lat: -12.46, lon: 130.84 };
export const REFRESH_MS = 15 * 60_000;
const RETRY_AFTER_FAILURE_MS = 2 * 60_000;
const TIMEOUT_MS = 4_000;

export function weatherConfig(env: Record<string, string | undefined> = process.env): WeatherConfig {
  const lat = Number(env.LIFEOS_WEATHER_LAT ?? DARWIN.lat);
  const lon = Number(env.LIFEOS_WEATHER_LON ?? DARWIN.lon);
  const ok = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const rlat = ok ? Math.round(lat * 100) / 100 : DARWIN.lat;
  const rlon = ok ? Math.round(lon * 100) / 100 : DARWIN.lon;
  // Darwin has its own time zone (UTC+9:30, no daylight saving); anywhere else the forecast service works it out from the place.
  const tz = env.LIFEOS_WEATHER_TZ && /^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/.test(env.LIFEOS_WEATHER_TZ) ? env.LIFEOS_WEATHER_TZ : rlat === DARWIN.lat && rlon === DARWIN.lon ? "Australia/Darwin" : "auto";
  return {
    enabled: (env.LIFEOS_WEATHER ?? "on").toLowerCase() !== "off",
    lat: rlat,
    lon: rlon,
    timezone: tz,
  };
}

export function openMeteoUrl(c: WeatherConfig): string {
  const q = new URLSearchParams({
    latitude: String(c.lat),
    longitude: String(c.lon),
    current: "temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m",
    // The same call carries the forecast: this hour's own rain, and the next 10 days for the Device Studio outlook.
    hourly: "precipitation,weather_code",
    daily: "sunrise,sunset,weather_code,precipitation_sum,precipitation_probability_max,temperature_2m_max",
    timezone: c.timezone,
    forecast_days: "10",
    wind_speed_unit: "kmh",
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

type Reading = NonNullable<ReturnType<typeof fromOpenMeteo>>;
interface Cache {
  reading: Reading;
  outlook: OutlookDay[];
  fetchedAt: number;
  key: string;
}
let cache: Cache | null = null;
let lastFailure = 0;
let inflight: Promise<void> | null = null;

/**
 * "It is raining here": a forecast model is an estimate and can miss a local shower, so you may say what the
 * sky really does. It lasts a while (60 minutes by default), then the forecast takes over again. It is kept in
 * memory only: nothing is stored, and a restart forgets it.
 */
export type RainLevel = 0 | 1 | 2;
let override: { rain: RainLevel; until: number } | null = null;
export function setWeatherOverride(rain: RainLevel | null, now = Date.now(), minutes = 60) {
  override = rain === null ? null : { rain, until: now + minutes * 60_000 };
}
export function weatherOverride(now = Date.now()): { rain: RainLevel; minutesLeft: number } | null {
  if (!override || now >= override.until) return null;
  return { rain: override.rain, minutesLeft: Math.ceil((override.until - now) / 60_000) };
}

/** For tests. */
export function resetWeatherCache() {
  cache = null;
  lastFailure = 0;
  inflight = null;
  override = null;
  resetRadar();
}

export type Fetcher = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

async function refresh(c: WeatherConfig, now: number, fetcher: Fetcher): Promise<void> {
  const key = `${c.lat},${c.lon}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(openMeteoUrl(c), { signal: ctl.signal });
    const body = res.ok ? await res.json() : null;
    const reading = body ? fromOpenMeteo(body) : null;
    if (reading) {
      cache = { reading, outlook: outlookFrom(body), fetchedAt: now, key };
      lastFailure = 0;
    } else lastFailure = now;
  } catch {
    lastFailure = now; // offline, slow or refused: keep what we have
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch if the cache is older than 15 minutes (and we did not just fail). Safe to call often. */
export async function refreshWeatherIfDue(now = Date.now(), c = weatherConfig(), fetcher: Fetcher = fetch as unknown as Fetcher): Promise<void> {
  if (!c.enabled) return;
  const key = `${c.lat},${c.lon}`;
  const fresh = cache && cache.key === key && now - cache.fetchedAt < REFRESH_MS;
  if (fresh || (lastFailure && now - lastFailure < RETRY_AFTER_FAILURE_MS)) return;
  inflight ??= refresh(c, now, fetcher).finally(() => {
    inflight = null;
  });
  await inflight;
}

/** The next days (from the cache; never fetches). Empty before the first reading or when weather is off. */
export function currentOutlook(c = weatherConfig()): OutlookDay[] {
  return c.enabled && cache && cache.key === `${c.lat},${c.lon}` ? cache.outlook : [];
}

/**
 * The reading for the device answer. Never waits when there is something cached (the refresh happens
 * later, see device-view.ts); only the very first answer waits, for at most a few seconds.
 */
export async function currentWeather(now = Date.now(), c = weatherConfig(), fetcher?: Fetcher): Promise<WeatherV1 | null> {
  if (!c.enabled) return null;
  const key = `${c.lat},${c.lon}`;
  if (!cache || cache.key !== key) await refreshWeatherIfDue(now, c, fetcher);
  if (!cache || cache.key !== key) return null;
  const w = withAge(cache.reading, cache.fetchedAt, now);
  const o = weatherOverride(now);
  if (o) return { ...w, rain: o.rain, storm: false }; // what you say beats everything
  const r = radarView(now, radarConfig(c));
  // A fresh Bureau radar picture beats the forecast: it sees the rain that is falling. Radar cannot hear thunder,
  // so a storm flag from the forecast is kept only when the radar also shows heavy rain.
  if (r.used && r.level !== null) return { ...w, rain: r.level, storm: r.level === 2 ? w.storm : false };
  return w;
}
