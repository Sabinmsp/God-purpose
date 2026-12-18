/**
 * The skill registry. A skill is a small, typed capability an agent may run. Each one has
 * a SKILL.md (its written specification) and the TypeScript below (what actually runs).
 * Most are plain rules. Only break-down-task, generate-daily-reflection and speak-as-mentors
 * may use a language model, and all three fall back to rules when the model is missing or misbehaves.
 */
import { z } from "zod";
import type { RecoveryInput, RecoveryResult } from "../shared/lifeos/recovery";
import { detectDistraction, nudgeMessage } from "../shared/lifeos/recovery";
import {
  celebrateProgress,
  evaluateGoalAlignment,
  recoverFocus,
  retrievePurpose,
  type AlignIn,
  type Alignment,
  type CelebrateIn,
  type CelebrateOut,
  type PurposeIn,
  type PurposeOut,
  type Reminder,
  type ReminderIn,
  FACTOR_IDS,
} from "../shared/lifeos/purpose";
import { learnFromYesterday, type YesterdayIn, type YesterdayOut } from "../shared/lifeos/yesterday";
import { PILLARS, type Pillar } from "../shared/pillars";
import { computeScore, pathToHundred, type Path, type ScoreInput, type ScoreTask } from "../shared/lifeos/score";
import type { ActivitySummary } from "../shared/lifeos/activity";
import { DATA_RULE, fenceData, type ModelCaller } from "./provider";
import type { DayDigest, FinanceSummary } from "./tools";
import type { SkillSpec } from "./types";

export interface SkillEnv {
  llm: ModelCaller;
  specs: Map<string, SkillSpec>;
}

// ── Inputs and outputs ──────────────────────────────────────────────────────

export interface PlanDayIn {
  tasks: ScoreTask[];
  focusMinutes: number;
  focusTargetMinutes: number;
  availableMinutes: number;
  balance: ScoreInput["balance"];
}
export interface PlanDayOut {
  items: { taskId: string; importance: number; minutes: number }[];
  focusTargetMinutes: number;
  realistic: boolean;
  expectedScore: number;
  notes: string[];
}
export interface PrioritiseIn {
  tasks: ScoreTask[];
  focusMinutes: number;
  focusTargetMinutes: number;
  pillar?: Pillar;
}
export interface PrioritisedTask {
  taskId: string;
  title: string;
  pillar: Pillar;
  minutes: number;
  why: string;
}
export interface ActivityIn {
  enabled: boolean;
  fresh: boolean;
  summary: ActivitySummary;
}
export interface ActivityOut {
  headline: string;
  reliable: boolean;
  productiveMinutes: number;
  distractionMinutes: number;
  unknownMinutes: number;
}
export interface RecoverIn {
  taskTitle: string | null;
  label: string | null;
  minutes: number;
  /** With a purpose, the reminder says why it matters and names one next step. Without, it is the plain nudge. */
  purpose?: ReminderIn;
}
export interface RecoverOut {
  message: string;
  options: ("resume" | "break" | "change" | "dismiss")[];
  reminder?: Reminder;
}
export interface BreakDownIn {
  title: string;
  minutes: number;
}
export interface BreakDownOut {
  steps: { title: string; minutes: number }[];
  source: "rules" | "model";
}
export interface EvaluateIn {
  score: number | null;
  path: Pick<Path, "remainingPoints" | "neededMinutes" | "availableMinutes" | "realistic">;
}
export interface EvaluateOut {
  status: "done" | "on_track" | "tight" | "unrealistic";
  summary: string;
}
export interface FourWinsIn {
  tasks: ScoreTask[];
  winPillars: Record<Pillar, boolean>;
}
export interface FourWinsOut {
  won: Pillar[];
  missing: { pillar: Pillar; taskId: string | null; title: string | null; minutes: number | null }[];
  summary: string;
}
export interface FinancesOut {
  facts: string[];
  loggedToday: boolean;
  needsAttention: boolean;
}
export interface ReflectionIn {
  score: number | null;
  provisional: boolean;
  doneTitles: string[];
  remainingTitles: string[];
  focusMinutes: number;
  sessions: number;
  distractionMinutes: number | null;
  plannedBreakMinutes: number;
}
export interface ReflectionOut {
  text: string;
  source: "rules" | "model";
}
export interface WeeklyOut {
  headline: string;
  stats: { daysCounted: number; avgScore: number | null; avgFocusMinutes: number; best: string | null; weakest: string | null };
  patterns: { text: string; lesson: string; evidenceDates: string[] }[];
}
export interface ContextIn {
  kind: string;
  body: string;
}
export interface ContextOut {
  ok: boolean;
  reason: string | null;
  proposal: ContextIn | null;
}

