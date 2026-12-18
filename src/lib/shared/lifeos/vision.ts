import { FACTOR_IDS, hasMoney, type FactorId } from "./purpose";

/**
 * The living vision board: the pet's little world shows the future you work towards.
 *
 * Pure code (no drawing, no database). It decides WHICH of your purposes appear as scenery, and which short
 * reminder sits at the bottom of the screen. What is drawn lives in components/os/visionArt.ts.
 *
 * Rules this file keeps (tests check each one):
 * - Only purposes you CONFIRMED appear. No goals, no scenery: the world stays a plain, peaceful Darwin.
 * - Never an amount of money, never a percentage of anything but your own progress bar. Scenery is only a picture.
 * - Faith lines appear only when a faith purpose is among your confirmed goals.
 * - Supportive, never punishing: no guilt, and rest is part of the plan (at night the lines are about rest).
 * - Same input, same output (no randomness), so a test and a screenshot can pin it.
 */
export interface VisionV1 {
  /** Bit i is set when FACTOR_IDS[i] is one of your confirmed purposes. */
  goals: number;
  /** Index into FACTOR_IDS of the purpose an open "remember your why" reminder is about, or null. */
  focus: number | null;
}

/** What each purpose looks like in the world, and the short name shown on the reminder card. */
export const VISION: Record<FactorId, { scenery: string; label: string }> = {
  education: { scenery: "a university building", label: "Your degree" },
  macbook: { scenery: "a developer workspace", label: "Your MacBook" },
  career: { scenery: "your own business", label: "Your own business" },
  freedom: { scenery: "your future home", label: "Your future home" },
  health: { scenery: "a gym and an outdoor trail", label: "Your strength" },
  faith: { scenery: "a peaceful sunrise", label: "Your faith" },
};

export const goalMask = (ids: readonly FactorId[]): number => ids.reduce((m, id) => m | (1 << FACTOR_IDS.indexOf(id)), 0);
export const goalsOf = (mask: number): FactorId[] => FACTOR_IDS.filter((_, i) => (mask & (1 << i)) !== 0);

/** Whatever arrives, only a small, valid vision reaches the board. */
export function safeVision(raw: unknown): VisionV1 | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { goals?: unknown; focus?: unknown };
  const goals = typeof r.goals === "number" && Number.isInteger(r.goals) ? r.goals & ((1 << FACTOR_IDS.length) - 1) : 0;
  const focus = typeof r.focus === "number" && Number.isInteger(r.focus) && r.focus >= 0 && r.focus < FACTOR_IDS.length ? r.focus : null;
  return goals === 0 && focus === null ? null : { goals, focus };
}

// ── The short reminders at the bottom (your own words) ───────────────────────

/** The central message of Little Darwin. */
export const CENTRAL = "Remember why you started.";
const NEUTRAL = ["Stay disciplined.", "Make today worthwhile.", "Be grateful. Keep going."];
const FAITH = ["God sees my effort.", "Faith and action.", "Build the future you pray for.", "God is watching. Work with purpose."];
const REST = ["Rest is part of the work.", "Rest well. Tomorrow counts."];
/** A line is at most two short lines on a 135 px screen. */
export const REMINDER_MAX = 36;
export const REMINDER_SECONDS = 12;

/** The lines that may be shown, in the order they rotate. The central message comes back between all the others. */
export function reminderPool(opts: { faith: boolean; resting: boolean }): string[] {
  if (opts.resting) return REST;
  const extras = opts.faith ? [...FAITH.slice(0, 2), NEUTRAL[0], ...FAITH.slice(2), ...NEUTRAL.slice(1)] : NEUTRAL;
  return extras.flatMap((x) => [CENTRAL, x]);
}
export function reminderFor(seconds: number, opts: { faith: boolean; resting: boolean }): string {
  const pool = reminderPool(opts);
  return pool[Math.floor(Math.max(0, seconds) / REMINDER_SECONDS) % pool.length];
}
export const reminderOk = (line: string) => line.length <= REMINDER_MAX && !hasMoney(line);

/** Cut a line into rows of at most `width` characters, at spaces. */
export function wrapLine(text: string, width: number, rows = 4): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (cur && cur.length + 1 + w.length > width) {
      out.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out.slice(0, rows);
}

/**
 * Where scenery stands in the low background layer. One cell of `VISION_CELL` layer pixels holds at most one
 * purpose, and the purposes take turns from a start that depends on the world's seed, so each purpose comes by
 * again and again but never two at once. (About half of the time nothing from your purposes is on the screen.)
 */
export const VISION_CELL = 330;
export function visionInCell(seed: number, cell: number, goals: readonly FactorId[]): FactorId | null {
  if (goals.length === 0) return null;
  const start = Math.abs(seed | 0) % goals.length;
  return goals[(((cell + start) % goals.length) + goals.length) % goals.length];
}
