import { askTitle } from "./ask";
import { coach, WORK_GOAL_MINUTES } from "./coach";
import { forDevice, type DeviceGoal } from "./deadlines";
import { nextStep } from "./next-step";
import { rafaSays, type Mood } from "./rafa";
import { timerMinutes } from "./score";
import type { LifeToday } from "./types";
import { PILLARS, type Pillar } from "../pillars";
import { fitSay, hasMoney } from "./purpose";
import { worldOf, type WorldFacts, type WorldV1 } from "./world";
import type { WeatherV1 } from "./weather";
import { safeVision, type VisionV1 } from "./vision";

/**
 * Device-state contract, version 1. This is everything a 135x240 screen is allowed to know.
 * It never carries personal context, window titles, memories, finances or task notes.
 * Changing a field's meaning means a new version number; devices ignore versions they do not know.
 */
export const DEVICE_STATE_VERSION = 1;

export interface DeviceStateV1 {
  version: 1;
  generatedAt: string;
  date: string;
  time: { hour: number; minute: number };
  /** 0..100, or null when nothing could be measured. */
  score: number | null;
  provisional: boolean;
  energy: number;
  pet: "idle" | "focused" | "happy" | "celebrating" | "grumpy" | "resting" | "sleeping";
  focus: { status: "running" | "paused"; remainingSeconds: number; plannedSeconds: number } | null;
  focusSessions: number;
  focusMinutes: number;
  /**
   * Optional: the "Done?" question (your timers gave this task its full time). `min` is the minutes they ran today.
   * Right button = complete, left = not_yet. Older firmware ignores it.
   */
  ask?: { id: string; title: string; min: number };
  /** Optional: your dated savings goals, nearest first, at most 3. A percentage and days left only, never an amount. */
  goals?: DeviceGoal[];
  /** Optional: the one task to start now and a short why (no amounts). Absent while a timer runs or a question waits. */
  next?: { id: string; title: string; min: number; why: string };
  /** Optional: the daily focused-work goal, in minutes: done so far, the goal, and the coach's one short line. */
  work?: { done: number; goal: number; behind: number; say: string; plan?: string };
  /** The one task to show. The id lets the device say which task a button press is about. */
  task: { id: string; title: string; pillar: string } | null;
  /** Today's list for the board to show and choose from: in the app's own order (a finished task stays where it was, so the board can cross it out), at most 8. The one being timed, the next step and the "Done?" task are always among them. */
  /** `min` is how long the right button would time it; 0 = no timer, just mark it done. */
  tasks: { id: string; title: string; done: boolean; min: number }[];
  /**
   * The pet speaks for the four agents, one at a time: Iris (mental), Rafa (physical),
   * Hana (spiritual), Otto (financial). Always four entries, in that order.
   */
  agents: { pillar: Pillar; name: string; say: string }[];
  /**
   * Optional (absent when there is nothing to say). The morning briefing's look back at yesterday, 1 to 3 lines of at
   * most 34 characters: the board shows them one at a time as "Morning". Facts and your own task titles only, never
   * money. Older firmware ignores the field.
   */
  brief?: string[];
  /**
   * The living vision board (optional, omitted when you have no confirmed purposes): which of your purposes appear as
   * scenery in the world (a bit mask over the six purposes) and which one an open reminder is about. Two small
   * numbers, never a goal's text or an amount. See docs/life-os/VISION_BOARD.md.
   */
  vision?: VisionV1;
  /** The miniature world: what mini-you is doing, what is unlocked, today's XP. */
  world: WorldV1;
  /** The real weather at the configured place (an estimate), or null when it is switched off or has never been fetched. */
  weather: WeatherV1 | null;
  /**
   * Optional: Rafa, the one voice. His mood and one line of at most 34 characters: no name, no amount, never your
   * goal's text. `next` is the task he means, the same one the web shows. Older firmware ignores it.
   */
  rafa?: { mood: Mood; say: string };
  /** Mental, Physical, Spiritual, Financial. */
  wins: [boolean, boolean, boolean, boolean];
}

export const MENTOR_NAMES: Record<Pillar, string> = { mental: "Iris", physical: "Rafa", spiritual: "Hana", financial: "Otto" };
const SAY_MAX = 34;

function fit(text: string) {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= SAY_MAX) return t;
  const cut = t.slice(0, SAY_MAX - 2);
  const space = cut.lastIndexOf(" ");
  return `${(space > SAY_MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,.:;-]+$/, "")}..`;
}

/** When an agent has nothing open to say: only facts from today, never a guess. */
function plainLine(t: LifeToday, pillar: Pillar) {
  if (t.score.winPillars[pillar]) return "Today's win is done. Nice.";
  const next = t.tasks.find((x) => x.pillar === pillar && !x.done && !x.skipped);
  return next ? fit(`Next: ${next.title}`) : "Nothing planned here today.";
}

/**
 * Remember Your Why reaches the board on the channel it already has: Iris's line, at most 34 characters, never a
 * money amount. A reminder comes first, then a warm word. Nothing else about you travels.
 */
function companionLine(t: LifeToday): string | null {
  const r = t.intervention?.reminder;
  const line = r ? r.say : t.encouragement ? t.encouragement.say : null;
  if (!line || hasMoney(line)) return null;
  return fitSay(line);
}

/** Whatever arrives, only short plain lines without money reach the board. */
export function safeBrief(lines: unknown): string[] {
  if (!Array.isArray(lines)) return [];
  return lines
    .filter((l): l is string => typeof l === "string" && l.trim().length > 0 && !hasMoney(l))
    .map((l) => fitSay(l))
    .slice(0, 3);
}