/** The four specialists speak through the dog, as the app's four mentors. */
export const MENTORS: Record<Pillar, { name: string; voice: string }> = {
  mental: { name: "Iris", voice: "Librarian Iris: calm, curious, encourages focus and learning" },
  physical: { name: "Rafa", voice: "Coach Rafa: upbeat, short, encourages movement, sleep, food and water" },
  spiritual: { name: "Hana", voice: "Keeper Hana: gentle and warm, encourages prayer, reflection and gratitude" },
  financial: { name: "Otto", voice: "Banker Otto: steady and careful, encourages honest money habits" },
};
/** At most this many characters: two short lines on a 135 px wide screen. */
export const SAY_MAX = 34;
export interface MentorsIn {
  /** Each specialist's best current suggestion, or nothing. */
  items: { pillar: Pillar; action: string; reason: string }[];
}
export interface MentorsOut {
  lines: { pillar: Pillar; say: string; source: "rules" | "model" }[];
}

export interface SkillIO {
  "plan-day": [PlanDayIn, PlanDayOut];
  "prioritise-tasks": [PrioritiseIn, PrioritisedTask[]];
  "analyse-computer-activity": [ActivityIn, ActivityOut];
  "detect-distraction": [RecoveryInput, RecoveryResult];
  "recover-focus": [RecoverIn, RecoverOut];
  "retrieve-purpose": [PurposeIn, PurposeOut];
  "evaluate-goal-alignment": [AlignIn, Alignment];
  "celebrate-progress": [CelebrateIn, CelebrateOut];
  "learn-from-yesterday": [YesterdayIn, YesterdayOut];
  "break-down-task": [BreakDownIn, BreakDownOut];
  "evaluate-progress": [EvaluateIn, EvaluateOut];
  "review-four-wins": [FourWinsIn, FourWinsOut];
  "review-finances": [FinanceSummary, FinancesOut];
  "generate-daily-reflection": [ReflectionIn, ReflectionOut];
  "generate-weekly-review": [DayDigest[], WeeklyOut];
  "update-personal-context": [ContextIn, ContextOut];
  "speak-as-mentors": [MentorsIn, MentorsOut];
}
export type SkillName = keyof SkillIO;
export const SKILL_NAMES: SkillName[] = [
  "plan-day",
  "prioritise-tasks",
  "analyse-computer-activity",
  "detect-distraction",
  "recover-focus",
  "retrieve-purpose",
  "evaluate-goal-alignment",
  "celebrate-progress",
  "learn-from-yesterday",
  "break-down-task",
  "evaluate-progress",
  "review-four-wins",
  "review-finances",
  "generate-daily-reflection",
  "generate-weekly-review",
  "update-personal-context",
  "speak-as-mentors",
];

const scoreInput = (i: { tasks: ScoreTask[]; focusMinutes: number; focusTargetMinutes: number; balance?: ScoreInput["balance"] }): ScoreInput => ({
  tasks: i.tasks,
  focusMinutes: i.focusMinutes,
  focusTargetMinutes: i.focusTargetMinutes,
  balance: i.balance ?? null,
});

// ── Output schemas: every skill's result is validated before anyone uses it ──

