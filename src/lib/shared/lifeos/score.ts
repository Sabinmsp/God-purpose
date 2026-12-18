/**
 * The Life OS daily score, path to 100, and poodle state.
 *
 * Pure and deterministic: everything is calculated from the day's facts, never
 * accumulated, so nothing can be rewarded twice. No AI is involved.
 *
 * 100 means "I did what I chose for today", not "I worked every hour".
 */
import { PILLARS, type Pillar } from "../pillars";

export const WEIGHTS = { tasks: 40, wins: 30, focus: 20, balance: 10 } as const;
export type PartKey = keyof typeof WEIGHTS;
export type Weights = Record<PartKey, number>;

export interface ScoreTask {
  id: string;
  title: string;
  pillar: Pillar;
  done: boolean;
  /** Part of today's chosen commitments. */
  planned: boolean;
  importance: number; // 1..3
  minutes: number; // estimate
  /** Completes only when the real record is logged in the game. */
  autoOnly: boolean;
}

export interface ScoreInput {
  tasks: ScoreTask[];
  focusMinutes: number;
  focusTargetMinutes: number;
  /** null = no activity source connected. Never guessed. */
  balance: { distractionMinutes: number; budgetMinutes: number } | null;
  /** Your own weights (they must add up to 100). Defaults to WEIGHTS. */
  weights?: Weights;
}

export interface ScorePart {
  key: PartKey;
  label: string;
  weight: number;
  /** null = can't be measured today; excluded from the score rather than counted as failure. */
  earned: number | null;
  detail: string;
}

