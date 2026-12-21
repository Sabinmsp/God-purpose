/**
 * Small vibrations on phones for real moments: a mission ticked, a pillar won,
 * a Four Wins day, a boss beaten. It's a per-device choice (a phone vibrates,
 * a laptop doesn't), so it lives in this browser's storage, on by default.
 */
const KEY = "fw-haptics";

export const HAPTICS = {
  tick: 25,
  win: [40, 50, 40],
  fourWins: [80, 60, 80, 60, 220],
  boss: [60, 40, 60, 40, 160],
  timer: [120, 80, 120],
} as const;

export function hapticsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setHaptics(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* stays on for this visit */
  }
}

export function haptic(pattern: number | readonly number[]) {
  if (!pattern || typeof navigator === "undefined" || !navigator.vibrate || !hapticsOn()) return;
  try {
    navigator.vibrate(pattern as number | number[]);
  } catch {
    /* some browsers refuse without a recent tap; that's fine */
  }
}