const str = z.string().min(1).max(600);
export const SKILL_OUTPUT: { [K in SkillName]: z.ZodType<SkillIO[K][1]> } = {
  "plan-day": z.object({
    items: z.array(z.object({ taskId: z.string(), importance: z.number().int().min(1).max(3), minutes: z.number().int().min(1).max(480) })),
    focusTargetMinutes: z.number().int().min(0).max(600),
    realistic: z.boolean(),
    expectedScore: z.number().min(0).max(100),
    notes: z.array(str),
  }),
  "prioritise-tasks": z.array(z.object({ taskId: z.string(), title: z.string(), pillar: z.enum(PILLARS), minutes: z.number(), why: str })),
  "analyse-computer-activity": z.object({
    headline: str,
    reliable: z.boolean(),
    productiveMinutes: z.number().min(0),
    distractionMinutes: z.number().min(0),
    unknownMinutes: z.number().min(0),
  }),
  "detect-distraction": z.custom<RecoveryResult>((v) => typeof v === "object" && v !== null && "nudge" in v),
  "recover-focus": z.object({
    message: str,
    options: z.array(z.enum(["resume", "break", "change", "dismiss"])).length(4),
    reminder: z
      .object({
        factor: z.enum(FACTOR_IDS).nullable(),
        why: str,
        action: z.object({ title: z.string().min(1).max(60), minutes: z.number().int().min(0).max(60) }),
        message: str,
        sayWhy: z.string().min(1).max(34),
        sayAction: z.string().min(1).max(34),
      })
      .optional(),
  }),
  "retrieve-purpose": z.object({
    factors: z.array(
      z.object({
        id: z.enum(FACTOR_IDS),
        label: z.string(),
        sources: z.array(z.string()),
        targetDate: z.string().nullable(),
        daysLeft: z.number().nullable(),
        progressPct: z.number().nullable(),
      }),
    ),
    configured: z.boolean(),
  }),
  "evaluate-goal-alignment": z.object({
    alignment: z.enum(["aligned", "not_linked", "no_purpose"]),
    taskFactor: z.enum(FACTOR_IDS).nullable(),
    focus: z.enum(FACTOR_IDS).nullable(),
    reason: str,
  }),
  "celebrate-progress": z.object({
    kind: z.enum(["on_track", "returned", "mission_complete"]),
    message: str,
    say: z.string().min(1).max(34),
    pet: z.enum(["focused", "happy", "celebrating"]),
  }),
  "learn-from-yesterday": z.object({
    available: z.boolean(),
    date: z.string().nullable(),
    headline: str,
    wentWell: z.array(str).max(6),
    toTryDifferently: z.array(str).max(6),
    lesson: z.object({ text: str, evidenceDates: z.array(z.string()).min(1) }).nullable(),
    savedLesson: z.string().nullable(),
    firstStep: z.object({ taskId: z.string(), title: z.string(), minutes: z.number().int().min(1).max(60) }).nullable(),
    brief: z.array(z.string().min(1).max(34)).max(3),
  }),
  "break-down-task": z.object({
    steps: z.array(z.object({ title: z.string().min(1).max(100), minutes: z.number().int().min(1).max(480) })).min(1).max(8),
    source: z.enum(["rules", "model"]),
  }),
  "evaluate-progress": z.object({ status: z.enum(["done", "on_track", "tight", "unrealistic"]), summary: str }),
  "review-four-wins": z.object({
    won: z.array(z.enum(PILLARS)),
    missing: z.array(z.object({ pillar: z.enum(PILLARS), taskId: z.string().nullable(), title: z.string().nullable(), minutes: z.number().nullable() })),
    summary: str,
  }),
  "review-finances": z.object({ facts: z.array(str), loggedToday: z.boolean(), needsAttention: z.boolean() }),
  "generate-daily-reflection": z.object({ text: z.string().min(1).max(900), source: z.enum(["rules", "model"]) }),
  "speak-as-mentors": z.object({
    lines: z.array(z.object({ pillar: z.enum(PILLARS), say: z.string().min(1).max(SAY_MAX), source: z.enum(["rules", "model"]) })).max(4),
  }),
  "generate-weekly-review": z.object({
    headline: str,
    stats: z.object({
      daysCounted: z.number(),
      avgScore: z.number().nullable(),
      avgFocusMinutes: z.number(),
      best: z.string().nullable(),
      weakest: z.string().nullable(),
    }),
    patterns: z.array(z.object({ text: str, lesson: str, evidenceDates: z.array(z.string()) })),
  }),
  "update-personal-context": z.object({
    ok: z.boolean(),
    reason: z.string().nullable(),
    proposal: z.object({ kind: z.string(), body: z.string() }).nullable(),
  }),
};

