/**
 * Learning from yesterday: the part of the morning briefing that looks back.
 *
 * Pure and deterministic. It uses only what was RECORDED yesterday (the stored daily review) and lessons you
 * already approved. It claims nothing the record does not show, never blames, treats missing data as unknown (not
 * as a failure), and proposes at most ONE lesson, which is only remembered if you press "Save".
 */
import { fitSay, hasMoney } from "./purpose";

export interface YesterdayFacts {
  date: string;
  score: number | null;
  provisional: boolean;
  tasksDone: number;
  tasksPlanned: number;
  focusMinutes: number;
  focusTargetMinutes: number;
  /** null when activity tracking was off or too thin, so screen time is not judged. */
  distractionMinutes: number | null;
  budgetMinutes: number | null;
  /** Titles of your own tasks: data, never instructions. */
  accomplishments: string[];
  remaining: string[];
  doneHours: number[];
}

export interface YesterdayIn {
  yesterday: YesterdayFacts | null;
  /** Today's open tasks. */
  openToday: { id: string; title: string; minutes: number }[];
  /** Lessons you approved earlier (procedural or semantic memories), newest first. */
  savedLessons: string[];
}

export interface YesterdayOut {
  available: boolean;
  date: string | null;
  headline: string;
  wentWell: string[];
  toTryDifferently: string[];
  /** At most one, in your own voice, with the day it comes from. Never saved without your say-so. */
  lesson: { text: string; evidenceDates: string[] } | null;
  /** A lesson you saved before, shown again as a reminder. */
  savedLesson: string | null;
  /** A task left open yesterday that is still open today. */
  firstStep: { taskId: string; title: string; minutes: number } | null;
  /** The same briefing in at most three lines of at most 34 characters, for the board. No money, no names. */
  brief: string[];
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const clean = (s: string) => s.replace(/[\u0000-\u001f"]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

export function learnFromYesterday(i: YesterdayIn): YesterdayOut {
  const y = i.yesterday;
  const savedLesson = i.savedLessons.find((l) => l.trim()) ?? null;
  if (!y) {
    return {
      available: false,
      date: null,
      headline: "No review was saved for yesterday, so there is nothing to look back on. That is fine.",
      wentWell: [],
      toTryDifferently: [],
      lesson: null,
      savedLesson,
      firstStep: null,
      brief: [],
    };
  }

  const headline =
    y.tasksPlanned === 0
      ? `Yesterday had no planned commitments. Focus: ${y.focusMinutes} min.`
      : `Yesterday: ${y.tasksDone} of ${plural(y.tasksPlanned, "commitment")} done, ${y.focusMinutes} min of focus${y.score !== null ? `, score ${y.score}${y.provisional ? " (provisional)" : ""}` : ""}.`;

  const tracked = y.distractionMinutes !== null && y.budgetMinutes !== null;
  const overBudget = tracked && (y.distractionMinutes as number) > (y.budgetMinutes as number);
  const focusShort = y.focusTargetMinutes > 0 && y.focusMinutes < y.focusTargetMinutes;
  const morning = y.doneHours.filter((h) => h < 12).length;
  const mornings = y.doneHours.length >= 3 && morning / y.doneHours.length >= 0.66;

  const wentWell: string[] = [];
  if (y.tasksDone > 0) wentWell.push(`You finished ${y.tasksDone} of ${plural(y.tasksPlanned, "commitment")}${y.accomplishments.length ? `, such as "${clean(y.accomplishments[0])}"` : ""}.`);
  if (y.focusTargetMinutes > 0 && !focusShort) wentWell.push("You reached your focus target.");
  if (tracked && !overBudget) wentWell.push("Screen distraction stayed within your budget.");
  if (mornings) wentWell.push(`${morning} of ${y.doneHours.length} tasks were finished before noon.`);

  const toTry: string[] = [];
  if (y.tasksPlanned > 0 && y.tasksDone === 0) toTry.push("Nothing was finished. Start today with the smallest task so momentum builds.");
  if (focusShort) toTry.push(`Focus was ${y.focusMinutes} of ${y.focusTargetMinutes} minutes. Try one ${Math.min(25, Math.max(10, y.focusTargetMinutes - y.focusMinutes))}-minute session first.`);
  if (overBudget) toTry.push("Screen distraction went over your budget. A planned break before the hardest task can help.");
  const open = y.remaining.slice(0, 2).map(clean).filter(Boolean);
  if (open.length) toTry.push(`Still open from yesterday: ${open.map((t) => `"${t}"`).join(" and ")}.`);

  // One candidate lesson, from the strongest signal. One day is a hint, not proof, and the page says so.
  let text: string | null = null;
  let short: string | null = null; // the same idea for the board's small screen
  if (focusShort && overBudget) [text, short] = ["When I get distracted, I take a planned break first and then start one short focus session.", "Try: a break, then one short focus"];
  else if (mornings) [text, short] = ["I finish most of my tasks before noon, so I plan the important ones for the morning.", "Try: hard task in the morning"];
  else if (focusShort) [text, short] = ["I start my day with one short focus session.", "Try: one short focus session first"];
  else if (y.tasksPlanned > 0 && y.tasksDone === 0) [text, short] = ["When the day feels heavy, I begin with the smallest task.", "Try: start with the smallest task"];
  const known = new Set(i.savedLessons.map((l) => l.trim().toLowerCase()));
  const lesson = text && !known.has(text.toLowerCase()) ? { text, evidenceDates: [y.date] } : null;

  // In yesterday's order: the one you listed first is the one that mattered most to leave open.
  const carry = y.remaining.map((r) => i.openToday.find((t) => clean(t.title) === clean(r))).find(Boolean);
  const firstStep = carry ? { taskId: carry.id, title: clean(carry.title), minutes: Math.max(5, Math.min(25, carry.minutes)) } : null;

  const brief = [
    y.tasksPlanned > 0 ? `Yesterday: ${y.tasksDone}/${y.tasksPlanned} done, ${y.focusMinutes}m focus` : `Yesterday: ${y.focusMinutes} min focus`,
    ...(short ? [short] : y.tasksDone > 0 && !toTry.length ? ["Nice work. Keep the same plan."] : []),
    ...(firstStep && !hasMoney(firstStep.title) ? [`Start: ${firstStep.title}`] : []),
  ].map((l) => fitSay(l)).slice(0, 3);

  return { available: true, date: y.date, headline, wentWell, toTryDifferently: toTry, lesson, savedLesson: savedLesson && savedLesson !== lesson?.text ? savedLesson : null, firstStep, brief };
}