function nextOf(t: LifeToday): { next?: NonNullable<DeviceStateV1["next"]> } {
  const n = nextStep(t);
  return n ? { next: { id: n.id, title: n.title, min: n.minutes, why: n.why } } : {};
}

function workOf(t: LifeToday, nextTitle: string | null): { work?: NonNullable<DeviceStateV1["work"]> } {
  if (!t.work) return {};
  if (t.companion) {
    // The bar measures the time you said you have (else your focus target), and Rafa's line replaces "you're behind".
    const chosen = t.work.goalMinutes !== WORK_GOAL_MINUTES ? t.work.goalMinutes : t.plan.focusTargetMinutes || 50;
    const goal = t.companion.time ? t.companion.time.left + t.focusMinutes : chosen;
    return { work: { done: t.focusMinutes, goal: Math.max(1, goal), behind: 0, say: rafaSays(t).say } };
  }
  const behindMoney = (t.deadlines ?? []).filter((x) => !x.reached && !x.onTrack);
  const c = coach({
    hour: t.time.hour,
    minute: t.time.minute,
    doneMinutes: t.focusMinutes,
    goalMinutes: t.work.goalMinutes,
    running: t.focus?.status === "running",
    remainingSeconds: t.focus?.remainingSeconds ?? 0,
    asking: Boolean(t.ask),
    sinceSessionMinutes: t.work.sinceSessionMinutes,
    nextTitle,
    openTasks: t.tasks.filter((x) => !x.done && !x.skipped).length,
    behindMoney: behindMoney.length ? (behindMoney.some((x) => x.key === "tuition") ? "tuition" : "other") : null,
  });
  return { work: { done: c.doneMinutes, goal: c.goalMinutes, behind: c.behindMinutes, say: c.say, ...(c.plan ? { plan: c.plan } : {}) } };
}

/**
 * The board holds 8 tasks. When today has more, the ones a button press must reach (the one being timed, the next step,
 * the "Done?" question) always get a place; the others follow in the app's own order.
 */
function boardTasks(t: LifeToday, keep: (string | null | undefined)[]) {
  const all = t.tasks.filter((x) => !x.skipped);
  if (all.length <= 8) return all;
  const chosen = new Set(keep.filter((id): id is string => Boolean(id) && all.some((x) => x.id === id)));
  for (const x of all) {
    if (chosen.size >= 8) break;
    chosen.add(x.id);
  }
  return all.filter((x) => chosen.has(x.id));
}

/** At most 24 characters, cut at a word: "Build one working feature" is "Build one working". */
function listTitle(title: string) {
  if (title.length <= 24) return title;
  const at = title.slice(0, 25).lastIndexOf(" ");
  return (at > 12 ? title.slice(0, at) : title.slice(0, 24)).trim();
}

const NO_FACTS: WorldFacts ={ xpToday: 0, focusCompleted: 0, fourWinsDays: 0, mentalWinDays: 0, activeDaysLast7: 0, savedCents: 0, tuitionReached: false, tuitionPct: null, depositToday: false, macbookReached: false, carReached: false };

export function deviceState(t: LifeToday, now: Date, voices: { pillar: string; say: string }[] = [], facts: WorldFacts = NO_FACTS, weather: WeatherV1 | null = null, brief: string[] = [], vision: VisionV1 | null = null): DeviceStateV1 {
  const task =
    t.tasks.find((x) => x.id === t.focus?.dailyQuestId) ?? t.tasks.find((x) => x.id === t.path.steps.find((s) => s.kind === "task")?.id);
  return {
    version: DEVICE_STATE_VERSION,
    generatedAt: now.toISOString(),
    date: t.date,
    time: t.time,
    score: t.score.score,
    provisional: t.score.provisional,
    energy: t.pet.energy,
    pet: t.pet.state,
    focus: t.focus ? { status: t.focus.status, remainingSeconds: t.focus.remainingSeconds, plannedSeconds: t.focus.plannedSeconds } : null,
    focusSessions: t.focusSessions,
    focusMinutes: t.focusMinutes,
    task: task ? { id: task.id, title: task.title.slice(0, 40), pillar: task.pillar } : null,
    tasks: boardTasks(t, [t.focus?.dailyQuestId, nextStep(t)?.id, t.ask?.taskId]).map((x) => ({ id: x.id, title: listTitle(x.title), done: x.done, min: timerMinutes(x) })),
    agents: PILLARS.map((p) => ({ pillar: p, name: MENTOR_NAMES[p], say: p === "mental" && companionLine(t) ? companionLine(t)! : fit(voices.find((v) => v.pillar === p)?.say ?? plainLine(t, p)) })),
    world: worldOf(t, facts, task ? { title: task.title, pillar: task.pillar } : null),
    weather,
    wins: PILLARS.map((p) => t.score.winPillars[p]) as DeviceStateV1["wins"],
    ...(t.ask ? { ask: { id: t.ask.taskId, title: askTitle(t.ask.title), min: t.ask.minutes } } : {}),
    ...(t.deadlines?.length ? { goals: forDevice(t.deadlines) } : {}),
    ...nextOf(t),
    ...workOf(t, nextStep(t)?.title ?? null),
    ...(t.companion ? { rafa: { mood: rafaSays(t).mood, say: rafaSays(t).say } } : {}),
    ...(safeBrief(brief).length ? { brief: safeBrief(brief) } : {}),
    ...(safeVision(vision) ? { vision: safeVision(vision)! } : {}),
  };
}