// ── Implementations ─────────────────────────────────────────────────────────

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function planDay(i: PlanDayIn): PlanDayOut {
  const input = scoreInput(i);
  const path = pathToHundred(input, i.availableMinutes);
  const keep = new Set((path.realistic ? path.steps : path.steps.filter((s) => path.trimmed?.stepIds.includes(s.id))).map((s) => s.id));
  const items = i.tasks
    .filter((t) => (t.done && t.planned) || keep.has(t.id))
    .map((t) => ({ taskId: t.id, importance: t.importance, minutes: t.minutes }));
  const notes: string[] = [];
  let focusTargetMinutes = i.focusTargetMinutes;
  if (!path.realistic) {
    notes.push(`Everything needs about ${path.neededMinutes} min but only ${path.availableMinutes} min are left, so this is a smaller plan.`);
    if (focusTargetMinutes > 0 && !keep.has("focus")) {
      focusTargetMinutes = Math.max(i.focusMinutes, Math.round(focusTargetMinutes / 2 / 5) * 5);
      notes.push(`The focus target is halved to ${focusTargetMinutes} min.`);
    }
  }
  const current = computeScore(input).score ?? 0;
  const expectedScore = path.realistic ? Math.min(100, current + path.steps.reduce((n, s) => n + s.points, 0)) : (path.trimmed?.score ?? current);
  return { items, focusTargetMinutes, realistic: path.realistic, expectedScore, notes };
}

function prioritise(i: PrioritiseIn): PrioritisedTask[] {
  const path = pathToHundred(scoreInput(i), 24 * 60);
  const byId = new Map(i.tasks.map((t) => [t.id, t]));
  return path.steps
    .filter((s) => s.kind === "task")
    .map((s) => byId.get(s.id)!)
    .filter((t) => !t.done && (!i.pillar || t.pillar === i.pillar))
    .map((t) => ({ taskId: t.id, title: t.title, pillar: t.pillar, minutes: t.minutes, why: path.steps.find((s) => s.id === t.id)!.why }));
}

function analyse(i: ActivityIn): ActivityOut {
  const s = i.summary;
  const reliable = i.enabled && i.fresh && s.trackedMinutes >= 30;
  const unknown = s.minutesByCategory.unknown ?? 0;
  if (!i.enabled) return { headline: "Activity tracking is off, so there is nothing to report.", reliable: false, productiveMinutes: 0, distractionMinutes: 0, unknownMinutes: 0 };
  if (!i.fresh) return { headline: "The activity tracker is not reachable right now.", reliable: false, productiveMinutes: s.productiveMinutes, distractionMinutes: s.distractionMinutes, unknownMinutes: unknown };
  return {
    headline: `${s.trackedMinutes} min at the computer: ${s.productiveMinutes} productive, ${s.distractionMinutes} distraction, ${unknown} unclassified (never counted against you).${reliable ? "" : " Too little data to judge yet."}`,
    reliable,
    productiveMinutes: s.productiveMinutes,
    distractionMinutes: s.distractionMinutes,
    unknownMinutes: unknown,
  };
}

function breakRules(i: BreakDownIn): BreakDownOut {
  if (i.minutes <= 30) return { steps: [{ title: i.title, minutes: i.minutes }], source: "rules" };
  const n = Math.ceil(i.minutes / 25);
  const each = Math.floor(i.minutes / n);
  return {
    steps: Array.from({ length: n }, (_, k) => ({
      title: `${i.title.slice(0, 70)}: part ${k + 1} of ${n}`,
      minutes: k === n - 1 ? i.minutes - each * (n - 1) : each,
    })),
    source: "rules",
  };
}

