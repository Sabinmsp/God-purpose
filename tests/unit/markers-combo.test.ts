import { describe, expect, it } from "vitest";
import { COMBO_WINDOW_MS, comboTitle, nextCombo } from "@/client/combo";
import { questMarker } from "@/lib/shared/markers";
import type { GameState } from "@/lib/shared/types";

type S = Parameters<typeof questMarker>[0];
const quest = (pillar: string, status = "open", autoOnly = false) => ({ pillar, status, autoOnly }) as unknown as GameState["today"]["quests"][number];
function state(over: { quests?: ReturnType<typeof quest>[]; won?: string[]; rest?: { all: boolean; physical: boolean }; boss?: Partial<GameState["boss"]> } = {}): S {
  return {
    now: { date: "2026-12-09" } as GameState["now"],
    today: { quests: over.quests ?? [], rest: over.rest ?? { all: false, physical: false } } as unknown as GameState["today"],
    week: [{ date: "2026-12-09", xp: 0, quests: 0, pillars: (over.won ?? []) as never, rest: false }],
    boss: { pillar: "physical", beaten: false, canStillWin: true, ...over.boss } as GameState["boss"],
  };
}

describe("quest markers over the buildings", () => {
  it("shows a gold ! while missions are open, and red where the boss can be hit", () => {
    const s = state({ quests: [quest("mental"), quest("physical")] });
    expect(questMarker(s, "mental")).toBe("quest");
    expect(questMarker(s, "physical")).toBe("quest-boss");
    expect(questMarker(s, "spiritual")).toBeNull();
  });

  it("turns into a ✓ once the pillar is won today", () => {
    expect(questMarker(state({ quests: [quest("mental", "done"), quest("mental")], won: ["mental"] }), "mental")).toBe("quest-done");
  });

  it("goes quiet on rest days, for auto-only missions, and once the boss is beaten", () => {
    expect(questMarker(state({ quests: [quest("mental")], rest: { all: true, physical: true } }), "mental")).toBeNull();
    expect(questMarker(state({ quests: [quest("physical")], rest: { all: false, physical: true } }), "physical")).toBeNull();
    expect(questMarker(state({ quests: [quest("mental", "open", true)] }), "mental")).toBeNull();
    expect(questMarker(state({ quests: [quest("physical")], boss: { beaten: true } }), "physical")).toBe("quest");
  });
});

describe("mission combo", () => {
  it("counts missions ticked close together and resets after a pause", () => {
    let c = nextCombo(null, 1, 0);
    expect(c.count).toBe(1);
    c = nextCombo(c, 1, 60_000);
    expect(c.count).toBe(2);
    c = nextCombo(c, 2, 120_000);
    expect(c.count).toBe(4);
    c = nextCombo(c, 1, 120_000 + COMBO_WINDOW_MS + 1);
    expect(c.count).toBe(1);
  });

  it("ignores results with no completed mission", () => {
    const c = { count: 3, at: 10 };
    expect(nextCombo(c, 0, 20)).toBe(c);
  });

  it("gets louder as it grows", () => {
    expect([2, 4, 6, 8].map(comboTitle)).toEqual(["NICE!", "GREAT!", "ON FIRE!", "UNSTOPPABLE!"]);
  });
});
