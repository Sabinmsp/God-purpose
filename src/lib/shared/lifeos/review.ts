/**
 * Builds the end-of-day review from facts. Pure and deterministic.
 * Facts and interpretations are kept apart and labelled, nothing is claimed that the data
 * does not show, and the tone is supportive: unknown is never treated as failure.
 */
import { PILLARS } from "../pillars";
import { CATEGORY_LABELS, type StoredCategory } from "./activity";
import type { LifeToday } from "./types";

export interface Observation {
  kind: "fact" | "interpretation";
  text: string;
}

export interface ReviewContent {
  score: number | null;
  provisional: boolean;
  scoreParts: { label: string; weight: number; earned: number | null; detail: string }[];
  accomplishments: string[];
  remaining: string[];
  timeAllocation: {
    focusMinutes: number;
    focusTargetMinutes: number;
    /** null = activity tracking was off or had too little data, so nothing is claimed. */
    tracked: { trackedMinutes: number; byCategory: { category: string; minutes: number }[]; distractionMinutes: number; budgetMinutes: number; plannedBreakMinutes: number } | null;
  };
  observations: Observation[];
  suggestions: string[];
  tasksDone: number;
  tasksPlanned: number;
  doneHours: number[];
}

export interface ReviewInput {
  today: LifeToday;
  categoryMinutes: Partial<Record<StoredCategory, number>> | null;
  doneHours: number[];
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function buildReview({ today: t, categoryMinutes, doneHours }: ReviewInput): ReviewContent {
  const done = t.tasks.filter((x) => x.done);
  const open = t.tasks.filter((x) => !x.done && !x.skipped);
  const planned = t.tasks.filter((x) => x.planned);
  const a = t.activity;
  const measured = a.enabled && a.fresh && a.trackedMinutes >= 30 && categoryMinutes !== null;

  const tracked = measured
    ? {
        trackedMinutes: a.trackedMinutes,
        byCategory: Object.entries(categoryMinutes!)
          .filter(([c, m]) => c !== "inactive" && (m ?? 0) >= 1)
          .map(([c, m]) => ({ category: CATEGORY_LABELS[c as keyof typeof CATEGORY_LABELS] ?? c, minutes: Math.round(m ?? 0) }))
          .sort((x, y) => y.minutes - x.minutes),
        distractionMinutes: a.distractionMinutes,
        budgetMinutes: a.budgetMinutes,
        plannedBreakMinutes: a.plannedBreakMinutes,
      }
    : null;

  const observations: Observation[] = [];
  observations.push({ kind: "fact", text: `${plural(planned.filter((x) => x.done).length, "planned commitment")} done out of ${planned.length}.` });
  observations.push({ kind: "fact", text: `Focus: ${t.focusMinutes} min of a ${t.plan.focusTargetMinutes} min target, across ${plural(t.focusSessions, "completed session")}.` });
  const won = PILLARS.filter((p) => t.score.winPillars[p]);
  observations.push({ kind: "fact", text: won.length === 4 ? "All four pillars have a win today." : `${won.length} of 4 pillars have a win today.` });
  if (tracked) {
    observations.push({
      kind: "fact",
      text: `Screens: ${tracked.distractionMinutes} min of distraction against a budget of ${tracked.budgetMinutes} min${tracked.plannedBreakMinutes ? `, plus ${tracked.plannedBreakMinutes} min of planned breaks that were not counted` : ""}.`,
    });
  } else {
    observations.push({ kind: "fact", text: a.enabled ? "Activity tracking had too little data today, so screen time is not judged." : "Activity tracking is off, so screen time is not judged." });
  }
  if (t.score.provisional) observations.push({ kind: "fact", text: `The score is provisional: ${t.score.coverage}% of it could be measured. Missing data is not counted against you.` });

  // Interpretations: possibilities drawn from the facts above, always worded as such.
  if (doneHours.length >= 3) {
    const morning = doneHours.filter((h) => h < 12).length;
    if (morning / doneHours.length >= 0.66) observations.push({ kind: "interpretation", text: `${morning} of ${doneHours.length} tasks were finished before noon, so mornings may suit you.` });
  }
  if (tracked && t.focusMinutes < t.plan.focusTargetMinutes && tracked.distractionMinutes > tracked.budgetMinutes) {
    observations.push({ kind: "interpretation", text: "Focus was under target on a day when distraction went over budget. They may be linked, but one day is not proof." });
  }
  if (t.focusMinutes >= t.plan.focusTargetMinutes && t.plan.focusTargetMinutes > 0) {
    observations.push({ kind: "interpretation", text: "You reached your focus target, which is a solid base for the rest of the day." });
  }

  const suggestions: string[] = [];
  for (const x of open.slice(0, 2)) suggestions.push(`Start tomorrow with "${x.title}" (about ${x.minutes} min).`);
  const missing = PILLARS.filter((p) => !t.score.winPillars[p]);
  if (missing.length && missing.length < 4) suggestions.push(`Aim for an early win in ${missing.slice(0, 2).join(" and ")}.`);
  if (t.focusMinutes < t.plan.focusTargetMinutes) suggestions.push(`Try one ${Math.min(25, Math.max(10, t.plan.focusTargetMinutes - t.focusMinutes))} min focus session first thing.`);
  if (!suggestions.length) suggestions.push("Keep tomorrow's plan about the same. It worked.");

  return {
    score: t.score.score,
    provisional: t.score.provisional,
    scoreParts: t.score.parts.map((p) => ({ label: p.label, weight: p.weight, earned: p.earned === null ? null : Math.round(p.earned * 10) / 10, detail: p.detail })),
    accomplishments: done.map((x) => x.title),
    remaining: open.map((x) => x.title),
    timeAllocation: { focusMinutes: t.focusMinutes, focusTargetMinutes: t.plan.focusTargetMinutes, tracked },
    observations,
    suggestions: suggestions.slice(0, 4),
    tasksDone: planned.filter((x) => x.done).length,
    tasksPlanned: planned.length,
    doneHours,
  };
}