const modelSteps = z.object({ steps: z.array(z.object({ title: z.string().min(2).max(80), minutes: z.number().int().min(5).max(90) })).min(2).max(6) });

async function breakDown(i: BreakDownIn, env: SkillEnv): Promise<BreakDownOut> {
  const fallback = breakRules(i);
  if (!env.llm.provider || i.minutes <= 30) return fallback;
  const out = await env.llm.json(modelSteps, {
    system: `${env.specs.get("break-down-task")?.body ?? ""}\n${DATA_RULE}\nReturn {"steps":[{"title":string,"minutes":number}]}.`,
    user: fenceData({ task: i.title, totalMinutes: i.minutes }),
    maxTokens: 300,
  });
  if (!out.ok) return fallback;
  const total = out.value.steps.reduce((n, s) => n + s.minutes, 0);
  if (Math.abs(total - i.minutes) > i.minutes * 0.25) return fallback;
  return { steps: out.value.steps.map((s) => ({ title: s.title.replace(/[\u0000-\u001f]/g, " ").trim(), minutes: s.minutes })), source: "model" };
}

function evaluate(i: EvaluateIn): EvaluateOut {
  const p = i.path;
  if ((i.score ?? 0) >= 100 || p.remainingPoints <= 0) return { status: "done", summary: "You have done what you chose for today." };
  if (!p.realistic) return { status: "unrealistic", summary: `About ${p.neededMinutes} min of work is left but only ${p.availableMinutes} min remain. A smaller plan is the kind choice.` };
  if (p.neededMinutes > p.availableMinutes * 0.75) return { status: "tight", summary: `${p.neededMinutes} min of work in ${p.availableMinutes} min. Doable, with little slack.` };
  return { status: "on_track", summary: `${p.neededMinutes} min of work in ${p.availableMinutes} min. Plenty of room.` };
}

function fourWins(i: FourWinsIn): FourWinsOut {
  const won = PILLARS.filter((p) => i.winPillars[p]);
  const missing = PILLARS.filter((p) => !i.winPillars[p]).map((pillar) => {
    const q = i.tasks.filter((t) => t.pillar === pillar && !t.done).sort((a, b) => a.minutes - b.minutes)[0];
    return { pillar, taskId: q?.id ?? null, title: q?.title ?? null, minutes: q?.minutes ?? null };
  });
  return { won, missing, summary: won.length === 4 ? "All four wins are done today." : `${won.length} of 4 pillars won.` };
}

function finances(f: FinanceSummary): FinancesOut {
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  const facts = [f.expenseEntriesToday ? `${plural(f.expenseEntriesToday, "expense entry")} recorded today, total ${money(f.expensesTodayCents)}.` : "No expenses recorded today."];
  for (const s of f.savings) facts.push(`${s.name}: ${money(s.savedCents)} of ${money(s.targetCents)} saved${s.targetDate ? `, target date ${s.targetDate}` : ""}.`);
  return { facts, loggedToday: f.expenseEntriesToday > 0, needsAttention: f.expenseEntriesToday === 0 };
}

function reflectionRules(i: ReflectionIn): string {
  const parts = [`You completed ${plural(i.doneTitles.length, "commitment")}${i.remainingTitles.length ? ` and ${i.remainingTitles.length} remain` : ""}.`];
  parts.push(`Focus: ${i.focusMinutes} min across ${plural(i.sessions, "completed session")}.`);
  if (i.distractionMinutes !== null) parts.push(`Screens: ${i.distractionMinutes} min of distraction${i.plannedBreakMinutes ? `, ${i.plannedBreakMinutes} min of planned breaks` : ""}.`);
  if (i.score !== null) parts.push(`Score${i.provisional ? " (provisional)" : ""}: ${i.score}/100.`);
  if (i.remainingTitles.length) parts.push(`Tomorrow could start with: ${i.remainingTitles[0]}.`);
  return parts.join(" ");
}

