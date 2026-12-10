import { questMarker, type QuestMarker } from "@/lib/shared/markers";
import { PILLARS, type Pillar } from "@/lib/shared/pillars";
import type { GameState } from "@/lib/shared/types";
import { INTERIOR_SCENES, type InteriorScene } from "../bridge";
import { PILLAR_BUILDING } from "./growth";

export const TOWER_NAMES: Record<InteriorScene, string> = {
  home: "Home",
  temple: "Mind Temple",
  arena: "Strength Arena",
  sanctuary: "Spirit Sanctuary",
  bank: "Wealth Bank",
};

/** Floors of the Four Wins Tower from the top down; the lobby at the bottom leads out to the village. */
export const TOWER_FLOORS = [...INTERIOR_SCENES, "village"] as const;
export type TowerFloor = (typeof TOWER_FLOORS)[number];

/** The pillar each room belongs to (the home belongs to all four). */
export const ROOM_PILLAR: Partial<Record<InteriorScene, Pillar>> = Object.fromEntries(PILLARS.map((p) => [PILLAR_BUILDING[p], p]));

/** One line per floor, from today's record: what's left, a win, or the boss. */
export function floorStatus(state: GameState, floor: TowerFloor): { text: string; mark: QuestMarker | null } {
  if (floor === "village") return { text: "WAY OUT", mark: null };
  if (floor === "home") {
    const won = PILLARS.filter((p) => state.today.quests.some((q) => q.pillar === p && q.status === "done")).length;
    return { text: `${won}/4 WINS TODAY`, mark: won === 4 ? "quest-done" : null };
  }
  const p = ROOM_PILLAR[floor]!;
  const mark = questMarker(state, p);
  if (mark === "quest-done") return { text: "WON TODAY", mark };
  const left = state.today.quests.filter((q) => q.pillar === p && q.status === "open" && !q.autoOnly).length;
  if (mark === "quest-boss") return { text: `BOSS - ${left} TO DO`, mark };
  if (mark === "quest") return { text: `${left} TO DO`, mark };
  return { text: state.today.rest.all ? "REST DAY" : "ALL CLEAR", mark: null };
}
