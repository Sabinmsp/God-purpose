import { describe, expect, it } from "vitest";
import { BOSSES, bossLine, weeklyBoss, type BossHistory } from "@/lib/shared/boss";
import type { Pillar } from "@/lib/shared/pillars";

// 2026-12-07 is a Monday.
const MON = "2026-12-07";
const d = (n: number) => {
  const x = new Date(`${MON}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const wins = (pairs: [number, Pillar[]][]) => pairs.flatMap(([day, ps]) => ps.map((pillar) => ({ local_date: d(day), pillar })));
const ALL: Pillar[] = ["mental", "physical", "spiritual", "financial"];

describe("weekly boss", () => {
  it("is last week's weakest pillar and runs Monday to Sunday", () => {
    // Last week: everything won daily except Spiritual, won once.
    const h: BossHistory = { wins: wins([...[-7, -6, -5, -4, -3, -2, -1].map((n) => [n, ["mental", "physical", "financial"]] as [number, Pillar[]]), [-3, ["spiritual"]]]), rest: [] };
    const b = weeklyBoss(h, d(2));
    expect(b.pillar).toBe("spiritual");
    expect(b.name).toBe(BOSSES.spiritual.name);
    expect(b.weekStart).toBe(MON);
    expect(b.weekEnd).toBe(d(6));
    expect(b.reason).toContain("Spiritual was won on 1 day last week");
    expect(b.days).toHaveLength(7);
    expect(b.daysLeft).toBe(5);
  });

  it("is beaten by winning its pillar on 4 of the 7 days", () => {
    const base = wins([[-1, ["mental", "physical", "financial"]]]); // Spiritual weakest last week
    const three = weeklyBoss({ wins: [...base, ...wins([[0, ["spiritual"]], [1, ["spiritual"]], [2, ["spiritual"]]])], rest: [] }, d(2));
    expect(three.pillar).toBe("spiritual");
    expect(three.wins).toBe(3);
    expect(three.hp).toBe(1);
    expect(three.beaten).toBe(false);
    const four = weeklyBoss({ wins: [...base, ...wins([[0, ["spiritual"]], [1, ["spiritual"]], [2, ["spiritual"]], [3, ["spiritual"]]])], rest: [] }, d(3));
    expect(four.beaten).toBe(true);
    expect(four.hp).toBe(0);
    // Other pillars don't hurt the boss.
    const other = weeklyBoss({ wins: [...base, ...wins([[0, ALL.filter((p) => p !== "spiritual")]])], rest: [] }, d(0));
    expect(other.wins).toBe(0);
  });

  it("rest days lower the bar instead of counting against you", () => {
    const base = wins([[-1, ["mental", "physical", "financial"]]]);
    const b = weeklyBoss({ wins: base, rest: [{ local_date: d(0), scope: "all" }, { local_date: d(1), scope: "spiritual" }, { local_date: d(2), scope: "physical" }] }, d(3));
    expect(b.restDays).toBe(2);
    expect(b.needed).toBe(2);
    const many = weeklyBoss({ wins: base, rest: [0, 1, 2, 3, 4].map((n) => ({ local_date: d(n), scope: "all" })) }, d(5));
    expect(many.needed).toBe(2);
  });

  it("says plainly when it can't be beaten any more, with no penalty", () => {
    const b = weeklyBoss({ wins: wins([[-1, ["mental", "physical", "financial"]]]), rest: [] }, d(5));
    expect(b.canStillWin).toBe(false);
    expect(bossLine(b)).toContain("no penalty");
  });

  it("a quiet last week still gets a boss, and ties rotate week to week", () => {
    const first = weeklyBoss({ wins: [], rest: [] }, d(0));
    const next = weeklyBoss({ wins: [], rest: [] }, d(7));
    expect(first.reason).toContain("Last week was quiet");
    expect(first.pillar).not.toBe(next.pillar);
    expect(first.trophies).toEqual([]);
  });

  it("each beaten week leaves a trophy, newest first", () => {
    // Week -2: weakest last week (quiet) is the rotation's pick; win everything 4 days so any boss falls.
    const h: BossHistory = { wins: wins([-14, -13, -12, -11].map((n) => [n, ALL] as [number, Pillar[]])), rest: [] };
    const b = weeklyBoss(h, d(1));
    expect(b.trophies).toHaveLength(1);
    expect(b.trophies[0].weekStart).toBe(d(-14));
    expect(b.trophies[0].name).toBe(BOSSES[b.trophies[0].pillar].trophy);
  });
});