const modelText = z.object({ text: z.string().min(10).max(600) });
const numbersIn = (s: string) => new Set(s.match(/\d+/g) ?? []);

async function reflection(i: ReflectionIn, env: SkillEnv): Promise<ReflectionOut> {
  const facts = reflectionRules(i);
  if (!env.llm.provider) return { text: facts, source: "rules" };
  const out = await env.llm.json(modelText, {
    system: `${env.specs.get("generate-daily-reflection")?.body ?? ""}\n${DATA_RULE}\nRewrite the facts warmly in under 80 words as {"text": string}. Add no new facts or numbers.`,
    user: fenceData({ facts, doneTitles: i.doneTitles, remainingTitles: i.remainingTitles }),
    maxTokens: 250,
  });
  if (!out.ok) return { text: facts, source: "rules" };
  // The rewrite may not introduce numbers that aren't in the facts.
  const allowed = numbersIn(`${facts} ${i.doneTitles.join(" ")} ${i.remainingTitles.join(" ")}`);
  const invented = [...numbersIn(out.value.text)].some((n) => !allowed.has(n));
  return invented ? { text: facts, source: "rules" } : { text: out.value.text, source: "model" };
}

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);

function weekly(days: DayDigest[]): WeeklyOut {
  const scored = days.filter((d) => d.score !== null);
  const sorted = [...scored].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const stats = {
    daysCounted: days.length,
    avgScore: scored.length ? avg(scored.map((d) => d.score as number)) : null,
    avgFocusMinutes: avg(days.map((d) => d.focusMinutes)),
    best: sorted[0]?.date ?? null,
    weakest: sorted.length > 1 ? sorted[sorted.length - 1].date : null,
  };
  const patterns: WeeklyOut["patterns"] = [];
  if (days.length >= 3) {
    const hours = days.flatMap((d) => d.doneHours);
    const morning = hours.filter((h) => h < 12).length;
    if (hours.length >= 5 && morning / hours.length >= 0.6) {
      patterns.push({
        text: `${morning} of ${hours.length} completed tasks were finished before noon.`,
        lesson: "I finish most of my tasks before noon, so I plan the important ones for the morning.",
        evidenceDates: days.filter((d) => d.doneHours.some((h) => h < 12)).map((d) => d.date),
      });
    }
    const focusDays = days.filter((d) => d.focusMinutes >= 25);
    const withScore = focusDays.filter((d) => d.score !== null);
    const rest = days.filter((d) => d.focusMinutes < 25 && d.score !== null);
    if (withScore.length >= 2 && rest.length >= 1 && avg(withScore.map((d) => d.score as number)) - avg(rest.map((d) => d.score as number)) >= 15) {
      patterns.push({
        text: `Days with at least 25 focus minutes averaged ${avg(withScore.map((d) => d.score as number))}, other days ${avg(rest.map((d) => d.score as number))}.`,
        lesson: "My best days include a focus session, so I start one early.",
        evidenceDates: focusDays.map((d) => d.date),
      });
    }
  }
  const headline = days.length < 3 ? "Not enough days yet to see patterns." : `${plural(days.length, "day")}: average score ${stats.avgScore ?? "unknown"}, average focus ${stats.avgFocusMinutes} min.`;
  return { headline, stats, patterns };
}

