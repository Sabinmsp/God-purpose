/**
 * Builds a complete, fake "day" for tests and evaluations: no database, no network.
 * Everything is derived with the same score and recovery code the real app uses.
 */
import { summarise, type MinuteRow, type StoredCategory } from "../shared/lifeos/activity";
import { detectDistraction, type RecoveryInput } from "../shared/lifeos/recovery";
import { computeScore, pathToHundred, petEnergy, petState, type ScoreInput, type ScoreTask } from "../shared/lifeos/score";
import type { LifeToday } from "../shared/lifeos/types";
import type { YesterdayFacts } from "../shared/lifeos/yesterday";
import { PILLARS } from "../shared/pillars";
import type { ActivityData, ContextRow, DayDigest, FinanceSummary, GoalRow, MemoryRow, ToolEnv } from "./tools";

const MINUTE = 60_000;

export interface FixtureTask extends Partial<ScoreTask> {
  title: string;
  skipped?: boolean;
}

export interface Fixture {
  date?: string;
  hour?: number;
  minute?: number;
  bedtimeMinute?: number;
  tasks?: FixtureTask[];
  planSaved?: boolean;
  focusTargetMinutes?: number;
  focusMinutes?: number;
  focusSessions?: number;
  /** A running or paused focus session on the task with this title. */
  focus?: { status?: "running" | "paused"; taskTitle?: string; minutesAgo?: number; remainingSeconds?: number } | null;
  tracking?: {
    enabled: boolean;
    fresh?: boolean;
    /** Most recent last. Each pair is [category, label, minutes]. */
    recent?: [StoredCategory, string, number][];
    budgetMinutes?: number;
  };
  /** Planned breaks, as minutes before now and a length. */
  breaks?: { startMinutesAgo: number; minutes: number }[];
  expensesToday?: number;
  savings?: FinanceSummary["savings"];
  goals?: GoalRow[];
  context?: ContextRow[];
  sleepMinutes?: number | null;
  memories?: MemoryRow[];
  reviews?: DayDigest[];
  /** The previous day's stored review. Leave out for "none was saved". */
  yesterday?: YesterdayFacts | null;
}

export const DEFAULT_TASKS: FixtureTask[] = [
  { title: "Study TypeScript for 25 min", pillar: "mental", minutes: 25 },
  { title: "Walk for 20 min", pillar: "physical", minutes: 20 },
  { title: "Pray for 10 min", pillar: "spiritual", minutes: 10 },
  { title: "Log today's spending", pillar: "financial", minutes: 5 },
];

