import { PILLARS, PILLAR_META, type Pillar } from "./pillars";
import { addDays, daysBetween, startOfWeek } from "./time";

/**
 * The weekly boss. Each week (Monday to Sunday) the boss is the pillar you
 * won least last week. Win that pillar on 4 of the 7 days to beat it; rest
 * days lower the bar instead of counting against you. Losing costs nothing,
 * and every beaten boss leaves a trophy at home. Everything is worked out
 * from recorded missions, so nothing extra is stored and nothing is invented.
 */

export const BOSS_WINS_NEEDED = 4;
/** Rest days can lower the bar, but never below this. */
export const BOSS_MIN_NEEDED = 2;

export const BOSSES: Record<Pillar, { name: string; taunt: string; trophy: string; defeat: string }> = {
  mental: {
    name: "The Fog of Distraction",
    taunt: "It feeds on endless scrolling and half-finished tasks.",
    trophy: "Lantern of Focus",
    defeat: "The fog lifts. Your mind is clear again.",
  },
  physical: {
    name: "The Couch Golem",
    taunt: "It grows heavier every day you sit still.",
    trophy: "Golem's Stone",
    defeat: "The golem crumbles. Your body is stronger for it.",
  },
  spiritual: {
    name: "The Restless Shadow",
    taunt: "It whispers that you are too busy to be still with God.",
    trophy: "Bell of Stillness",
    defeat: "The shadow fades in the quiet you made.",
  },
  financial: {
    name: "The Impulse Imp",
    taunt: "It lives behind every “buy now” button.",
    trophy: "Imp's Golden Coin",
    defeat: "The imp flees. Your money stays where you put it.",
  },
};

export interface BossDay {
  date: string;
  won: boolean;
  rest: boolean;
  /** After today. */
  future: boolean;
}

export interface BossTrophy {
  weekStart: string;
  pillar: Pillar;
  name: string;
}

export interface WeeklyBoss {
  pillar: Pillar;
  name: string;
  taunt: string;
  /** Why this pillar: from last week's recorded wins. */
  reason: string;
  weekStart: string;
  weekEnd: string;
  days: BossDay[];
  /** Days this week the boss pillar was won. */
  wins: number;
  restDays: number;
  needed: number;
  /** Wins still needed (the boss's health). */
  hp: number;
  beaten: boolean;
  /** Enough days are left to still win this week. */
  canStillWin: boolean;
  /** Days from today to Sunday, today included. */
  daysLeft: number;
  /** Bosses beaten in earlier weeks, newest first. */
  trophies: BossTrophy[];
}

export interface BossHistory {
  /** One row per pillar won on a day (from completed missions). */
  wins: { local_date: string; pillar: Pillar }[];
  /** Rest days; scope is "all" or a pillar. */
  rest: { local_date: string; scope: string }[];
}

/** A fixed Monday, so tie-breaks rotate week by week instead of always picking Mental. */
const ANCHOR_MONDAY = "2024-01-01";

function index(h: BossHistory) {
  const won = new Map<string, Set<Pillar>>();
  for (const r of h.wins) {
    const set = won.get(r.local_date) ?? new Set<Pillar>();
    set.add(r.pillar);
    won.set(r.local_date, set);
  }
  const rest = new Map<string, Set<string>>();
  for (const r of h.rest) {
    const set = rest.get(r.local_date) ?? new Set<string>();
    set.add(r.scope);
    rest.set(r.local_date, set);
  }
  return { won, rest };
}

type Index = ReturnType<typeof index>;

const week = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));

/** The boss for the week starting `weekStart`: last week's weakest pillar. */
function pickBoss(ix: Index, weekStart: string) {
  const last = week(addDays(weekStart, -7));
  const count = Object.fromEntries(PILLARS.map((p) => [p, last.filter((d) => ix.won.get(d)?.has(p)).length])) as Record<Pillar, number>;
  const rot = ((Math.floor(daysBetween(ANCHOR_MONDAY, weekStart) / 7) % 4) + 4) % 4;
  const order = [...PILLARS.slice(rot), ...PILLARS.slice(0, rot)];
  const low = Math.min(...PILLARS.map((p) => count[p]));
  const pillar = order.find((p) => count[p] === low)!;
  return { pillar, lastWeekWins: count[pillar], quietLastWeek: PILLARS.every((p) => count[p] === 0) };
}

function weekResult(ix: Index, weekStart: string, pillar: Pillar, today: string) {
  const days = week(weekStart).map<BossDay>((date) => ({
    date,
    won: Boolean(ix.won.get(date)?.has(pillar)),
    rest: Boolean(ix.rest.get(date)?.has("all") || ix.rest.get(date)?.has(pillar)),
    future: date > today,
  }));
  const wins = days.filter((d) => d.won).length;
  const restDays = days.filter((d) => d.rest && !d.won).length;
  const needed = Math.max(BOSS_MIN_NEEDED, BOSS_WINS_NEEDED - restDays);
  return { days, wins, restDays, needed };
}

export function weeklyBoss(h: BossHistory, today: string): WeeklyBoss {
  const ix = index(h);
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);
  const { pillar, lastWeekWins, quietLastWeek } = pickBoss(ix, weekStart);
  const { days, wins, restDays, needed } = weekResult(ix, weekStart, pillar, today);
  const open = days.filter((d) => d.date >= today && !d.won && !d.rest).length;
  const name = PILLAR_META[pillar].name;
  const reason = quietLastWeek
    ? `Last week was quiet, so ${name} steps up first.`
    : `${name} was won on ${lastWeekWins} day${lastWeekWins === 1 ? "" : "s"} last week, the fewest of the four.`;

  // Earlier weeks, from the first recorded win, each against its own boss.
  const trophies: BossTrophy[] = [];
  const first = h.wins.reduce<string | null>((m, r) => (!m || r.local_date < m ? r.local_date : m), null);
  if (first) {
    for (let ws = startOfWeek(first); ws < weekStart; ws = addDays(ws, 7)) {
      const b = pickBoss(ix, ws).pillar;
      const r = weekResult(ix, ws, b, today);
      if (r.wins >= r.needed) trophies.unshift({ weekStart: ws, pillar: b, name: BOSSES[b].trophy });
    }
  }

  return {
    pillar,
    name: BOSSES[pillar].name,
    taunt: BOSSES[pillar].taunt,
    reason,
    weekStart,
    weekEnd,
    days,
    wins,
    restDays,
    needed,
    hp: Math.max(0, needed - wins),
    beaten: wins >= needed,
    canStillWin: wins >= needed || wins + open >= needed,
    daysLeft: daysBetween(today, weekEnd) + 1,
    trophies,
  };
}

/** One plain line about the boss, for the AI's context and the connector. */
export function bossLine(b: WeeklyBoss): string {
  const pillar = PILLAR_META[b.pillar].name;
  const state = b.beaten
    ? "beaten this week"
    : b.canStillWin
      ? `${b.hp} more ${pillar} win${b.hp === 1 ? "" : "s"} needed, ${b.daysLeft} day${b.daysLeft === 1 ? "" : "s"} left`
      : "can't be beaten this week any more (no penalty; a new boss comes on Monday)";
  return `Weekly boss: ${b.name} (${pillar}). ${pillar} won on ${b.wins} of ${b.needed} needed days this week; ${state}. Trophies from earlier weeks: ${b.trophies.length}.`;
}
