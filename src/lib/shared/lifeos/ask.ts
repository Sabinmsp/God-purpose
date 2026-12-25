import { timerMinutes, type ScoreTask } from "./score";

/**
 * The "Done?" question. When your timers have given a task its full time, the app asks whether it is finished.
 * It only asks: a finished timer is not proof, so nothing is ever ticked without your "yes".
 */
export interface AskView {
  taskId: string;
  title: string;
  /** Minutes your timers ran on this task today. */
  minutes: number;
}

/** How long today's ended timers ran on one task. */
export interface TaskTime {
  taskId: string;
  seconds: number;
}

/**
 * The one question to show now, or null. `times` holds the tasks with a timer you have not answered for, newest first.
 * Two shorter timers add up. Food, logging and self-ticking tasks are never asked about: no timer can finish them.
 */
export function nextAsk(tasks: (ScoreTask & { skipped: boolean })[], times: TaskTime[]): AskView | null {
  for (const { taskId, seconds } of times) {
    const t = tasks.find((x) => x.id === taskId);
    if (!t || t.done || t.skipped || t.autoOnly) continue;
    const full = timerMinutes(t) * 60;
    if (full > 0 && seconds >= full) return { taskId, title: t.title, minutes: Math.floor(seconds / 60) };
  }
  return null;
}

/**
 * "Code for 60 minutes" is just "Code" on the board, which shows the real minutes beside it.
 * The board keeps 25 characters; a longer name is cut at a word, never in the middle of one.
 */
export function askTitle(title: string): string {
  const t = title.replace(/\s+for\s+\d{1,3}\s*-?\s*min(ute)?s?\b.*$/i, "").trim();
  if (t.length <= 25) return t;
  const at = t.slice(0, 26).lastIndexOf(" ");
  return (at > 12 ? t.slice(0, at) : t.slice(0, 25)).trim();
}
