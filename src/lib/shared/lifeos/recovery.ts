/**
 * Focus recovery: decide, from facts, whether to gently remind you of your intention.
 * Pure and deterministic. It never shames; it only returns a short, factual nudge.
 */
import { AGAINST_BUDGET, type MinuteRow, type Span } from "./activity";

export interface RecoverySettings {
  trackingEnabled: boolean;
  thresholdMinutes: number;
  cooldownMinutes: number;
  quietStartMinute: number;
  quietEndMinute: number;
  snoozeUntil: number | null; // ms
}

export interface RecoveryInput {
  now: number; // ms
  localMinute: number; // minutes since local midnight
  settings: RecoverySettings;
  /** The only intention we nudge about: a focus session that is actually running. */
  focus: { status: "running" | "paused"; startedAt: number; taskTitle: string | null } | null;
  rows: MinuteRow[]; // recent activity
  breaks: Span[];
  lastNudgeAt: number | null;
  /** When the activity source last synced successfully. */
  lastSyncAt: number | null;
}

export interface RecoveryResult {
  /** Distracted right now during a focus session (drives the poodle's mood). */
  distractedNow: boolean;
  distractedMinutes: number;
  label: string | null;
  /** True when a nudge should be shown. */
  nudge: boolean;
  /** Why not, or why. Useful for the Agents page and for tests. */
  reason: string;
  message: string | null;
}

const MINUTE = 60_000;
/** Data older than this isn't evidence about right now. */
const FRESH_MS = 4 * MINUTE;

const quiet = (m: number, start: number, end: number) => (start <= end ? m >= start && m < end : m >= start || m < end);

export function detectDistraction(i: RecoveryInput): RecoveryResult {
  const none = (reason: string): RecoveryResult => ({ distractedNow: false, distractedMinutes: 0, label: null, nudge: false, reason, message: null });
  const s = i.settings;
  if (!s.trackingEnabled) return none("tracking is off");
  if (!i.focus) return none("no focus session");
  if (i.focus.status !== "running") return none("focus session is paused");
  if (i.lastSyncAt === null || i.now - i.lastSyncAt > FRESH_MS) return none("activity data is stale");
  if (i.breaks.some((b) => i.now >= b.start && i.now < b.end)) return none("planned break");

  const since = Math.max(i.focus.startedAt, i.now - Math.max(s.thresholdMinutes * 2, 6) * MINUTE);
  const active = i.rows.filter((r) => r.category !== "inactive" && r.minuteStart + MINUTE > since);
  const latest = Math.max(0, ...active.map((r) => r.minuteStart));
  if (!latest || i.now - latest > FRESH_MS) return none("no recent activity");
  // Stepping away is never a distraction.
  const lastAway = Math.max(0, ...i.rows.filter((r) => r.category === "inactive" && r.minuteStart + MINUTE > since).map((r) => r.minuteStart));
  if (lastAway > latest) return none("away from the computer");

  const distracting = new Map<number, string>();
  for (const r of active) {
    const outside = !i.breaks.some((b) => r.minuteStart + MINUTE > b.start && r.minuteStart < b.end);
    if (AGAINST_BUDGET.has(r.category) && outside && r.seconds >= 20) distracting.set(r.minuteStart, r.label);
  }
  if (!distracting.has(latest)) return none("back on track");

  const minutes = distracting.size;
  const label = distracting.get(latest) ?? null;
  const base = { distractedNow: true, distractedMinutes: minutes, label };
  if (minutes < s.thresholdMinutes) return { ...base, nudge: false, reason: "below threshold", message: null };
  if (s.snoozeUntil !== null && i.now < s.snoozeUntil) return { ...base, nudge: false, reason: "snoozed", message: null };
  if (quiet(i.localMinute, s.quietStartMinute, s.quietEndMinute)) return { ...base, nudge: false, reason: "quiet hours", message: null };
  if (i.lastNudgeAt !== null && i.now - i.lastNudgeAt < s.cooldownMinutes * MINUTE) return { ...base, nudge: false, reason: "cooldown", message: null };

  return { ...base, nudge: true, reason: "threshold passed", message: nudgeMessage(i.focus.taskTitle, minutes, label) };
}

/** Factual and kind: the intention you set, the minutes, and a question. No blame. */
export function nudgeMessage(taskTitle: string | null, minutes: number, label: string | null): string {
  const task = taskTitle ? `"${taskTitle}"` : "your focus session";
  return `You planned to focus on ${task}. About ${minutes} min has gone to ${label ?? "something else"}. Ready to come back?`;
}
