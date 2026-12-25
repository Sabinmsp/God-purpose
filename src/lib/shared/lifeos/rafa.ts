/**
 * Rafa, the dog: the one voice of the app. The four agents and the deadline maths stay behind him.
 * Pure rules, so he works the same with no AI, no network and no surprises.
 *
 * Rules this file keeps (tests check them):
 * - One sentence at a time, from recorded facts only. Nothing is guessed about why you did not do something.
 * - Rest is never answered with guilt, and there is no angry or sad Rafa.
 * - No money amounts, no fear, and your faith and family appear only in words you typed yourself.
 */
import { daysBetween } from "../time";
import { POSTPONED, SMALL_START, chooseStep, shortNight, type NextStep } from "./next-step";
import type { Obstacle } from "./schemas";
import type { LifeToday, MainGoal } from "./types";

export const MOODS = ["waiting", "focused", "happy", "celebrating", "concerned", "supportive", "resting"] as const;
export type Mood = (typeof MOODS)[number];

export interface RafaSays {
  mood: Mood;
  /** The sentence on the home screen. */
  line: string;
  /** The same thought for the board: at most 34 characters, no name. */
  say: string;
  /** Rest comes first right now: Start is offered quietly, never pushed. */
  rest: boolean;
}

const WORDS: Record<number, string> = { 1: "one hour", 2: "two hours", 3: "three hours", 4: "four hours", 5: "five hours", 6: "six hours" };
/** 120 is "two hours", 45 is "45 minutes", 150 is "2 h 30 min". */
export function timeWords(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m % 60 === 0 && WORDS[m / 60]) return WORDS[m / 60];
  if (m < 60) return m === 1 ? "one minute" : `${m} minutes`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} hours`;
}

/** Within an hour of bedtime, or in the small hours. A bedtime after midnight belongs to the evening before it. */
export function nearBed(t: Pick<LifeToday, "time" | "plan">): boolean {
  const late = (m: number) => (m < 5 * 60 ? m + 24 * 60 : m);
  return late(t.time.hour * 60 + t.time.minute) >= late(t.plan.bedtimeMinute) - 60;
}

/** The date to show for a goal: the next moment you decide something, a review first when it comes sooner. */
export function goalDate(g: Pick<MainGoal, "targetDate" | "reviewDate">, today: string): { kind: "review" | "target"; date: string; days: number } | null {
  const all = [
    ...(g.reviewDate ? [{ kind: "review" as const, date: g.reviewDate }] : []),
    ...(g.targetDate ? [{ kind: "target" as const, date: g.targetDate }] : []),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return all[0] ? { ...all[0], days: daysBetween(today, all[0].date) } : null;
}

/** The first matching line wins, so the most important thing is the only thing said. */
export function rafaSays(t: LifeToday, asking = Boolean(t.ask)): RafaSays {
  const c = t.companion;
  const step = chooseStep(t);
  const out = (mood: Mood, line: string, say: string, rest = false): RafaSays => ({ mood, line, say: say.slice(0, 34), rest });
  const you = (text: string) => (c?.name ? `${c.name}, ${text}` : text[0].toUpperCase() + text.slice(1));

  if (t.focus?.status === "running") {
    if (t.intervention) return out("supportive", "You drifted for a moment. That happens. Come back to this one thing.", "Come back to this one thing.");
    return t.focus.remainingSeconds <= Math.min(300, t.focus.plannedSeconds / 4)
      ? out("focused", "Almost there. What will exist when this ends?", "Almost there.")
      : out("focused", "I'm right here. Just this one thing.", "Just this one thing.");
  }
  if (t.focus) return out("waiting", "Paused. Come back when you're ready.", "Paused. Ready when you are.");
  if (asking) return out("waiting", "What did you actually finish?", "What did you actually finish?");
  if (c?.finished && c.finished.ago < 10) {
    return c.finished.goal
      ? out("celebrating", "You finished something real for your goal. Well done.", "You finished something real!")
      : out("happy", "Done. That one counts.", "Done. That one counts.");
  }
  if (c?.breakLeft) return out("resting", `Resting counts. Back in ${timeWords(c.breakLeft)}.`, "Resting counts.", true);
  if (c?.restDay) return out("resting", "Today is a rest day. It counts too.", "Rest day. It counts too.", true);
  if (nearBed(t)) return out("resting", "It's late. Rest now, we'll pick it up tomorrow.", "Rest now. Tomorrow we go on.", true);
  if (c?.time && c.time.left <= 0) return out("happy", "You gave it the time you had. That's enough for today.", "That's enough for today.", true);
  if (!step) return out("waiting", "What is one small thing you could finish today?", "What could you finish today?");
  const misses = c?.tasks[step.id]?.misses ?? 0;
  if (c?.stuckAgo != null && c.stuckAgo < 60) return out("supportive", "Small is fine. Let's only do the first part.", "Small is fine. First part only.");
  if (misses >= POSTPONED && step.minutes > 0) {
    const planned = c?.tasks[step.id]?.own ? `You've planned this ${misses} times.` : `This has been on your list ${misses} times.`;
    return out("concerned", `${planned} Let's do the first part for ${step.minutes} minutes.`, `Just the first ${step.minutes} minutes.`);
  }
  if (shortNight(c?.sleepMinutes)) return out("supportive", "Short night. One small step is enough today.", "Short night. One small step.");
  if (c?.time) {
    return c.time.left === c.time.total
      ? out("waiting", `${you(`you have ${timeWords(c.time.left)}`)}. Let's finish something.`, "Let's finish something.")
      : out("waiting", `${timeWords(c.time.left)[0].toUpperCase()}${timeWords(c.time.left).slice(1)} left today. One more piece?`, "Time for one more piece?");
  }
  return out("waiting", `${you("let's finish one thing today")}.`, "Let's finish one thing.");
}

