import type { Pillar } from "./pillars";
import type { GameState } from "./types";

export type QuestMarker = "quest" | "quest-boss" | "quest-done";

/**
 * The marker floating over a pillar's building, read from today's record:
 * a ✓ once the pillar is won today, a red "!" where this week's boss can
 * still be hit, a gold "!" while missions are open, and nothing on a rest day.
 */
export function questMarker(s: Pick<GameState, "now" | "today" | "week" | "boss">, p: Pillar): QuestMarker | null {
  const won = s.week.find((d) => d.date === s.now.date)?.pillars.includes(p) ?? s.today.quests.some((q) => q.pillar === p && q.status === "done");
  if (won) return "quest-done";
  if (s.today.rest.all || (p === "physical" && s.today.rest.physical)) return null;
  const open = s.today.quests.some((q) => q.pillar === p && q.status === "open" && !q.autoOnly);
  if (!open) return null;
  return s.boss.pillar === p && !s.boss.beaten && s.boss.canStillWin ? "quest-boss" : "quest";
}
