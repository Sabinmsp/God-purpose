import { describe, expect, it } from "vitest";
import { TOWER_FLOORS, floorStatus } from "@/game/world/tower";
import type { GameState } from "@/lib/shared/types";

const quest = (pillar: string, status = "open") => ({ pillar, status, autoOnly: false });
function state(quests: ReturnType<typeof quest>[], won: string[] = [], rest = false) {
  return {
    now: { date: "2026-12-10" },
    today: { quests, rest: { all: rest, physical: rest } },
    week: [{ date: "2026-12-10", xp: 0, quests: 0, pillars: won, rest }],
    boss: { pillar: "physical", beaten: false, canStillWin: true },
  } as unknown as GameState;
}

describe("Four Wins Tower floors", () => {
  it("stacks the home on top, the four pillar rooms, and the lobby out to the village", () => {
    expect(TOWER_FLOORS).toEqual(["home", "temple", "arena", "sanctuary", "bank", "village"]);
  });

  it("shows each floor's day from the record: missions left, the boss, a win", () => {
    const s = state([quest("mental"), quest("mental"), quest("physical"), quest("spiritual", "done")], ["spiritual"]);
    expect(floorStatus(s, "temple")).toEqual({ text: "2 TO DO", mark: "quest" });
    expect(floorStatus(s, "arena")).toEqual({ text: "BOSS - 1 TO DO", mark: "quest-boss" });
    expect(floorStatus(s, "sanctuary")).toEqual({ text: "WON TODAY", mark: "quest-done" });
    expect(floorStatus(s, "bank")).toEqual({ text: "ALL CLEAR", mark: null });
    expect(floorStatus(s, "home")).toEqual({ text: "1/4 WINS TODAY", mark: null });
    expect(floorStatus(s, "village").text).toBe("WAY OUT");
  });

  it("calls a rest day a rest day", () => {
    expect(floorStatus(state([quest("financial")], [], true), "bank")).toEqual({ text: "REST DAY", mark: null });
  });
});
