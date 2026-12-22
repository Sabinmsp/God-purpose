import { addDays } from "./time";

/**
 * A real-life reward with a ladder of smaller treats earned along the way.
 * The run is counted from recorded days only (a day with a completed mission,
 * or a declared rest day), starting the day the reward was set. One missed day
 * is forgiven; two in a row start the run over. Rest days never break a run
 * and do not add to it. Steps stay earned once reached.
 */
export const REWARD_MAX_STEPS = 8;
export const REWARD_MAX_DAYS = 365;

export interface RewardStreak {
  /** Active days in the current run. */
  current: number;
  /** Longest run since the reward was set; a step stays earned once this reaches it. */
  best: number;
  /** Yesterday was quiet: a win today keeps the run alive (a second quiet day in a row would end it). */
  atRisk: boolean;
}

export function rewardStreak(active: Iterable<string>, rest: Iterable<string>, start: string, today: string): RewardStreak {
  const activeSet = new Set(active);
  const restSet = new Set(rest);
  let run = 0;
  let best = 0;
  let missed = 0;
  for (let day = start; day <= today; day = addDays(day, 1)) {
    if (activeSet.has(day)) {
      run++;
      missed = 0;
      best = Math.max(best, run);
    } else if (restSet.has(day)) {
      missed = 0;
    } else if (day !== today) {
      // Today is still in progress, so it isn't a miss yet.
      missed++;
      if (missed >= 2) run = 0;
    }
  }
  return { current: run, best, atRisk: run > 0 && missed === 1 && !activeSet.has(today) };
}

export interface RewardStepInput {
  days: number;
  label: string;
}

export interface RewardStepView extends RewardStepInput {
  id: string;
  claimedAt: string | null;
  status: "locked" | "earned" | "claimed";
}

export interface RewardView {
  id: string;
  title: string;
  startDate: string;
  streak: RewardStreak;
  steps: RewardStepView[];
  /** The next step still to earn, with how many more active days it needs. */
  next: { days: number; label: string; toGo: number } | null;
}

export interface RewardRow {
  id: string;
  title: string;
  start_date: string;
  steps: { id: string; days: number; label: string; claimed_at: Date | string | null }[];
}

export function rewardView(row: RewardRow, active: Iterable<string>, rest: Iterable<string>, today: string): RewardView {
  const streak = rewardStreak(active, rest, row.start_date, today);
  const steps = [...row.steps]
    .sort((a, b) => a.days - b.days)
    .map<RewardStepView>((s) => ({
      id: s.id,
      days: s.days,
      label: s.label,
      claimedAt: s.claimed_at ? new Date(s.claimed_at).toISOString() : null,
      status: s.claimed_at ? "claimed" : streak.best >= s.days ? "earned" : "locked",
    }));
  const next = steps.find((s) => s.status === "locked");
  return {
    id: row.id,
    title: row.title,
    startDate: row.start_date,
    streak,
    steps,
    next: next ? { days: next.days, label: next.label, toGo: next.days - streak.current } : null,
  };
}

/** A starting ladder for a new reward; the player edits it. The last step is the reward itself. */
export function defaultSteps(title: string): RewardStepInput[] {
  return [
    { days: 3, label: "A small treat" },
    { days: 5, label: "An evening off" },
    { days: 10, label: "A bigger treat" },
    { days: 21, label: title.trim() || "The reward" },
  ];
}

/** One line for the AI companion and the connector. */
export function rewardLine(r: RewardView): string {
  const run = `run ${r.streak.current} active day${r.streak.current === 1 ? "" : "s"} (best ${r.streak.best}; one quiet day is forgiven, two in a row restarts it)`;
  const earned = r.steps.filter((s) => s.status === "earned");
  const parts = [`Reward the player is working toward: "${r.title}" — ${run}.`];
  if (earned.length) parts.push(`Earned, not yet taken: ${earned.map((s) => `"${s.label}" (${s.days} days)`).join(", ")}.`);
  if (r.next) parts.push(`Next: "${r.next.label}" at ${r.next.days} days (${Math.max(0, r.next.toGo)} to go).`);
  else if (!earned.length) parts.push("Every step on the ladder has been taken.");
  return parts.join(" ");
}
