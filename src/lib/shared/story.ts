import { z } from "zod";
import type { Pillar } from "./pillars";
import { isValidDate } from "./time";

/**
 * "Your story": what the player has really done, day by day, read straight
 * from their records (won quests, workouts, weigh-ins, notes, money, trophies).
 * Nothing here is generated or estimated.
 */
export type StoryKind = "quest" | "workout" | "measurement" | "journal" | "saving" | "money" | "trophy" | "rest";

export interface StoryItem {
  /** Stable within a response, e.g. "quest:<uuid>". */
  id: string;
  kind: StoryKind;
  pillar: Pillar | null;
  icon: string;
  title: string;
  detail?: string;
  xp?: number;
  /** When it was recorded (ISO), if known. */
  at: string | null;
}

export interface StoryDay {
  date: string;
  /** Pillars with at least one won quest that day. */
  pillars: Pillar[];
  xp: number;
  fourWins: boolean;
  rest: boolean;
  items: StoryItem[];
}

export interface Story {
  /** Newest first; only days with something recorded. */
  days: StoryDay[];
  from: string;
  to: string;
  /** Pass as `before` to load the next (older) page, or null at the start of the record. */
  next: string | null;
}

export const STORY_MAX_DAYS = 31;

export const storyQuerySchema = z.object({
  before: z
    .string()
    .refine(isValidDate, "must be YYYY-MM-DD")
    .optional(),
  days: z.coerce.number().int().min(1).max(STORY_MAX_DAYS).default(14),
});

/** [one, many] for "1 quest" / "3 quests". */
export const STORY_KIND_LABEL: Record<StoryKind, readonly [string, string]> = {
  quest: ["quest", "quests"],
  workout: ["workout", "workouts"],
  measurement: ["weigh-in", "weigh-ins"],
  journal: ["note", "notes"],
  saving: ["savings move", "savings moves"],
  money: ["money entry", "money entries"],
  trophy: ["trophy", "trophies"],
  rest: ["rest day", "rest days"],
};

export function countLabel(kind: StoryKind, n: number) {
  return `${n} ${STORY_KIND_LABEL[kind][n === 1 ? 0 : 1]}`;
}

/** Headline numbers for a set of story days (computed on either side). */
export function storyTotals(days: StoryDay[]) {
  const count = (k: StoryKind) => days.reduce((a, d) => a + d.items.filter((i) => i.kind === k).length, 0);
  return {
    activeDays: days.filter((d) => d.items.some((i) => i.kind !== "rest")).length,
    fourWinsDays: days.filter((d) => d.fourWins).length,
    quests: count("quest"),
    workouts: count("workout"),
    notes: count("journal"),
    trophies: count("trophy"),
    xp: days.reduce((a, d) => a + d.xp, 0),
  };
}
