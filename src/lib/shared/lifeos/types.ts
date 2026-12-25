import type { Pillar } from "../pillars";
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

/**
 * Follow-through: your one open promise, the small steps you finished for it, and the next one.
 * Built from your records only. It never holds a client's name or an amount of money.
 */
export interface FollowView {
  promise: {
    id: string;
    title: string;
    why: string;
    doneWhen: string;
    /** The day you promised it for. */
    forDate: string;
    atMinute: number | null;
    minutes: number;
    /** Its task on today's board; null before its day comes. */
    taskId: string | null;
    /** Calendar days since the day it was promised for, still open (carried over). */
    carried: number;
    /** What you said is in the way, once asked. */
    reason: string | null;
    /** Made on an earlier day than today: the morning memory is about it. */
    madeBefore: boolean;
    opportunityId: string | null;
  } | null;
  /** Small steps you finished for the promise, oldest first. */
  done: string[];
  /** The next unfinished step: a suggestion, not a task until you ask for it ("I'm stuck"). */
  next: string | null;
  /** A smaller step on today's board you have not finished yet. */
  openStep: { taskId: string; title: string; parentTaskId: string | null } | null;
}

/** Today's one income action. The opportunity's name is not here: the Earn card fetches it from its own endpoint. */
export interface EarnView {
  action: string;
  minutes: number;
  steps: string[];
  stage: string | null;
  opportunityId: string | null;
}

/** A warm word: on track, welcome back, or mission complete. */
export interface EncouragementView {
  kind: "on_track" | "returned" | "mission_complete";
  message: string;
  say: string;
}

/** The one goal you chose to put first. Everything here is what you typed or what your records show; empty means not said. */
export interface MainGoal {
  id: string;
  title: string;
  pillar: Pillar;
  reason: string;
  doneWhen: string;
  targetDate: string | null;
  reviewDate: string | null;
  /** Whole percent from real records (vault balance, logged values), or null when there is nothing to measure. */
  progressPct: number | null;
}

/** What the records say about one open task. */
export interface TaskNote {
  /** It belongs to your main goal. */
  goal: boolean;
  /** You wrote this step yourself: when you did, in milliseconds (newest is offered first). 0 for a repeating mission. */
  own: number;
  firstStep: string;
  /** Finishing it asks for a few words: it is a step for some goal, or one you wrote. A daily habit is one tap. */
  words: boolean;
  /** Days in the last 30 it was on your list and not finished, since you last finished it. Rest days never count. */
  misses: number;
}

/** What Rafa knows today. Built from records only; it holds no money amounts. */
export interface CompanionFacts {
  name: string | null;
  goal: MainGoal | null;
  tasks: Record<string, TaskNote>;
  /** The time you said you have, only on the day you said it. */
  time: { total: number; left: number } | null;
  /** What you said last time, to offer again. */
  usualMinutes: number | null;
  restDay: boolean;
  /** Minutes left of a break you chose to take. */
  breakLeft: number;
  /** From today's check-in, or null when you did not log it. */
  sleepMinutes: number | null;
  /** Minutes since you last said "I'm stuck" today, or null. */
  stuckAgo: number | null;
  /** The last thing you recorded as finished today. */
  finished: { title: string; goal: boolean; ago: number } | null;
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
  /** Rafa's facts: the main goal and what the records say about each open task. */
  companion?: CompanionFacts;
  follow?: FollowView;
  earn?: EarnView;
}