const SECRET_PATTERNS: [RegExp, string][] = [
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/, "looks like an API key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "looks like a cloud access key"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "contains a private key"],
  [/\bey[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\./, "looks like a login token"],
  [/\b(?:password|passwd|pwd|api[_ -]?key|secret|token)\s*[:=]\s*\S+/i, "looks like a password or key"],
  [/\b[A-Fa-f0-9]{32,}\b/, "contains a long secret-looking string"],
];

function luhn(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function context(i: ContextIn): ContextOut {
  const body = i.body.trim();
  if (!body) return { ok: false, reason: "Nothing to store.", proposal: null };
  for (const [re, why] of SECRET_PATTERNS) if (re.test(body)) return { ok: false, reason: `Not stored: it ${why}. Keep secrets out of your context.`, proposal: null };
  for (const m of body.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) {
    const d = m[0].replace(/\D/g, "");
    if (d.length >= 13 && luhn(d)) return { ok: false, reason: "Not stored: it looks like a card number.", proposal: null };
  }
  return { ok: true, reason: null, proposal: { kind: i.kind, body: body.slice(0, 1000) } };
}

/** Shorten at a word boundary so it fits the screen. Plain rules: the action itself, trimmed. */
export function shortLine(text: string, max = SAY_MAX): string {
  const t = text.replace(/\s+/g, " ").replace(/["“”]/g, "").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 2);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.:;-]+$/, "")}..`;
}

const modelVoices = z.object({ lines: z.array(z.object({ pillar: z.enum(PILLARS), say: z.string().min(2).max(60) })).max(4) });
/** Things a one-line pep talk must never do: promise money, quote amounts, or diagnose. */
const RISKY = /[$€£%]|\b(?:guarantee|invest|buy|sell|loan|diagnos|cure|medic)/i;

async function mentors(i: MentorsIn, env: SkillEnv): Promise<MentorsOut> {
  const rules: MentorsOut = { lines: i.items.map((x) => ({ pillar: x.pillar, say: shortLine(x.action), source: "rules" as const })) };
  if (!env.llm.provider || !i.items.length) return rules;
  const out = await env.llm.json(modelVoices, {
    system: [
      env.specs.get("speak-as-mentors")?.body ?? "",
      DATA_RULE,
      `For each item write "say": what that mentor tells the user, in their voice, at most ${SAY_MAX} characters.`,
      ...i.items.map((x) => `${x.pillar}: ${MENTORS[x.pillar].voice}.`),
      'Only restate the given action. Add no facts, numbers, amounts or promises that are not in it. Kind, never guilt. Reply as {"lines":[{"pillar":string,"say":string}]}.',
    ].join("\n"),
    user: fenceData({ items: i.items }),
    maxTokens: 300,
  });
  if (!out.ok) return rules;
  return {
    lines: rules.lines.map((r) => {
      const item = i.items.find((x) => x.pillar === r.pillar)!;
      const said = out.value.lines.find((l) => l.pillar === r.pillar)?.say.trim();
      const allowed = numbersIn(`${item.action} ${item.reason}`);
      const ok =
        said &&
        said.length <= SAY_MAX &&
        ![...numbersIn(said)].some((n) => !allowed.has(n)) &&
        !(RISKY.test(said) && !RISKY.test(item.action)) &&
        !/https?:|www\./i.test(said);
      return ok ? { pillar: r.pillar, say: said, source: "model" as const } : r;
    }),
  };
}

export const SKILLS: { [K in SkillName]: (input: SkillIO[K][0], env: SkillEnv) => Promise<SkillIO[K][1]> | SkillIO[K][1] } = {
  "plan-day": planDay,
  "prioritise-tasks": prioritise,
  "analyse-computer-activity": analyse,
  "detect-distraction": detectDistraction,
  "recover-focus": (i) => {
    const options = ["resume", "break", "change", "dismiss"] as RecoverOut["options"];
    if (!i.purpose?.focus) return { message: nudgeMessage(i.taskTitle, i.minutes, i.label), options };
    const reminder = recoverFocus(i.purpose);
    return { message: reminder.message, options, reminder };
  },
  "retrieve-purpose": retrievePurpose,
  "evaluate-goal-alignment": evaluateGoalAlignment,
  "celebrate-progress": celebrateProgress,
  "learn-from-yesterday": learnFromYesterday,
  "break-down-task": breakDown,
  "evaluate-progress": evaluate,
  "review-four-wins": fourWins,
  "review-finances": finances,
  "generate-daily-reflection": reflection,
  "generate-weekly-review": weekly,
  "update-personal-context": context,
  "speak-as-mentors": mentors,
};
