/**
 * Deadlines: your savings vaults that have a target date, turned into what you need to act on.
 * Pure (no database): the server passes in the vaults with their real ledger balances.
 *
 * The web page may show money (it is yours, behind your login). The board never gets an amount:
 * `forDevice` sends only a name, a tag, the purpose picture, a whole percentage, days left and on-track.
 */
import { factorOfText, FACTOR_IDS } from "./purpose";

export interface VaultIn {
  key: string;
  name: string;
  targetCents: number;
  savedCents: number;
  startDate: string;
  targetDate: string | null;
}

export interface Deadline {
  key: string;
  /** "Tuition Vault" is "Tuition": at most 10 characters, for the board's card. */
  short: string;
  /** At most 4 characters, for the board's top bar: "Mac", "Uni", or the start of the name. */
  tag: string;
  /** Index into FACTOR_IDS (the board's purpose pictures), or -1 when the name ties to none. */
  purpose: number;
  targetCents: number;
  savedCents: number;
  targetDate: string;
  /** Whole percent saved, rounded down so it only says 100 when the target is really reached. */
  pct: number;
  /** Days from today to the target date; negative once it has passed. */
  daysLeft: number;
  /** What to save each week from now on to arrive on time (all of what is left once the date has come). */
  weeklyNeededCents: number;
  /** Saved something AND at least the straight-line share of the target for the time that has passed. Nothing saved is never on track. */
  onTrack: boolean;
  reached: boolean;
}

const DAY = 86_400_000;
const dayNumber = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY : NaN;
};

const TAGS: Partial<Record<(typeof FACTOR_IDS)[number], string>> = { macbook: "Mac", education: "Uni" };

export function shortName(name: string) {
  return name.replace(/\s+vault$/i, "").trim().slice(0, 10);
}

/** Vaults with a target date, nearest date first. Vaults without a date are not deadlines. */
export function deadlines(vaults: VaultIn[], today: string): Deadline[] {
  const now = dayNumber(today);
  return vaults
    .filter((v): v is VaultIn & { targetDate: string } => Boolean(v.targetDate) && v.targetCents > 0)
    .map((v) => {
      const end = dayNumber(v.targetDate);
      const start = Math.min(dayNumber(v.startDate), end);
      const saved = Math.max(0, v.savedCents);
      const left = Math.max(0, v.targetCents - saved);
      const daysLeft = end - now;
      const reached = left === 0;
      const total = Math.max(1, end - start);
      const elapsed = Math.min(total, Math.max(0, now - start));
      const expected = (v.targetCents * elapsed) / total;
      const factor = factorOfText(v.name) ?? factorOfText(v.key);
      const short = shortName(v.name);
      return {
        key: v.key,
        short,
        tag: (factor && TAGS[factor]) || short.slice(0, 4),
        purpose: factor ? FACTOR_IDS.indexOf(factor) : -1,
        targetCents: v.targetCents,
        savedCents: saved,
        targetDate: v.targetDate,
        pct: Math.min(100, Math.floor((saved * 100) / v.targetCents)),
        daysLeft,
        weeklyNeededCents: reached ? 0 : daysLeft <= 0 ? left : Math.ceil((left * 7) / daysLeft),
        onTrack: reached || (saved > 0 && saved >= expected),
        reached,
      };
    })
    .sort((a, b) => a.targetDate.localeCompare(b.targetDate) || a.key.localeCompare(b.key));
}

/** What the board gets: at most three, no amounts. */
export interface DeviceGoal {
  n: string;
  t: string;
  p: number;
  pct: number;
  days: number;
  ok: boolean;
}

export function forDevice(d: Deadline[]): DeviceGoal[] {
  return d.slice(0, 3).map((g) => ({ n: g.short, t: g.tag, p: g.purpose, pct: g.pct, days: g.daysLeft, ok: g.onTrack }));
}
