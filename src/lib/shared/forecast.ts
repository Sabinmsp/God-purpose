import { addDays, daysBetween } from "./time";
import type { WellbeingField, WellbeingView } from "./wellbeing";

/**
 * A plain, checkable forecast: how often days like today ended with a win.
 * It only counts recorded days, always carries the day counts behind each
 * number, and says nothing when there is too little to go on. It is a hint
 * from a few weeks of one person's days, not proof that one thing causes another.
 */
export const FORECAST_WINDOW = 30;
/** The chance itself is taken from the most recent days, so an old good month doesn't hide a bad fortnight. */
export const RECENT_DAYS = 14;
/** Phone days needed before patterns are looked for. */
export const MIN_PHONE_DAYS = 14;
/** Each side of a comparison needs this many days, and the two sides must differ by this much. */
const MIN_GROUP = 5;
const MIN_GAP = 0.2;

export interface Tally {
  wins: number;
  days: number;
}

export type PatternKey = "yesterday" | "screenMinutes" | "steps" | "sleepMinutes";

export interface Pattern {
  key: PatternKey;
  /** Where the two groups split (the player's own middle value, rounded); 0 for "yesterday". */
  threshold: number;
  /** Days at or above the threshold (or the day after a win), and days below it. */
  high: Tally;
  low: Tally;
  /** Which side today is on, when it is known. */
  todaySide: "high" | "low" | null;
}

export interface VaultForecast {
  name: string;
  /** Net amount put in over the last 30 days (corrections excluded). */
  savedCents: number;
  remainingCents: number;
  /** At the last 30 days' pace; null when nothing was saved, or it would take over 10 years. */
  finish: string | null;
  targetDate: string | null;
  status: "no-pace" | "too-far" | "on-time" | "late" | "no-deadline";
}

export interface Forecast {
  wonToday: boolean;
  /** Chance (percent, to the nearest 5) of at least one mission done today; null while there is too little record. */
  chance: number | null;
  /** What the chance was counted from. */
  basis: { kind: "recent" } & Tally | ({ kind: PatternKey; threshold: number; side: "high" | "low" } & Tally) | null;
  patterns: Pattern[];
  /** Days with steps, screen time or sleep filled in, out of the last 30. */
  phoneDays: number;
  averages: { field: "steps" | "screenMinutes" | "sleepMinutes"; value: number; days: number }[];
  vaults: VaultForecast[];
}

export interface ForecastInput {
  today: string;
  /** Every date with a completed mission. */
  active: Iterable<string>;
  /** Declared full rest days: neither a win nor a miss. */
  rest: Iterable<string>;
  checkins: WellbeingView[];
  vaults: { name: string; targetCents: number; balanceCents: number; targetDate: string | null; savedCents: number }[];
}

const rate = (t: Tally) => (t.days ? t.wins / t.days : 0);
/** One imaginary win and one imaginary miss keep a handful of days from ever reading as 0% or 100%. */
const chanceOf = (t: Tally) => Math.round(((t.wins + 1) / (t.days + 2)) * 20) * 5;

const ROUND_TO = { steps: 500, screenMinutes: 30, sleepMinutes: 30 } as const;

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function forecast(i: ForecastInput): Forecast {
  const active = new Set(i.active);
  const rest = new Set(i.rest);
  const checkins = new Map(i.checkins.map((c) => [c.date, c]));
  const wonToday = active.has(i.today);

  // Days before the first recorded win say nothing: the player wasn't using the app yet.
  const first = [...active].reduce<string | null>((min, d) => (min === null || d < min ? d : min), null);
  const windowStart = addDays(i.today, -FORECAST_WINDOW);
  const start = first === null ? i.today : first > windowStart ? first : windowStart;
  const days: string[] = [];
  for (let d = start; d < i.today; d = addDays(d, 1)) if (active.has(d) || !rest.has(d)) days.push(d);
  const tally = (list: string[]): Tally => ({ wins: list.filter((d) => active.has(d)).length, days: list.length });

  // What was already known on the morning of a day: last night's sleep, and yesterday's steps, screen time and result.
  const before = (field: "steps" | "screenMinutes" | "sleepMinutes", day: string) =>
    checkins.get(field === "sleepMinutes" ? day : addDays(day, -1))?.[field] ?? null;

  const patterns: Pattern[] = [];
  const consider = (key: PatternKey, threshold: number, side: (day: string) => "high" | "low" | null) => {
    const high = tally(days.filter((d) => side(d) === "high"));
    const low = tally(days.filter((d) => side(d) === "low"));
    if (high.days < MIN_GROUP || low.days < MIN_GROUP || Math.abs(rate(high) - rate(low)) < MIN_GAP) return;
    patterns.push({ key, threshold, high, low, todaySide: side(i.today) });
  };
  consider("yesterday", 0, (d) => {
    const y = addDays(d, -1);
    if (y < start) return null;
    return active.has(y) ? "high" : rest.has(y) ? null : "low";
  });

  const inWindow = i.checkins.filter((c) => c.date >= windowStart && c.date <= i.today);
  const phoneDays = inWindow.filter((c) => c.steps !== null || c.screenMinutes !== null || c.sleepMinutes !== null).length;
  const fields = ["steps", "screenMinutes", "sleepMinutes"] as const satisfies readonly WellbeingField[];
  if (phoneDays >= MIN_PHONE_DAYS) {
    for (const f of fields) {
      const known = days.map((d) => before(f, d)).filter((v): v is number => v !== null);
      if (known.length < MIN_GROUP * 2) continue;
      // Split at the middle value; when many days share it, everything lands on one side, so use the average instead.
      const mean = known.reduce((a, b) => a + b, 0) / known.length;
      const threshold = [median(known), mean]
        .map((v) => Math.round(v / ROUND_TO[f]) * ROUND_TO[f])
        .find((t) => known.filter((v) => v < t).length >= MIN_GROUP && known.filter((v) => v >= t).length >= MIN_GROUP);
      if (threshold === undefined) continue;
      consider(f, threshold, (d) => {
        const v = before(f, d);
        return v === null ? null : v >= threshold ? "high" : "low";
      });
    }
  }
  patterns.sort((a, b) => Math.abs(rate(b.high) - rate(b.low)) - Math.abs(rate(a.high) - rate(a.low)));

  let chance: number | null = null;
  let basis: Forecast["basis"] = null;
  const applies = patterns.find((p) => p.todaySide !== null);
  if (applies) {
    const side = applies.todaySide!;
    basis = { kind: applies.key, threshold: applies.threshold, side, ...applies[side] };
  } else {
    const recent = tally(days.slice(-RECENT_DAYS));
    if (recent.days >= RECENT_DAYS / 2) basis = { kind: "recent", ...recent };
  }
  if (basis) chance = chanceOf(basis);

  const averages = fields.flatMap((field) => {
    const v = inWindow.filter((c) => c.date < i.today).map((c) => c[field]).filter((x): x is number => x !== null);
    return v.length ? [{ field, value: Math.round(v.reduce((a, b) => a + b, 0) / v.length), days: v.length }] : [];
  });

  return { wonToday, chance, basis, patterns, phoneDays, averages, vaults: i.vaults.flatMap((v) => vaultForecast(v, i.today)) };
}

