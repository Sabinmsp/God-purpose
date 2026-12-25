import { describe, expect, it } from "vitest";
import { defaultSteps, rewardLine, rewardStreak, rewardView, type RewardRow } from "@/lib/shared/rewards";
import { rewardCreateSchema } from "@/lib/shared/schemas";

const T = "2026-12-21";
const d = (n: number) => {
  const x = new Date(`${T}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

describe("reward run", () => {
  it("is zero before anything is recorded, and today is not a miss while it is in progress", () => {
    expect(rewardStreak([], [], d(-3), T)).toEqual({ current: 0, best: 0, atRisk: false });
    expect(rewardStreak([d(-1)], [], d(-1), T)).toEqual({ current: 1, best: 1, atRisk: false });
  });

  it("counts days with a recorded win in a row", () => {
    expect(rewardStreak([d(-2), d(-1), T], [], d(-2), T)).toEqual({ current: 3, best: 3, atRisk: false });
  });

  it("forgives one quiet day but not two in a row", () => {
    expect(rewardStreak([d(-3), d(-1), T], [], d(-3), T)).toMatchObject({ current: 3, best: 3 });
    expect(rewardStreak([d(-4), d(-3), T], [], d(-4), T)).toMatchObject({ current: 1, best: 2 });
  });

  it("warns when yesterday was quiet and today still has nothing", () => {
    expect(rewardStreak([d(-2)], [], d(-2), T)).toEqual({ current: 1, best: 1, atRisk: true });
    expect(rewardStreak([d(-2), T], [], d(-2), T).atRisk).toBe(false);
  });

  it("lets a run start over after a restart, and keeps the best", () => {
    const r = rewardStreak([d(-6), d(-5), d(-4), d(-1), T], [], d(-6), T);
    expect(r).toEqual({ current: 2, best: 3, atRisk: false });
  });

  it("never lets rest days break the run or add to it", () => {
    expect(rewardStreak([d(-4), T], [d(-3), d(-2), d(-1)], d(-4), T)).toMatchObject({ current: 2, best: 2 });
    // A rest day between two quiet days separates them, so neither pair counts as two in a row.
    expect(rewardStreak([d(-4), T], [d(-2)], d(-4), T)).toMatchObject({ current: 2 });
  });

  it("only counts days from when the reward was set", () => {
    expect(rewardStreak([d(-5), d(-4), d(-3)], [], d(-1), T)).toEqual({ current: 0, best: 0, atRisk: false });
  });
});

const row = (claimed: number[] = []): RewardRow => ({
  id: "r1",
  title: "Laptop",
  start_date: d(-5),
  steps: [10, 3, 5].map((days) => ({ id: `s${days}`, days, label: `Treat ${days}`, claimed_at: claimed.includes(days) ? new Date("2026-12-20T01:00:00Z") : null })),
});

describe("reward ladder", () => {
  it("orders steps, marks what is earned or taken, and says what is next", () => {
    const v = rewardView(row([3]), [d(-5), d(-4), d(-3), d(-2), d(-1)], [], T);
    expect(v.steps.map((s) => [s.days, s.status])).toEqual([
      [3, "claimed"],
      [5, "earned"],
      [10, "locked"],
    ]);
    expect(v.next).toEqual({ days: 10, label: "Treat 10", toGo: 5 });
  });

  it("keeps a step earned after the run restarts", () => {
    const v = rewardView(row(), [d(-5), d(-4), d(-3)], [], T);
    expect(v.streak).toMatchObject({ current: 0, best: 3 });
    expect(v.steps.find((s) => s.days === 3)?.status).toBe("earned");
  });

  it("has nothing next once every step is reached", () => {
    expect(rewardView(row([3, 5, 10]), [], [], T).next).toBeNull();
  });

  it("describes itself to the AI without inventing anything", () => {
    const v = rewardView(row(), [d(-5), d(-4), d(-3), d(-2), d(-1), T], [], T);
    const line = rewardLine(v);
    expect(line).toContain('"Laptop"');
    expect(line).toContain("run 6 active days");
    expect(line).toContain('Earned, not yet taken: "Treat 3" (3 days), "Treat 5" (5 days)');
    expect(line).toContain('Next: "Treat 10" at 10 days (4 to go)');
  });

  it("starts a new ladder with the reward itself as the last step", () => {
    const steps = defaultSteps("Laptop");
    expect(steps.map((s) => s.days)).toEqual([3, 5, 10, 21]);
    expect(steps[steps.length - 1].label).toBe("Laptop");
  });
});

describe("reward input", () => {
  it("needs a name, 1 to 8 steps and different days", () => {
    const ok = { title: "Laptop", steps: [{ days: 3, label: "Coffee" }] };
    expect(rewardCreateSchema.safeParse(ok).success).toBe(true);
    expect(rewardCreateSchema.safeParse({ ...ok, title: "x" }).success).toBe(false);
    expect(rewardCreateSchema.safeParse({ ...ok, steps: [] }).success).toBe(false);
    expect(rewardCreateSchema.safeParse({ ...ok, steps: [{ days: 3, label: "a" }, { days: 3, label: "b" }] }).success).toBe(false);
    expect(rewardCreateSchema.safeParse({ ...ok, steps: [{ days: 0, label: "a" }] }).success).toBe(false);
    expect(rewardCreateSchema.safeParse({ ...ok, steps: Array.from({ length: 9 }, (_, i) => ({ days: i + 1, label: "a" })) }).success).toBe(false);
  });
});
