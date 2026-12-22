import type { AskView } from "./ask";
import type { Deadline } from "./deadlines";
import type { Path, PetState, Score, ScoreTask } from "./score";

export interface FocusView {
  id: string;
  status: "running" | "paused";
  dailyQuestId: string | null;
  plannedSeconds: number;
  remainingSeconds: number;
}

export interface ActivityView {
  enabled: boolean;
  /** Synced recently enough to describe now. */
  fresh: boolean;
  lastSyncAt: string | null;
  error: string | null;
  trackedMinutes: number;
  productiveMinutes: number;
  distractionMinutes: number;
  plannedBreakMinutes: number;
  budgetMinutes: number;
  distractedNow: boolean;
}

/** Remember Your Why: why it matters and ONE next step. Never holds a money amount. */
export interface ReminderView {
  factor: string | null;
  why: string;
  action: { title: string; minutes: number };
  /** The line the board shows right now (grumpy phase: the purpose; then: the next step). At most 34 characters. */
  say: string;
  sayWhy: string;
  sayAction: string;
  phase: "remember" | "next";
  /** Which of your purposes it is tied to, and whether your task serves one. Facts only. */
  alignment: "aligned" | "not_linked" | "no_purpose";
  reason: string;
}

export interface InterventionView {
  id: string;
  message: string;
  distractedMinutes: number;
  label: string | null;
  taskTitle: string | null;
  /** Present once at least one purpose has been confirmed. */
  reminder?: ReminderView;
}

/** A warm word: on track, welcome back, or mission complete. */
export interface EncouragementView {
  kind: "on_track" | "returned" | "mission_complete";
  message: string;
  say: string;
}

export interface LifeToday {
  date: string;
  time: { hour: number; minute: number };
  tasks: (ScoreTask & { skipped: boolean })[];
  plan: { saved: boolean; focusTargetMinutes: number; bedtimeMinute: number };
  focus: FocusView | null;
  /** "Done?": a task your timers have given its full time. Waits for your answer, and never while a timer is going. */
  ask?: AskView | null;
  /** Savings vaults that have a target date, nearest first: what to save each week to arrive on time. */
  deadlines?: Deadline[];
  /** The daily work goal, how long ago your last focus session ended, and what you can save a week. */
  work?: { goalMinutes: number; sinceSessionMinutes: number | null; weeklySavingCents: number };
  focusMinutes: number;
  focusSessions: number;
  score: Score;
  path: Path;
  pet: { state: PetState; energy: number };
  activity: ActivityView;
  intervention: InterventionView | null;
  encouragement?: EncouragementView | null;
}
