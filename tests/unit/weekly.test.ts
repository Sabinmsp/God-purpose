import { describe, expect, it } from "vitest";
import type { Pillar } from "@/lib/shared/pillars";
import { weeklyReview } from "@/lib/shared/weekly";

const day = (date: string, pillars: Pillar[], rest = false) => ({ date, xp: pillars.length * 20, quests: pillars.length, pillars, rest });
const state = (week: ReturnType<typeof day>[], workouts = 0, streak = 0) =>
  ({ week, stats: { streak: { current: streak } }, body: { workoutsThisWeek: workouts } }) as unknown as Parameters<typeof weeklyReview>[0];

describe("weekly review", () => {
  it("counts only what was recorded", () => {
    const all: Pillar[] = ["mental", "physical", "spiritual", "financial"];
    const r = weeklyReview(
      state([day("2026-11-10", all), day("2026-11-11", ["mental"]), day("2026-11-12", []), day("2026-11-13", ["mental", "physical"], false)], 2, 4),
    );
    expect(r.activeDays).toBe(3);
    expect(r.quests).toBe(7);
    expect(r.xp).toBe(140);
    expect(r.fourWinsDays).toBe(1);
    expect(r.pillarWins.mental).toBe(3);
    expect(r.best?.date).toBe("2026-11-10");
    expect(r.notes.join(" ")).toContain("Strongest pillar: Mental");
    expect(r.notes.join(" ")).toContain("2 workouts logged");
  });

  it("calls an empty week quiet and points at the pillar with the fewest wins", () => {
    const r = weeklyReview(state([day("2026-11-10", []), day("2026-11-11", ["physical"])]));
    expect(weeklyReview(state([day("2026-11-10", [])])).headline).toBe("A quiet week");
    expect(weeklyReview(state([day("2026-11-10", [])])).notes[0]).toContain("No quests were completed");
    expect(r.focus).toBe("mental");
    expect(r.best?.date).toBe("2026-11-11");
  });

  it("only looks at the last seven days", () => {
    const week = Array.from({ length: 10 }, (_, i) => day(`2026-11-${String(i + 1).padStart(2, "0")}`, ["mental"]));
    expect(weeklyReview(state(week)).days).toHaveLength(7);
  });
});
