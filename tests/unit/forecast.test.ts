import { describe, expect, it } from "vitest";
import { basisText, forecast, forecastLines, habitText, patternText, type ForecastInput } from "@/lib/shared/forecast";
import { addDays } from "@/lib/shared/time";
import type { WellbeingView } from "@/lib/shared/wellbeing";

const T = "2026-12-23";
const d = (n: number) => addDays(T, n);
const check = (date: string, v: Partial<WellbeingView>): WellbeingView => ({ date, sleepMinutes: null, energy: null, mood: null, focus: null, distractionMinutes: null, steps: null, screenMinutes: null, ...v });
const run = (i: Partial<ForecastInput>) => forecast({ today: T, active: [], rest: [], checkins: [], vaults: [], ...i });
const span = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("daily chance", () => {
  it("says nothing with no record or only a few days", () => {
    expect(run({})).toMatchObject({ chance: null, basis: null, patterns: [], phoneDays: 0, averages: [] });
    expect(run({ active: [d(-3)] }).chance).toBeNull();
  });

  it("counts recent days and never reads as 0% or 100%", () => {
    const always = run({ active: span(-10, -1).map(d) });
    expect(always.basis).toEqual({ kind: "recent", wins: 10, days: 10 });
    expect(always.chance).toBe(90);
    const once = run({ active: [d(-14)] });
    expect(once.basis).toMatchObject({ wins: 1, days: 14 });
    expect(once.chance).toBe(15);
  });

  it("does not count days before the first win, or rest days, as misses", () => {
    expect(run({ active: [d(-8)] }).basis).toMatchObject({ days: 8 });
    expect(run({ active: [d(-10), d(-1)], rest: [d(-5), d(-4)] }).basis).toMatchObject({ wins: 2, days: 8 });
  });

  it("knows when today is already won, and leaves today out of the record", () => {
    const f = run({ active: [d(-8), T] });
    expect(f.wonToday).toBe(true);
    expect(f.basis).toMatchObject({ wins: 1, days: 8 });
  });

  it("uses what usually happens after a quiet day once that differs clearly", () => {
    // Two solid runs with a long quiet stretch after each.
    const f = run({ active: [...span(-30, -24), ...span(-14, -8)].map(d) });
    const p = f.patterns.find((x) => x.key === "yesterday")!;
    expect(p).toMatchObject({ high: { wins: 12, days: 14 }, low: { wins: 1, days: 15 }, todaySide: "low" });
    expect(f.basis).toMatchObject({ kind: "yesterday", side: "low", wins: 1, days: 15 });
    expect(f.chance).toBe(10);
    expect(basisText(f.basis!)).toBe("You won 1 of 15 times the day after a quiet day.");
  });
});

describe("phone patterns", () => {
  // Low screen time the day before → a win; high → none. Alternating pairs keep "yesterday" from explaining it.
  const low = (n: number) => Math.floor((n + 40) / 2) % 2 === 0;
  const checkins = span(-29, -1).map((n) => check(d(n), { screenMinutes: low(n) ? 120 : 360 }));
  const active = span(-28, -1).filter((n) => low(n - 1)).map(d);

  it("finds a clear one, applies it to today and turns it into a habit", () => {
    const f = run({ active, checkins });
    const p = f.patterns.find((x) => x.key === "screenMinutes")!;
    expect(p.low.wins).toBe(p.low.days);
    expect(p.high.wins).toBe(0);
    expect(p.low.days + p.high.days).toBeLessThanOrEqual(30);
    expect(f.patterns[0].key).toBe("screenMinutes");
    expect(f.basis).toMatchObject({ kind: "screenMinutes", side: low(-1) ? "low" : "high" });
    expect(patternText(p)).toMatch(/^You won \d+ of \d+ times after a day under \d+h.* of screen time, and 0 of \d+ times after a day with/);
    expect(habitText(f.patterns)).toMatch(/^Keep screen time under \d+h/);
  });

  it("waits for 14 phone days", () => {
    const f = run({ active, checkins: checkins.slice(-13) });
    expect(f.phoneDays).toBe(13);
    expect(f.patterns.some((p) => p.key === "screenMinutes")).toBe(false);
  });

  it("ignores a weak difference and never treats a blank as zero", () => {
    const flat = run({ active: span(-28, -1).filter((n) => n % 2 === 0).map(d), checkins: span(-29, -1).map((n) => check(d(n), { steps: 5000 })) });
    expect(flat.patterns.some((p) => p.key === "steps")).toBe(false);
    expect(flat.averages).toEqual([{ field: "steps", value: 5000, days: 29 }]);
  });

  it("never advises an unhealthy direction", () => {
    const p = { key: "sleepMinutes" as const, threshold: 420, high: { wins: 1, days: 10 }, low: { wins: 9, days: 10 }, todaySide: null };
    expect(habitText([p])).toBeNull();
    expect(habitText([{ ...p, key: "screenMinutes", high: { wins: 9, days: 10 }, low: { wins: 1, days: 10 } }])).toBeNull();
    expect(habitText([{ ...p, key: "yesterday" }])).toBeNull();
  });
});

describe("savings pace", () => {
  const vault = { name: "MacBook", targetCents: 350_000, balanceCents: 0, targetDate: "2027-01-22", savedCents: 0 };
  it("gives no date without saving, and flags a late or impossible one", () => {
    expect(run({ vaults: [vault] }).vaults[0]).toMatchObject({ status: "no-pace", finish: null });
    expect(run({ vaults: [{ ...vault, savedCents: 35_000 }] }).vaults[0]).toMatchObject({ status: "late", finish: d(300) });
    expect(run({ vaults: [{ ...vault, savedCents: 100 }] }).vaults[0].status).toBe("too-far");
    expect(run({ vaults: [{ ...vault, savedCents: 700_000 }] }).vaults[0].status).toBe("on-time");
    expect(run({ vaults: [{ ...vault, targetDate: null, savedCents: 35_000 }] }).vaults[0].status).toBe("no-deadline");
    expect(run({ vaults: [{ ...vault, balanceCents: 350_000 }] }).vaults).toEqual([]);
  });
});

it("tells the AI the counts and that it is only a hint", () => {
  const text = forecastLines(run({ active: span(-10, -1).map(d) })).join("\n");
  expect(text).toContain("a hint, not proof of cause");
  expect(text).toContain("about 90%. You won a mission on 10 of 10 recent days.");
  expect(text).toContain("filled in on 0 of the last 30 days; patterns with it need 14");
});