function vaultForecast(v: ForecastInput["vaults"][number], today: string): VaultForecast[] {
  const remainingCents = v.targetCents - v.balanceCents;
  if (remainingCents <= 0) return [];
  const base = { name: v.name, savedCents: v.savedCents, remainingCents, targetDate: v.targetDate };
  if (v.savedCents <= 0) return [{ ...base, finish: null, status: "no-pace" }];
  const daysLeft = Math.ceil((remainingCents / v.savedCents) * 30);
  if (daysLeft > 3650) return [{ ...base, finish: null, status: "too-far" }];
  const finish = addDays(today, daysLeft);
  return [{ ...base, finish, status: v.targetDate === null ? "no-deadline" : daysBetween(v.targetDate, finish) > 0 ? "late" : "on-time" }];
}

// ── Words ─────────────────────────────────────────────────────────────────

/** 180 → "3h", 210 → "3h 30m". */
export function hoursText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

const of = (t: Tally) => `${t.wins} of ${t.days}`;

/** The kind of day one side of a pattern describes, as "after …". */
function sideText(key: PatternKey, threshold: number, side: "high" | "low"): string {
  if (key === "yesterday") return side === "high" ? "the day after a win" : "the day after a quiet day";
  if (key === "steps") return side === "high" ? `after a day with ${threshold.toLocaleString("en-AU")} steps or more` : `after a day under ${threshold.toLocaleString("en-AU")} steps`;
  if (key === "screenMinutes") return side === "high" ? `after a day with ${hoursText(threshold)} of screen time or more` : `after a day under ${hoursText(threshold)} of screen time`;
  return side === "high" ? `after ${hoursText(threshold)} of sleep or more` : `after less than ${hoursText(threshold)} of sleep`;
}

export function basisText(b: NonNullable<Forecast["basis"]>): string {
  if (b.kind === "recent") return `You won a mission on ${of(b)} recent days.`;
  return `You won ${of(b)} times ${sideText(b.kind, b.threshold, b.side)}.`;
}

export function patternText(p: Pattern): string {
  const [more, less] = rate(p.high) >= rate(p.low) ? (["high", "low"] as const) : (["low", "high"] as const);
  return `You won ${of(p[more])} times ${sideText(p.key, p.threshold, more)}, and ${of(p[less])} times ${sideText(p.key, p.threshold, less)}.`;
}

/** The one habit worth trying, only from a pattern that points in a healthy direction (more sleep, more steps, less screen). */
export function habitText(patterns: Pattern[]): string | null {
  for (const p of patterns) {
    const highWins = rate(p.high) > rate(p.low);
    if (p.key === "screenMinutes" && !highWins) return `Keep screen time under ${hoursText(p.threshold)} today.`;
    if (p.key === "steps" && highWins) return `Walk ${p.threshold.toLocaleString("en-AU")} steps today.`;
    if (p.key === "sleepMinutes" && highWins) return `Get ${hoursText(p.threshold)} of sleep tonight.`;
  }
  return null;
}

/** Lines for the AI companion and the connector. */
export function forecastLines(f: Forecast): string[] {
  const lines = ["", "Forecast (counted from recorded days; a hint, not proof of cause):"];
  if (f.wonToday) lines.push("- A mission is already done today.");
  else if (f.chance !== null && f.basis) lines.push(`- Chance of at least one mission today: about ${f.chance}%. ${basisText(f.basis)}`);
  else lines.push("- Too few recorded days for a daily chance yet.");
  lines.push(`- Phone data (steps, screen time or sleep) filled in on ${f.phoneDays} of the last ${FORECAST_WINDOW} days${f.phoneDays < MIN_PHONE_DAYS ? `; patterns with it need ${MIN_PHONE_DAYS}` : ""}.`);
  for (const p of f.patterns) lines.push(`- Pattern: ${patternText(p)}`);
  return lines;
}