export interface Score {
  score: number | null;
  /** Percentage of the weights we could measure. */
  coverage: number;
  provisional: boolean;
  parts: ScorePart[];
  winPillars: Record<Pillar, boolean>;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function computeScore(input: ScoreInput): Score {
  const planned = input.tasks.filter((t) => t.planned);
  const total = planned.reduce((n, t) => n + t.importance, 0);
  const done = planned.filter((t) => t.done).reduce((n, t) => n + t.importance, 0);
  const winPillars = Object.fromEntries(
    PILLARS.map((p) => [p, input.tasks.some((t) => t.pillar === p && t.done)]),
  ) as Record<Pillar, boolean>;
  const wins = PILLARS.filter((p) => winPillars[p]).length;
  const target = input.focusTargetMinutes;
  const b = input.balance;
  const W = input.weights ?? WEIGHTS;

  const parts: ScorePart[] = [
    {
      key: "tasks",
      label: "Planned tasks",
      weight: W.tasks,
      earned: total ? (W.tasks * done) / total : null,
      detail: total
        ? `${planned.filter((t) => t.done).length} of ${planned.length} done, weighted by importance`
        : "No commitments chosen",
    },
    { key: "wins", label: "Four Wins", weight: W.wins, earned: (W.wins * wins) / 4, detail: `${wins} of 4 pillars` },
    {
      key: "focus",
      label: "Focus target",
      weight: W.focus,
      earned: target ? W.focus * clamp(input.focusMinutes / target, 0, 1) : null,
      detail: target ? `${Math.floor(input.focusMinutes)} of ${target} min (extra doesn't add)` : "No focus target today",
    },
    {
      key: "balance",
      label: "Digital balance",
      weight: W.balance,
      earned: b
        ? W.balance * clamp(1 - Math.max(0, b.distractionMinutes - b.budgetMinutes) / Math.max(1, b.budgetMinutes), 0, 1)
        : null,
      detail: b ? `${b.distractionMinutes} min distraction, budget ${b.budgetMinutes}` : "No activity tracker connected",
    },
  ];

  const measured = parts.filter((p) => p.earned !== null);
  const coverage = measured.reduce((n, p) => n + p.weight, 0);
  const earned = measured.reduce((n, p) => n + (p.earned as number), 0);
  return {
    score: coverage ? Math.round((earned / coverage) * 100) : null,
    coverage,
    provisional: coverage < 100,
    parts,
    winPillars,
  };
}

export interface PathStep {
  kind: "task" | "focus";
  id: string;
  title: string;
  pillar: Pillar | null;
  minutes: number;
  points: number;
  why: string;
}

export interface Path {
  steps: PathStep[];
  remainingPoints: number;
  /** Time the steps need. Focus time overlaps task time, so it is not added twice. */
  neededMinutes: number;
  availableMinutes: number;
  realistic: boolean;
  /** When not realistic: the steps that fit, and the score they reach. */
  trimmed: { stepIds: string[]; score: number } | null;
}

/** The input as it would look after doing one step. */
function apply(input: ScoreInput, step: { kind: PathStep["kind"]; id: string }): ScoreInput {
  if (step.kind === "focus") return { ...input, focusMinutes: input.focusTargetMinutes };
  return { ...input, tasks: input.tasks.map((t) => (t.id === step.id ? { ...t, done: true } : t)) };
}

const PILLAR_NAME: Record<Pillar, string> = { mental: "Mental", physical: "Physical", spiritual: "Spiritual", financial: "Financial" };

export function pathToHundred(input: ScoreInput, availableMinutes: number): Path {
  const current = computeScore(input);
  // Candidates: open commitments, the focus target, and (if a pillar has no open
  // commitment) its quickest open quest, so all four wins stay reachable.
  const open = input.tasks.filter((t) => !t.done);
  const chosen = open.filter((t) => t.planned);
  for (const p of PILLARS) {
    if (current.winPillars[p] || chosen.some((t) => t.pillar === p)) continue;
    const quickest = open.filter((t) => t.pillar === p).sort((a, b) => a.minutes - b.minutes)[0];
    if (quickest) chosen.push(quickest);
  }
  type Cand = { kind: PathStep["kind"]; id: string; title: string; pillar: Pillar | null; minutes: number; importance: number };
  const candidates: Cand[] = chosen.map((t) => ({ kind: "task", ...t }));
  const focusLeft = Math.ceil(input.focusTargetMinutes - input.focusMinutes);
  if (focusLeft > 0) {
    candidates.push({ kind: "focus", id: "focus", title: `Focus for ${focusLeft} more minutes`, pillar: null, minutes: focusLeft, importance: 2 });
  }

  // Greedy: always take the step worth the most now. Points are differences of
  // rounded scores, so they add up exactly.
  const steps: PathStep[] = [];
  let state = input;
  let score = current.score ?? 0;
  const left = [...candidates];
  while (left.length) {
    const ranked = left
      .map((c) => ({ c, gain: (computeScore(apply(state, c)).score ?? 0) - score }))
      .sort((a, b) => b.gain - a.gain || b.c.importance - a.c.importance || a.c.minutes - b.c.minutes);
    const { c, gain } = ranked[0];
    const newWin = c.kind === "task" && c.pillar && !computeScore(state).winPillars[c.pillar];
    const why =
      c.kind === "focus"
        ? "Reaches the focus target you set for today."
        : newWin
          ? `Wins your ${PILLAR_NAME[c.pillar as Pillar]} pillar for today.`
          : "One of today's commitments.";
    steps.push({ kind: c.kind, id: c.id, title: c.title, pillar: c.pillar, minutes: c.minutes, points: gain, why });
    state = apply(state, c);
    score += gain;
    left.splice(left.indexOf(c), 1);
  }

  const need = (list: PathStep[]) => {
    const tasks = list.filter((s) => s.kind === "task").reduce((n, s) => n + s.minutes, 0);
    const focus = list.filter((s) => s.kind === "focus").reduce((n, s) => n + s.minutes, 0);
    return Math.max(tasks, focus);
  };
  const neededMinutes = need(steps);
  const realistic = neededMinutes <= availableMinutes;

  let trimmed: Path["trimmed"] = null;
  if (!realistic) {
    // Best points per minute that still fit before bedtime.
    const fit: PathStep[] = [];
    let s = input;
    const byValue = [...steps].sort((a, b) => b.points / b.minutes - a.points / a.minutes);
    for (const step of byValue) {
      if (need([...fit, step]) > availableMinutes) continue;
      fit.push(step);
      s = apply(s, step);
    }
    trimmed = { stepIds: fit.map((f) => f.id), score: computeScore(s).score ?? 0 };
  }

  return { steps, remainingPoints: 100 - (current.score ?? 0), neededMinutes, availableMinutes, realistic, trimmed };
}

export type PetState = "idle" | "focused" | "happy" | "celebrating" | "grumpy" | "resting" | "sleeping";

export interface PetInput {
  hour: number; // local, 0..23
  focus: "running" | "paused" | null;
  secondsSinceLastWin: number | null;
  score: Score;
  tasksDone: number;
  focusSessions: number;
  balance: ScoreInput["balance"];
  /** Distracted right now, during a running focus session. */
  distractedNow?: boolean;
  /** Came back to the task within the last few minutes after a reminder. */
  returned?: boolean;
}

/** Same energy rules as the ESP32 firmware, so the two can't tell different stories. */
export function petEnergy(i: PetInput): number {
  const wins = PILLARS.filter((p) => i.score.winPillars[p]).length;
  let e = 50 + 15 * i.tasksDone + 10 * i.focusSessions + 20 * wins;
  if (i.balance) {
    const blocks = Math.floor(Math.max(0, i.balance.distractionMinutes - i.balance.budgetMinutes) / 15);
    e -= Math.min(30, 10 * blocks);
  }
  return clamp(e, 0, 100);
}

/** First matching rule wins. Being away from the computer never makes the poodle grumpy. */
export function petState(i: PetInput): PetState {
  if (i.focus === "running") return i.distractedNow ? "grumpy" : i.returned ? "happy" : "focused";
  if (i.secondsSinceLastWin !== null && i.secondsSinceLastWin < 120) return "celebrating";
  if (i.hour >= 23 || i.hour < 6) return "sleeping";
  if (i.balance && i.balance.distractionMinutes > i.balance.budgetMinutes) return "grumpy";
  if (i.focus === "paused") return "resting";
  if ((i.score.score ?? 0) >= 60) return "happy";
  return "idle";
}

/** "Read for 20 minutes" → 20. Only an estimate; the player can change it. */
/** Things you do or record, not things you sit and time: food, water, logging, sleep. */
const CHECK_OFF = /nutrition|\bmeals?\b|\bfood\b|\beat\b|\bwater\b|\blog\b|\brecord\b|spending|expenses?|\bweigh|\bsleep\b/i;
/** The length your own title states ("Code for 60 minutes" is 60), or null. */
export function statedMinutes(title: string): number | null {
  const m = /(\d{1,3})\s*(?:-\s*)?min/i.exec(title);
  return m ? clamp(Number(m[1]), 1, 480) : null;
}
/** How long the focus timer should run for a task. 0 = no timer: it is simply marked done. */
export function timerMinutes(t: { title: string; minutes: number; autoOnly: boolean }): number {
  const stated = statedMinutes(t.title);
  if (!stated && (t.autoOnly || CHECK_OFF.test(t.title))) return 0;
  return clamp(stated ?? t.minutes, 1, 180);   // 180 is the longest session the focus timer accepts
}

export function estimateMinutes(title: string): number {
  const m = /(\d{1,3})\s*(?:-\s*)?min/i.exec(title);
  if (m) return clamp(Number(m[1]), 1, 480);
  if (/gym|workout|training|run/i.test(title)) return 45;
  return 15;
}
