/**
 * The accountability coach: how much focused work you have done today against your daily goal, whether you are
 * behind the pace the goal needs, and ONE short, specific sentence for the board. Pure rules, no AI, never an amount
 * of money.
 *
 * "Focused" means your own timers (a running one counts as it goes): time you chose to focus on one task.
 */
export interface CoachIn {
  /** Local clock. */
  hour: number;
  minute: number;
  /** Focused minutes so far today, a running timer included. */
  doneMinutes: number;
  /** The daily goal in minutes (8 hours = 480). */
  goalMinutes: number;
  /** A timer is running (not paused). */
  running: boolean;
  /** Seconds left on the running timer. */
  remainingSeconds: number;
  /** A "Done?" question is waiting. */
  asking: boolean;
  /** Minutes since your last completed focus session ended today, or null when there was none. */
  sinceSessionMinutes: number | null;
  /** The one task to start now (title as shown on the card), or null. */
  nextTitle: string | null;
  /** How many tasks are still open. */
  openTasks: number;
  /** A money goal is behind: "tuition" comes first, "other" for any other, null when none is behind. */
  behindMoney?: "tuition" | "other" | null;
}

export interface CoachOut {
  doneMinutes: number;
  goalMinutes: number;
  /** Minutes behind the pace of the day, only when it is worth saying (at least 30), else 0. */
  behindMinutes: number;
  /** At most 34 characters. */
  say: string;
  /** A recovery plan from the time you have left today, only while you are behind (at most 34 characters); else null. */
  plan: string | null;
}

/** Your working day: the goal is spread evenly over these hours. */
export const DAY_START = 8 * 60;
export const DAY_END = 20 * 60;
export const WORK_GOAL_MINUTES = 8 * 60;

/** 75 -> "1h 15m", 120 -> "2h", 45 -> "45m". */
export function hm(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60), r = m % 60;
  return h === 0 ? `${r}m` : r === 0 ? `${h}h` : `${h}h ${r}m`;
}

/** How many focused minutes the goal asks for by this time of day. */
export function expectedMinutes(hour: number, minute: number, goal: number): number {
  const now = hour * 60 + minute;
  return Math.round(goal * Math.min(1, Math.max(0, (now - DAY_START) / (DAY_END - DAY_START))));
}

export function coach(i: CoachIn): CoachOut {
  const now = i.hour * 60 + i.minute;
  const done = Math.max(0, Math.floor(i.doneMinutes));
  const left = Math.max(0, i.goalMinutes - done);
  const behind = Math.max(0, expectedMinutes(i.hour, i.minute, i.goalMinutes) - done);
  const behindMinutes = behind >= 30 ? behind : 0;
  const base = { doneMinutes: done, goalMinutes: i.goalMinutes, behindMinutes };
  const goalH = hm(i.goalMinutes);

  let say: string;
  if (i.running) say = i.remainingSeconds <= 300 ? "Almost there. Finish strong." : "Stay with it. Phone away.";
  else if (i.asking) say = "Did you finish it?";
  else if (done >= i.goalMinutes) say = `${goalH} done. Rest well.`;
  else if (i.sinceSessionMinutes !== null && i.sinceSessionMinutes < 10) say = "Great work. Take a 5 min break.";
  else if (now >= 21 * 60) say = "Wind down. Plan tomorrow.";
  else if (now < DAY_START) say = `${hm(left)} to go. Start at 8.`;
  else if (behindMinutes > 0) say = `You're ${hm(behindMinutes)} behind. Start now.`;
  else if (i.nextTitle === null && i.openTasks === 0) say = `${hm(left)} to go. Add a task.`;
  else if (i.behindMoney && Math.floor(now / 30) % 3 === 2) say = incomeLine(i.behindMoney, i.hour);
  else say = done === 0 ? `${hm(left)} to go. Let's start.` : `${hm(left)} to go. One more session.`;
  return { ...base, say: say.slice(0, 34), plan: behindMinutes > 0 && !i.running && !i.asking ? recoveryPlan(now, done, i.goalMinutes) : null };
}

/** Practical things that bring money in. Generic on purpose: no names, no amounts. Tuition comes first. */
const INCOME = ["Message 1 client today.", "Send 1 invoice or quote.", "Apply for 1 paid gig.", "Ask 1 person for paid work."];
export function incomeLine(kind: "tuition" | "other", hour: number): string {
  const task = INCOME[hour % INCOME.length];
  return kind === "tuition" ? `Tuition first. ${task}`.slice(0, 34) : `Earn more. ${task}`.slice(0, 34);
}

export const SESSION_MIN = 50;
export const BREAK_MIN = 10;

/**
 * What to do with the time that is left today to catch up: sessions of 50 minutes with 10-minute breaks. When the
 * whole goal no longer fits before the day ends, say what does fit instead of pretending.
 */
export function recoveryPlan(now: number, doneMinutes: number, goalMinutes: number): string | null {
  const need = goalMinutes - doneMinutes;
  if (need <= 0) return null;
  const left = Math.max(0, DAY_END - Math.max(now, DAY_START));
  const sessions = Math.ceil(need / SESSION_MIN);
  const timeNeeded = sessions * SESSION_MIN + (sessions - 1) * BREAK_MIN;
  if (timeNeeded <= left) return `${sessions} x ${SESSION_MIN}m, ${BREAK_MIN}m breaks. Go.`;
  const fit = Math.floor((left + BREAK_MIN) / (SESSION_MIN + BREAK_MIN));
  if (fit <= 0) return "Rest now. Fresh start at 8.";
  return `Only ${hm(fit * SESSION_MIN)} fits. Do ${fit} x ${SESSION_MIN}m.`.slice(0, 34);
}