export function makeEnv(f: Fixture = {}): ToolEnv {
  const date = f.date ?? "2026-03-10";
  const hour = f.hour ?? 10;
  const minute = f.minute ?? 0;
  const localMinute = hour * 60 + minute;
  const now = Date.parse(`${date}T00:00:00Z`) + (localMinute - 570) * MINUTE; // Darwin is UTC+9:30
  const bedtimeMinute = f.bedtimeMinute ?? 22 * 60 + 30;

  const tasks: (ScoreTask & { skipped: boolean })[] = (f.tasks ?? DEFAULT_TASKS).map((t, i) => ({
    id: t.id ?? `t${i + 1}`,
    title: t.title,
    pillar: t.pillar ?? "mental",
    done: t.done ?? false,
    planned: t.planned ?? true,
    importance: t.importance ?? 2,
    minutes: t.minutes ?? 25,
    autoOnly: t.autoOnly ?? false,
    skipped: t.skipped ?? false,
  }));

  const t = tasks.find((x) => x.title === f.focus?.taskTitle);
  const rows: MinuteRow[] = [];
  let cursor = now - (f.tracking?.recent ?? []).reduce((n, r) => n + r[2], 0) * MINUTE;
  for (const [category, label, minutes] of f.tracking?.recent ?? []) {
    for (let i = 0; i < minutes; i++) {
      rows.push({ minuteStart: Math.floor(cursor / MINUTE) * MINUTE, category, label, seconds: 55 });
      cursor += MINUTE;
    }
  }
  const trackingEnabled = f.tracking?.enabled ?? false;
  const fresh = trackingEnabled && (f.tracking?.fresh ?? true);
  const budget = f.tracking?.budgetMinutes ?? 60;
  const breaks = (f.breaks ?? []).map((b) => ({ start: now - b.startMinutesAgo * MINUTE, end: now - b.startMinutesAgo * MINUTE + b.minutes * MINUTE }));
  const summary = summarise(rows, breaks);
  const focusRow = f.focus
    ? { status: f.focus.status ?? ("running" as const), startedAt: now - (f.focus.minutesAgo ?? 20) * MINUTE, taskTitle: f.focus.taskTitle ?? null }
    : null;
  const recoveryInput: RecoveryInput = {
    now,
    localMinute,
    settings: { trackingEnabled, thresholdMinutes: 3, cooldownMinutes: 15, quietStartMinute: 1350, quietEndMinute: 420, snoozeUntil: null },
    focus: focusRow,
    rows,
    breaks,
    lastNudgeAt: null,
    lastSyncAt: fresh ? now - MINUTE : null,
  };
  const recovery = detectDistraction(recoveryInput);
  const measured = fresh && summary.trackedMinutes >= 30;
  const balance: ScoreInput["balance"] = measured ? { distractionMinutes: summary.distractionMinutes, budgetMinutes: budget } : null;

  const input: ScoreInput = { tasks, focusMinutes: f.focusMinutes ?? 0, focusTargetMinutes: f.focusTargetMinutes ?? 50, balance };
  const score = computeScore(input);
  const path = pathToHundred(input, Math.max(0, bedtimeMinute - localMinute - 60));
  const doneCount = tasks.filter((x) => x.done).length;
  const pet = {
    state: petState({ hour, focus: focusRow?.status ?? null, secondsSinceLastWin: null, score, tasksDone: doneCount, focusSessions: f.focusSessions ?? 0, balance, distractedNow: recovery.distractedNow }),
    energy: petEnergy({ hour, focus: focusRow?.status ?? null, secondsSinceLastWin: null, score, tasksDone: doneCount, focusSessions: f.focusSessions ?? 0, balance }),
  };

  const today: LifeToday = {
    date,
    time: { hour, minute },
    tasks,
    plan: { saved: f.planSaved ?? false, focusTargetMinutes: input.focusTargetMinutes, bedtimeMinute },
    focus: focusRow
      ? { id: "focus-1", status: focusRow.status, dailyQuestId: t?.id ?? null, plannedSeconds: 25 * 60, remainingSeconds: f.focus?.remainingSeconds ?? 25 * 60 - (f.focus?.minutesAgo ?? 20) * 60 }
      : null,
    focusMinutes: input.focusMinutes,
    focusSessions: f.focusSessions ?? 0,
    score,
    path,
    pet,
    activity: {
      enabled: trackingEnabled,
      fresh,
      lastSyncAt: fresh ? new Date(now - MINUTE).toISOString() : null,
      error: null,
      trackedMinutes: summary.trackedMinutes,
      productiveMinutes: summary.productiveMinutes,
      distractionMinutes: summary.distractionMinutes,
      plannedBreakMinutes: summary.plannedBreakMinutes,
      budgetMinutes: budget,
      distractedNow: recovery.distractedNow,
    },
    intervention: null,
  };
  void PILLARS;

  const activity: ActivityData = { enabled: trackingEnabled, fresh, summary, recovery, recoveryInput };
  const finance: FinanceSummary = { expenseEntriesToday: f.expensesToday ?? 0, expensesTodayCents: (f.expensesToday ?? 0) * 1000, savings: f.savings ?? [] };

  return {
    now,
    date,
    localMinute,
    today: async () => today,
    activity: async () => activity,
    goals: async () => f.goals ?? [],
    finance: async () => finance,
    context: async () => f.context ?? [],
    wellbeing: async () => ({ sleepMinutes: f.sleepMinutes ?? null }),
    memories: async (q, limit) => (f.memories ?? []).filter((m) => !q || m.body.toLowerCase().includes(q.toLowerCase())).slice(0, limit),
    recentReviews: async (days) => (f.reviews ?? []).slice(-days),
    yesterday: async () => f.yesterday ?? null,
  };
}
