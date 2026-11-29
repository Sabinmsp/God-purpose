import { z } from "zod";
import { PILLARS, type Pillar } from "./pillars";
import { addDays, localClock, weekdayOf } from "./time";

/**
 * Pillar agents: the rules every part of the app shares (server, chat tools,
 * reminders and the Today screen). Pure functions, so they are easy to test.
 */

/** The four specialists live in the village; Four Wins AI coordinates them. */
export const SPECIALISTS: Record<Pillar, { name: string; npc: string; role: string; focus: string }> = {
  mental: {
    name: "Librarian Iris",
    npc: "librarian",
    role: "Mental coach",
    focus: "learning, skills, study, career projects, focus and discipline",
  },
  physical: {
    name: "Coach Rafa",
    npc: "coach",
    role: "Physical coach",
    focus: "training, strength, cardio, sleep, nutrition and recovery",
  },
  spiritual: {
    name: "Keeper Hana",
    npc: "keeper",
    role: "Spiritual coach",
    focus: "reflection, gratitude, meditation, values, relationships and calm",
  },
  financial: {
    name: "Banker Otto",
    npc: "banker",
    role: "Financial coach",
    focus: "earning, budgeting, saving, spending and financial freedom",
  },
};

/** In-game records that can prove a step was done (they match quest auto_keys). */
export const PROOF_KEYS = {
  learning: { pillar: "mental", label: "a learning note" },
  journal: { pillar: "spiritual", label: "a journal entry" },
  reflection: { pillar: "spiritual", label: "an evening reflection" },
  gratitude3: { pillar: "spiritual", label: "three gratitude notes" },
  workout: { pillar: "physical", label: "a logged workout" },
  measurement: { pillar: "physical", label: "a body measurement" },
  savings_deposit: { pillar: "financial", label: "a savings deposit" },
  expense_log: { pillar: "financial", label: "a logged expense" },
} as const satisfies Record<string, { pillar: Pillar; label: string }>;
export type ProofKey = keyof typeof PROOF_KEYS;
export const PROOF_KEY_LIST = Object.keys(PROOF_KEYS) as ProofKey[];

/** Reminders are only sent inside these Darwin hours. */
export const REMINDER_HOURS = { from: "06:00", to: "22:30" };
/** "Remind me later" moves a reminder this far. */
export const SNOOZE_MINUTES = 30;
export const MAX_SNOOZES_PER_DAY = 3;
/** XP for finishing a goal step (both sizes count; the board's daily cap still applies). */
export const STEP_XP = { full: 30, small: 15 } as const;

// ── Views sent to the browser ─────────────────────────────────────────────

export interface GoalStepView {
  id: string;
  pillar: Pillar;
  title: string;
  minutes: number;
  smallTitle: string;
  smallMinutes: number;
  size: "full" | "small";
  proofKey: ProofKey | null;
  status: "next" | "done" | "dropped";
  proof: "in_game" | "confirmed" | null;
  completedOn: string | null;
  /** Snoozed or scheduled time for this step, if one is waiting. */
  remindAt: string | null;
}

export interface PillarGoalView {
  pillar: Pillar;
  goalId: string;
  title: string;
  doneDefinition: string[];
  deadline: string | null;
  sessionMinutes: number;
  daysOfWeek: number[];
  remindAt: string;
  nextReminderAt: string | null;
  next: GoalStepView | null;
  /** Most recent completed steps, newest first. */
  done: GoalStepView[];
  doneCount: number;
  /** Scheduled days since the last completed step that had nothing done (0 when on track). */
  missedDays: number;
}

export interface CoachView {
  goals: PillarGoalView[];
  /** The pillar Four Wins AI would put first today, if any step is waiting. */
  focus: Pillar | null;
  /** The step size today's check-in suggests. */
  suggestedSize: "full" | "small";
}

// ── Time ──────────────────────────────────────────────────────────────────

const HM = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
export const hmSchema = z.string().regex(HM, "use 24-hour HH:MM");

/** Darwin is UTC+09:30 all year (no daylight saving), so this is exact. */
const DARWIN_OFFSET_MIN = 9 * 60 + 30;

/** The instant a Darwin wall-clock time happens on a Darwin date. */
export function darwinInstant(date: string, hm: string): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = hm.split(":").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi) - DARWIN_OFFSET_MIN * 60_000);
}

/** 'HH:MM' of an instant in Darwin. */
export function darwinHm(at: Date): string {
  const c = localClock(at);
  return `${String(c.hour).padStart(2, "0")}:${String(c.minute).padStart(2, "0")}`;
}

export const withinReminderHours = (hm: string) => hm >= REMINDER_HOURS.from && hm <= REMINDER_HOURS.to;

/** The next scheduled reminder strictly after `after`, or null if no days are chosen. */
export function nextDueAt(schedule: { daysOfWeek: number[]; remindAt: string }, after: Date): Date | null {
  if (!schedule.daysOfWeek.length) return null;
  const start = localClock(after).date;
  for (let i = 0; i <= 7; i++) {
    const date = addDays(start, i);
    if (!schedule.daysOfWeek.includes(weekdayOf(date))) continue;
    const due = darwinInstant(date, schedule.remindAt);
    if (due > after) return due;
  }
  return null;
}

/**
 * Scheduled days between the last completed step and today that passed
 * without one (today itself doesn't count until it is over).
 */
export function missedScheduledDays(daysOfWeek: number[], lastDone: string | null, since: string, today: string): number {
  let from = lastDone ? addDays(lastDone, 1) : since;
  let n = 0;
  while (from < today) {
    if (daysOfWeek.includes(weekdayOf(from))) n++;
    from = addDays(from, 1);
  }
  return n;
}

// ── Matching the step to the player's day ─────────────────────────────────

/**
 * Low energy or low focus in today's check-in leads with the smaller step; a
 * focused day gets the full step. No check-in means the full step, with the
 * smaller one offered.
 */
export function suggestSize(checkin: { energy: number | null; focus: number | null } | null): "full" | "small" {
  if (!checkin) return "full";
  if ((checkin.energy != null && checkin.energy <= 2) || (checkin.focus != null && checkin.focus < 40)) return "small";
  return "full";
}

/**
 * Which pillar deserves the effort today when several have a step waiting:
 * one not yet won today, then the one left longest without a finished step.
 */
export function pickFocus(
  candidates: { pillar: Pillar; lastDone: string | null; wonToday: boolean }[],
): Pillar | null {
  const sorted = [...candidates].sort(
    (a, b) => Number(a.wonToday) - Number(b.wonToday) || (a.lastDone ?? "").localeCompare(b.lastDone ?? "") || PILLARS.indexOf(a.pillar) - PILLARS.indexOf(b.pillar),
  );
  return sorted[0]?.pillar ?? null;
}

export const stepTitle = (s: Pick<GoalStepView, "size" | "title" | "smallTitle">) => (s.size === "small" ? s.smallTitle : s.title);
export const stepMinutes = (s: Pick<GoalStepView, "size" | "minutes" | "smallMinutes">) => (s.size === "small" ? s.smallMinutes : s.minutes);

/** Where a reminder's Start goes: the Today screen, opened on that step. */
export const stepUrl = (stepId: string) => `/?view=today&step=${stepId}`;
