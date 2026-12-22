import { describe, expect, it } from "vitest";
import { deadlines, forDevice, shortName, type VaultIn } from "@/lib/shared/lifeos/deadlines";
import { FACTOR_IDS } from "@/lib/shared/lifeos/purpose";
import { deviceState } from "@/lib/shared/lifeos/device";
import { goalMask } from "@/lib/shared/lifeos/vision";
import { makeEnv } from "@/lib/harness/fixtures";

const vault = (over: Partial<VaultIn>): VaultIn => ({
  key: "macbook",
  name: "MacBook",
  targetCents: 280_000,
  savedCents: 0,
  startDate: "2027-01-01",
  targetDate: "2027-01-29",
  ...over,
});

describe("deadlines", () => {
  it("leaves out vaults without a target date", () => {
    expect(deadlines([vault({ targetDate: null })], "2027-01-01")).toEqual([]);
  });

  it("works out days left, percent and what to save each week", () => {
    const [d] = deadlines([vault({ savedCents: 60_000 })], "2027-01-08");
    expect(d.daysLeft).toBe(21);
    expect(d.pct).toBe(21);
    expect(d.weeklyNeededCents).toBe(73_334); // A$2,200 left over 3 weeks, rounded up to the cent
  });

  it("is on track when the saved share keeps up with the time that has passed", () => {
    // A quarter of the time (7 of 28 days) has passed, so a quarter of the target is expected.
    expect(deadlines([vault({ savedCents: 70_000 })], "2027-01-08")[0].onTrack).toBe(true);
    expect(deadlines([vault({ savedCents: 69_999 })], "2027-01-08")[0].onTrack).toBe(false);
    expect(deadlines([vault({})], "2027-01-01")[0].onTrack).toBe(false); // nothing saved is never "on track", even on the first day
  });

  it("only says 100% when the target is really reached", () => {
    expect(deadlines([vault({ savedCents: 279_999 })], "2027-01-08")[0].pct).toBe(99);
    const [done] = deadlines([vault({ savedCents: 280_000 })], "2027-01-08");
    expect(done).toMatchObject({ pct: 100, reached: true, weeklyNeededCents: 0, onTrack: true });
  });

  it("asks for everything left once the date has passed", () => {
    const [late] = deadlines([vault({ savedCents: 100_000 })], "2027-02-05");
    expect(late.daysLeft).toBe(-7);
    expect(late.weeklyNeededCents).toBe(180_000);
    expect(late.onTrack).toBe(false);
  });

  it("names, tags and pictures follow the purpose of the vault", () => {
    const list = deadlines(
      [vault({ key: "tuition", name: "Tuition Vault", targetDate: "2027-03-31" }), vault({}), vault({ key: "car", name: "Car Vault", targetDate: "2027-06-30" })],
      "2027-01-01",
    );
    expect(list.map((d) => [d.short, d.tag, d.purpose])).toEqual([
      ["MacBook", "Mac", FACTOR_IDS.indexOf("macbook")],
      ["Tuition", "Uni", FACTOR_IDS.indexOf("education")],
      ["Car", "Car", -1],
    ]); // nearest date first
    expect(shortName("A very long vault name Vault")).toHaveLength(10);
  });

  it("the board's version carries no amounts", () => {
    const out = forDevice(deadlines([vault({ savedCents: 12_345 })], "2027-01-08"));
    expect(out).toEqual([{ n: "MacBook", t: "Mac", p: FACTOR_IDS.indexOf("macbook"), pct: 4, days: 21, ok: false }]);
    expect(forDevice(deadlines([vault({ savedCents: 140_000 })], "2027-01-08"))[0].ok).toBe(true); // half saved after a quarter of the time
    expect(JSON.stringify(out)).not.toMatch(/cents|\$|12345|123\.45/);
    expect(forDevice(deadlines(Array.from({ length: 5 }, (_, i) => vault({ key: `k${i}` })), "2027-01-01"))).toHaveLength(3);
  });
});

describe("the board's answer at its fullest", () => {
  it("eight long tasks, three deadlines, a briefing, a question and the vision still fit the 3000-byte budget", async () => {
    const today = await makeEnv({ hour: 8 }).today();
    const long = "A task title that is far longer than any real one";
    const tasks = Array.from({ length: 8 }, (_, i) => ({ ...today.tasks[i % today.tasks.length], id: `00000000-0000-4000-8000-00000000000${i}`, title: `${long} ${i}` }));
    const full = {
      ...today,
      tasks,
      ask: { taskId: tasks[0].id, title: long, minutes: 600 },
      deadlines: deadlines([vault({}), vault({ key: "tuition", name: "Tuition Vault" }), vault({ key: "car", name: "Car Vault" })], "2027-01-01"),
    };
    const d = deviceState(full, new Date(), [], undefined, null, ["Yesterday: 3/4 done, 45m focus", "Try: start the hardest task first", "Start: Code for 60 minutes"], { goals: goalMask([...FACTOR_IDS]), focus: 1 });
    expect(d.tasks).toHaveLength(8);
    expect(d.goals).toHaveLength(3);
    expect(JSON.stringify(d).length).toBeLessThan(3000);
  });
});