// ── "I'm stuck" ─────────────────────────────────────────────────────────────

export const OBSTACLE_LABEL: Record<Obstacle, string> = {
  start: "I don't know where to start",
  too_big: "The task feels too big",
  distracted: "I'm distracted",
  low_energy: "I have low energy",
  afraid: "I'm afraid of failing",
  other: "Something else",
};

export interface StuckAdvice {
  line: string;
  action: { kind: "start"; minutes: number; label: string } | { kind: "break"; minutes: number; label: string } | { kind: "rest"; label: string };
}

const start = (minutes: number): StuckAdvice["action"] => ({ kind: "start", minutes, label: `Start ${minutes} minutes` });

/** One practical change, no speech. */
export function stuckAdvice(obstacle: Obstacle, t: LifeToday, taskId: string | null): StuckAdvice {
  const first = taskId ? t.companion?.tasks[taskId]?.firstStep : "";
  switch (obstacle) {
    case "start":
      return { line: first ? `Do only this: ${first}` : "Write one sentence: what will exist when this is finished? That is your start.", action: start(5) };
    case "too_big":
      return { line: "Make only the smallest part that works. Then stop and look.", action: start(SMALL_START) };
    case "distracted":
      return { line: "Put your phone in another room and keep one window open.", action: start(10) };
    case "low_energy":
      return nearBed(t) || shortNight(t.companion?.sleepMinutes)
        ? { line: "Your body is asking for rest. The task will still be here tomorrow.", action: { kind: "rest", label: "Rest today" } }
        : { line: "Step away from the screen and drink some water. Then choose again.", action: { kind: "break", minutes: 10, label: "Rest 10 minutes" } };
    case "afraid":
      return { line: "Make a rough version that nobody else will see. It is allowed to be bad.", action: start(SMALL_START) };
    case "other":
      return { line: "Thanks for telling me. Try ten minutes, then decide again.", action: start(10) };
  }
}

/** Said the same thing three times in two weeks: worth remembering, if you agree. */
export const REPEATED = 3;
export const OBSTACLE_LESSON: Partial<Record<Obstacle, string>> = {
  start: "I often get stuck on where to start. Writing down the first step helps me begin.",
  too_big: "Tasks often feel too big to me. A 15 minute first part is easier to begin.",
  distracted: "I often get distracted. A short session with my phone in another room suits me better.",
  low_energy: "I often have low energy when I sit down to work. Rest or a shorter session comes first.",
  afraid: "Fear of failing often stops me. A rough private version is a good first step.",
};

export type { NextStep };
