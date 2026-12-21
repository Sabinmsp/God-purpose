import { PILLARS, PILLAR_META, type Pillar } from "./pillars";
import type { DayProgress, GameState } from "./types";

export interface WeeklyReview {
  /** Seven days ending today, oldest first. */
  days: DayProgress[];
  activeDays: number;
  restDays: number;
  fourWinsDays: number;
  quests: number;
  xp: number;
  /** Days each pillar was won this week. */
  pillarWins: Record<Pillar, number>;
  best: DayProgress | null;
  workouts: number;
  streak: number;
  /** The pillar with the fewest wins this week (ties go to the first in the usual order). */
  focus: Pillar;
  headline: string;
  /** Plain observations, each built from recorded progress only. */
  notes: string[];
}

type ReviewState = Pick<GameState, "week" | "stats" | "body">;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A look back at the last seven days. Everything here is counted from what was
 * actually recorded; nothing is estimated or invented, and a quiet week is
 * described as quiet rather than padded out.
 */
export function weeklyReview(s: ReviewState): WeeklyReview {
  const days = s.week.slice(-7);
  const pillarWins = Object.fromEntries(PILLARS.map((p) => [p, days.filter((d) => d.pillars.includes(p)).length])) as Record<Pillar, number>;
  const activeDays = days.filter((d) => d.quests > 0).length;
  const restDays = days.filter((d) => d.rest).length;
  const fourWinsDays = days.filter((d) => PILLARS.every((p) => d.pillars.includes(p))).length;
  const quests = days.reduce((n, d) => n + d.quests, 0);
  const xp = days.reduce((n, d) => n + d.xp, 0);
  const best = days.reduce<DayProgress | null>((b, d) => (d.xp > 0 && (!b || d.xp > b.xp) ? d : b), null);
  const focus = PILLARS.reduce((low, p) => (pillarWins[p] < pillarWins[low] ? p : low), PILLARS[0]);

  const notes: string[] = [];
  if (activeDays === 0) {
    notes.push("No quests were completed this week. A fresh week starts whenever you log your next win.");
  } else {
    notes.push(`You showed up on ${plural(activeDays, "day")} and completed ${plural(quests, "quest")} for ${xp} XP.`);
    if (fourWinsDays) notes.push(`${plural(fourWinsDays, "day")} with all four pillars won.`);
    const strongest = PILLARS.filter((p) => pillarWins[p] === Math.max(...PILLARS.map((q) => pillarWins[q])) && pillarWins[p] > 0);
    if (strongest.length === 1) notes.push(`Strongest pillar: ${PILLAR_META[strongest[0]].name}, won on ${plural(pillarWins[strongest[0]], "day")}.`);
    if (best) notes.push(`Best day: ${best.date} with ${best.xp} XP.`);
  }
  if (s.body.workoutsThisWeek) notes.push(`${plural(s.body.workoutsThisWeek, "workout")} logged.`);
  if (restDays) notes.push(`${plural(restDays, "rest day")} taken. Rest never breaks your streak.`);
  if (s.stats.streak.current > 0) notes.push(`Current streak: ${plural(s.stats.streak.current, "day")}.`);

  const headline = activeDays === 0 ? "A quiet week" : fourWinsDays >= 3 ? "A big week" : activeDays >= 5 ? "A steady week" : "A week with some wins";
  return { days, activeDays, restDays, fourWinsDays, quests, xp, pillarWins, best, workouts: s.body.workoutsThisWeek, streak: s.stats.streak.current, focus, headline, notes };
}
