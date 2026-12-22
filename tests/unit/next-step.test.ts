import { describe, expect, it } from "vitest";
import { deadlines, type VaultIn } from "@/lib/shared/lifeos/deadlines";
import { cardTitle, nextStep, slotOf } from "@/lib/shared/lifeos/next-step";
import { makeEnv, type Fixture } from "@/lib/harness/fixtures";
import type { LifeToday } from "@/lib/shared/lifeos/types";

const DAY: Fixture["tasks"] = [
  { title: "Evening reflection", pillar: "spiritual" },
  { title: "Code for 60 minutes", pillar: "mental", minutes: 60 },
  { title: "Meditate for 10 minutes", pillar: "spiritual", minutes: 10 },
  { title: "Complete a gym workout", pillar: "physical", minutes: 45 },
  { title: "Meet your nutrition goal", pillar: "physical", minutes: 15 },
  { title: "Read for 20 minutes", pillar: "mental", minutes: 20 },
  { title: "Record today's expenses", pillar: "financial", minutes: 5 },
];

const at = async (hour: number, extra: Partial<Fixture> = {}): Promise<LifeToday> => makeEnv({ hour, tasks: DAY, ...extra }).today();
const vault = (over: Partial<VaultIn>): VaultIn => ({ key: "macbook", name: "MacBook", targetCents: 280_000, savedCents: 0, startDate: "2026-03-01", targetDate: "2026-04-10", ...over });

describe("slots", () => {
  it("knows morning, evening and anytime things", () => {
    expect(slotOf("Meditate for 10 minutes")).toBe("morning");
    expect(slotOf("Read for 20 minutes")).toBe("morning");
    expect(slotOf("Evening reflection")).toBe("evening");
    expect(slotOf("Record today's expenses")).toBe("evening");
    expect(slotOf("Code for 60 minutes")).toBe("any");
    expect(slotOf("Complete a gym workout")).toBe("any");
  });
});

describe("the name on the card", () => {
  it("drops brackets and minutes and never cuts a word", () => {
    expect(cardTitle("Contribute to a savings goal (if affordable)")).toBe("Contribute to a savings goal");
    expect(cardTitle("Code for 60 minutes")).toBe("Code");
    expect(cardTitle("Complete 2 hours of deep work")).toBe("Complete 2 hours of deep");
    expect(cardTitle("A".repeat(40))).toHaveLength(28);
    for (const t of ["Meditate for 10 minutes", "Write three gratitude notes", "Meaningful time with family", "Record today's expenses"]) expect(cardTitle(t).length).toBeLessThanOrEqual(28);
  });
});

describe("the one next step", () => {
  it("in the morning it is God and the mind first, never the evening wrap-up", async () => {
    const n = nextStep(await at(7));
    expect(["Meditate for 10 minutes", "Read for 20 minutes"].map((x) => x.split(" ")[0])).toContain(n!.title.split(" ")[0]);
    expect(n!.title).not.toMatch(/reflection|expenses/i);
  });

  it("in the afternoon it is a main task, and the evening wrap-up waits", async () => {
    const t = await at(14, { tasks: DAY!.filter((x) => !/Meditate|Read/.test(x.title)) });
    const n = nextStep(t)!;
    expect(n.title).not.toMatch(/reflection|expenses/i);
  });

  it("in the evening the wrap-up comes first", async () => {
    const n = nextStep(await at(20))!;
    expect(n.title).toMatch(/reflection|expenses/i);
  });

  it("when only the evening things are left, they are suggested even at noon", async () => {
    const t = await at(12, { tasks: DAY!.map((x) => ({ ...x, done: !/reflection|expenses/i.test(x.title) })) });
    expect(nextStep(t)!.title).toMatch(/reflection|expenses/i);
  });

  it("is empty while a timer runs, while a question waits, and when everything is done", async () => {
    expect(nextStep(await at(10, { focus: { status: "running", taskTitle: "Code for 60 minutes" } }))).toBeNull();
    expect(nextStep({ ...(await at(10)), ask: { taskId: "t2", title: "Code", minutes: 60 } })).toBeNull();
    expect(nextStep(await at(10, { tasks: DAY!.map((x) => ({ ...x, done: true })) }))).toBeNull();
  });

  it("never offers a skipped task or one that only the game can complete", async () => {
    const t = await at(10, { tasks: [{ title: "Set a new personal record", pillar: "physical", autoOnly: true }, { title: "Read for 20 minutes", skipped: true }, { title: "Walk 8,000 steps", pillar: "physical" }] });
    expect(nextStep(t)!.title).toBe("Walk 8,000 steps");
  });

  it("shortens the title, carries the timer length, and 0 for a tick-off", async () => {
    const code = nextStep(await at(14, { tasks: [{ title: "Code for 60 minutes", minutes: 60 }] }))!;
    expect(code).toMatchObject({ title: "Code", minutes: 60 });
    const food = nextStep(await at(14, { tasks: [{ title: "Meet your nutrition goal", pillar: "physical" }] }))!;
    expect(food.minutes).toBe(0);
  });

  it("explains itself in a short line with no money in it", async () => {
    const base = await at(14, { tasks: [{ title: "Code for 60 minutes", minutes: 60 }] });
    expect(nextStep(base)!.why).toMatch(/^Wins your Mental pillar$/);
    const withDeadline: LifeToday = { ...base, score: { ...base.score, winPillars: { ...base.score.winPillars, mental: true } }, deadlines: deadlines([vault({})], "2026-03-10") };
    expect(nextStep(withDeadline)!.why).toBe("MacBook due in 31 days");
    const behind: LifeToday = { ...withDeadline, tasks: [{ ...withDeadline.tasks[0], title: "Contribute to a savings goal (if affordable)", pillar: "financial" }], deadlines: deadlines([vault({ savedCents: 0 })], "2026-03-30") };
    behind.score = { ...behind.score, winPillars: { ...behind.score.winPillars, financial: true } };
    expect(nextStep(behind)!.why).toBe("Mac is behind: save today");
    for (const w of [nextStep(base)!.why, nextStep(withDeadline)!.why, nextStep(behind)!.why]) {
      expect(w.length).toBeLessThanOrEqual(34);
      expect(w).not.toMatch(/\$|A\$|\d{3,}/);
    }
  });
});
