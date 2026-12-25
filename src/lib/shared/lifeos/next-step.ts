import type { LifeToday } from "./types";
import { timerMinutes } from "./score";

/**
 * "Your one next step": the single task to start now, and one short line on why. Pure rules, no AI.
 * The web home, the board and the Life Manager all ask this one function, so they can never disagree.
 *
 * A step for your main goal comes first (the newest one you wrote, then its repeating missions).
 * It starts from the order the day's path to 100 gives (the step worth the most points first) and then adjusts for the
 * time of day: God and the mind in the morning, the evening wrap-up (expenses, reflection) in the evening, nothing
 * pushed too early. The "why" never holds an amount of money.
 */
export interface NextStep {
  id: string;
  /** "Code for 60 minutes" is "Code": the minutes travel beside it. At most 28 characters, cut at a word. */
  title: string;
  /** The timer's length; 0 = no timer, you tick it off by holding the button. */
  minutes: number;
  /** At most 34 characters. */
  why: string;
}

type Slot = "morning" | "evening" | "any";

/** When in the day a task belongs, from its title. Anything unknown can be done at any time. */
export function slotOf(title: string): Slot {
  if (/\b(meditat\w*|pray\w*|gratitude|scripture|bible|gita|quran|worship)\b/i.test(title)) return "morning";
  if (/\bread(ing)?\b/i.test(title)) return "morning";
  if (/\b(reflect\w*|journal\w*|expenses?|budget|review)\b/i.test(title)) return "evening";
  return "any";
}

/** Lower comes first. Before 12: the morning things. From 19:00: the evening things. In between: nothing is held back but the evening wrap-up. */
function penalty(slot: Slot, hour: number): number {
  if (hour < 12) return slot === "morning" ? 0 : slot === "any" ? 1 : 2;
  if (hour < 19) return slot === "evening" ? 2 : 0;
  return slot === "evening" ? 0 : 1;
}

/** Tasks that bring money in or move it toward a goal: first when a money goal is behind. */
const INCOME = /\b(clients?|invoice|quote|freelance|gig|sell|sales?|outreach|job|income|earn|saving|savings|deposit|contribute)\b/i;

const PILLAR_NAME = { mental: "Mental", physical: "Physical", spiritual: "Spiritual", financial: "Financial" } as const;

function whyOf(t: LifeToday, task: LifeToday["tasks"][number]): string {
  const ds = t.deadlines ?? [];
  const behind = ds.find((d) => !d.reached && !d.onTrack);
  if (behind && /\b(saving|savings|deposit|contribute)\b/i.test(task.title)) return `${behind.tag} is behind: save today`.slice(0, 34);
  if (!t.score.winPillars[task.pillar]) return `Wins your ${PILLAR_NAME[task.pillar]} pillar`;
  const next = ds.find((d) => !d.reached);
  if (next) return (next.daysLeft < 0 ? `${next.short} is past due` : `${next.short} due in ${next.daysLeft} ${next.daysLeft === 1 ? "day" : "days"}`).slice(0, 34);
  return "One of today's commitments";
}

/** The name on the card: no "(if affordable)", no "for 60 minutes", at most 28 characters and never cut in the middle of a word. */
export function cardTitle(title: string): string {
  const t = title.replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+for\s+\d{1,3}\s*-?\s*min(ute)?s?\b.*$/i, "").replace(/\s+/g, " ").trim();
  if (t.length <= 28) return t;
  const cut = t.slice(0, 29);
  const at = cut.lastIndexOf(" ");
  return (at > 8 ? cut.slice(0, at) : t.slice(0, 28)).trim();
}

/** After this many days on the list without being finished, a task is offered as a small first part. */
export const POSTPONED = 3;
export const SMALL_START = 15;
const SHORT_NIGHT = 6 * 60;
export const shortNight = (sleepMinutes: number | null | undefined) => sleepMinutes != null && sleepMinutes < SHORT_NIGHT;

/** The timer for a task today: smaller when it keeps being postponed or after a short night, and never more than the time you said you have. */
export function fitMinutes(t: LifeToday, task: LifeToday["tasks"][number]): number {
  const full = timerMinutes(task);
  const c = t.companion;
  if (!full || !c) return full;
  const caps = [full];
  if ((c.tasks[task.id]?.misses ?? 0) >= POSTPONED) caps.push(SMALL_START);
  if (shortNight(c.sleepMinutes)) caps.push(25);
  if (c.time && c.time.left > 0) caps.push(Math.max(5, c.time.left));
  return Math.min(...caps);
}

const cut34 = (s: string) => (s.length <= 34 ? s : `${s.slice(0, 32).trimEnd()}..`);

/**
 * What you promised comes first and is never outranked by points: an open smaller step (from "I'm stuck"), then the
 * promise itself, with its next unfinished step as the why. The step names come from the promise's own plan.
 */
function followNext(t: LifeToday): NextStep | null {
  const f = t.follow;
  if (!f) return null;
  const byId = new Map(t.tasks.map((x) => [x.id, x]));
  const open = (id: string | null | undefined) => {
    const x = id ? byId.get(id) : undefined;
    return x && !x.done && !x.skipped ? x : undefined;
  };
  const step = open(f.openStep?.taskId);
  if (step) return { id: step.id, title: cardTitle(step.title) || step.title.slice(0, 28), minutes: timerMinutes(step), why: "A smaller step. Just start." };
  const p = open(f.promise?.taskId);
  if (!p) return null;
  const why = f.next ? `${f.done.length ? "Next" : "Start"}: ${f.next}` : "Steps done: finish it";
  return { id: p.id, title: cardTitle(p.title) || p.title.slice(0, 28), minutes: fitMinutes(t, p), why: cut34(why) };
}

export function nextStep(t: LifeToday): NextStep | null {
  if (t.focus || t.ask) return null; // a timer is going, or a question is waiting: nothing to add
  return chooseStep(t);
}

/** The same choice without the "nothing to add" cases, for a screen that shows the task under a question. */
export function chooseStep(t: LifeToday): NextStep | null {
  const promised = followNext(t);
  if (promised) return promised;
  const byId = new Map(t.tasks.map((x) => [x.id, x]));
  const candidates = t.path.steps
    .filter((s) => s.kind === "task")
    .map((s, order) => ({ task: byId.get(s.id), order }))
    .filter((c): c is { task: LifeToday["tasks"][number]; order: number } => Boolean(c.task) && !c.task!.done && !c.task!.skipped && !c.task!.autoOnly);
  if (!candidates.length) return null;
  const urgent = (title: string) => ((t.deadlines ?? []).some((d) => !d.reached && !d.onTrack) && INCOME.test(title) ? 0 : 1);
  const note = (id: string) => t.companion?.tasks[id];
  const mine = (id: string) => (note(id)?.goal ? 0 : 1);
  candidates.sort((a, b) => mine(a.task.id) - mine(b.task.id) || (mine(a.task.id) === 0 ? (note(b.task.id)?.own ?? 0) - (note(a.task.id)?.own ?? 0) : 0) || penalty(slotOf(a.task.title), t.time.hour) - penalty(slotOf(b.task.title), t.time.hour) || urgent(a.task.title) - urgent(b.task.title) || a.order - b.order);
  const task = candidates[0].task;
  return { id: task.id, title: cardTitle(task.title) || task.title.slice(0, 28), minutes: fitMinutes(t, task), why: note(task.id)?.goal ? "The next step for your main goal" : whyOf(t, task) };
}
