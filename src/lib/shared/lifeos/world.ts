import type { LifeToday } from "./types";

/**
 * The Living World on the board (see docs/life-os/DEVICE_CONTRACT.md). It only ever shows things
 * that are TRUE in your records: what you are doing now comes from a running focus session, and
 * every unlock comes from something you really did or really saved. Nothing is invented.
 */
export const UNLOCK = { ball: 1, accessory: 2, books: 4, tree: 8, macbook: 16, graduation: 32, chest: 64, desk: 128, car: 256 } as const;
export type UnlockName = keyof typeof UNLOCK;
export const UNLOCK_NAMES = Object.keys(UNLOCK) as UnlockName[];

export type WorldAct = "idle" | "coding" | "reading" | "exercise" | "reflect" | "sleep";

export interface WorldV1 {
  act: WorldAct;
  /** XP earned today. */
  xp: number;
  /** Bit mask of UNLOCK. */
  unlocks: number;
  /** 0 = a small tent, 1 = a cabin (A$500 saved), 2 = a bigger house (half of the tuition goal saved). */
  home: 0 | 1 | 2;
  /** A savings deposit was made today: a coin drops into the chest. */
  coin: boolean;
  /** How far the tuition vault is toward its target, whole percent 0..100, or null when there is none. A share, never an amount. */
  goal: number | null;
}

/** Facts counted from your records (see services/world.ts). */
export interface WorldFacts {
  xpToday: number;
  focusCompleted: number;
  fourWinsDays: number;
  mentalWinDays: number;
  activeDaysLast7: number;
  savedCents: number;
  tuitionReached: boolean;
  /** The MacBook vault holds its whole target / the Car vault holds its whole target. Real goals, not the total. */
  macbookReached: boolean;
  carReached: boolean;
  /** Tuition vault progress in whole percent, or null when there is no such vault. */
  tuitionPct: number | null;
  depositToday: boolean;
}

/** Real-life thresholds. Change them here and everything follows (the simulator, the board, the tests). */
export const RULES = {
  booksMentalDays: 5,
  treeActiveDays: 5,
  homeCents: 50_000,
  /** Completed focus sessions that earn a better desk with a second screen. */
  deskSessions: 20,
  /** Tuition progress (whole percent) that upgrades the cabin to a bigger house. */
  houseTuitionPct: 50,
} as const;

export function unlocksOf(f: WorldFacts): number {
  let m = 0;
  if (f.focusCompleted >= 1) m |= UNLOCK.ball;
  if (f.fourWinsDays >= 1) m |= UNLOCK.accessory;
  if (f.mentalWinDays >= RULES.booksMentalDays) m |= UNLOCK.books;
  if (f.activeDaysLast7 >= RULES.treeActiveDays) m |= UNLOCK.tree;
  if (f.macbookReached) m |= UNLOCK.macbook;
  if (f.focusCompleted >= RULES.deskSessions) m |= UNLOCK.desk;
  if (f.carReached) m |= UNLOCK.car;
  if (f.tuitionReached) m |= UNLOCK.graduation;
  if (f.savedCents > 0) m |= UNLOCK.chest;
  return m;
}

const READING = /\b(read|study|learn|book|course|notes?)\b/i;

/** What mini-you is doing. Only a RUNNING focus session counts as evidence of an activity. */
export function actOf(t: LifeToday, taskTitle: string | null, taskPillar: string | null): WorldAct {
  const minute = t.time.hour * 60 + t.time.minute;
  // A running timer means you are up and working, so it beats bedtime.
  if (t.focus?.status !== "running") return t.pet.state === "sleeping" || minute >= t.plan.bedtimeMinute || t.time.hour < 5 ? "sleep" : "idle";
  if (taskPillar === "physical") return "exercise";
  if (taskPillar === "spiritual") return "reflect";
  if (taskPillar === "mental" && taskTitle && READING.test(taskTitle)) return "reading";
  return "coding";
}

export function worldOf(t: LifeToday, f: WorldFacts, task: { title: string; pillar: string } | null): WorldV1 {
  return {
    act: actOf(t, task?.title ?? null, task?.pillar ?? null),
    xp: Math.max(0, Math.min(9999, f.xpToday)),
    unlocks: unlocksOf(f),
    home: f.tuitionPct !== null && f.tuitionPct >= RULES.houseTuitionPct ? 2 : f.savedCents >= RULES.homeCents ? 1 : 0,
    coin: f.depositToday,
    goal: f.tuitionPct === null ? null : Math.max(0, Math.min(100, Math.round(f.tuitionPct))),
  };
}
