/** Missions ticked within this long of each other keep a combo going. */
export const COMBO_WINDOW_MS = 5 * 60_000;

export interface Combo {
  count: number;
  at: number;
}

/**
 * The combo after `done` missions are recorded at `now`. Purely for show: it
 * counts real completions in this session and never awards anything.
 */
export function nextCombo(prev: Combo | null, done: number, now: number): Combo {
  if (done <= 0) return prev ?? { count: 0, at: now };
  const alive = prev && prev.count > 0 && now - prev.at <= COMBO_WINDOW_MS;
  return { count: (alive ? prev.count : 0) + done, at: now };
}

export function comboTitle(count: number): string {
  if (count >= 8) return "UNSTOPPABLE!";
  if (count >= 6) return "ON FIRE!";
  if (count >= 4) return "GREAT!";
  return "NICE!";
}
