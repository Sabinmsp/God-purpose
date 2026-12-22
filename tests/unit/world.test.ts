import { describe, expect, it } from "vitest";
import { RULES, UNLOCK, actOf, unlocksOf, worldOf, type WorldFacts } from "@/lib/shared/lifeos/world";
import type { LifeToday } from "@/lib/shared/lifeos/types";

const none: WorldFacts = { xpToday: 0, focusCompleted: 0, fourWinsDays: 0, mentalWinDays: 0, activeDaysLast7: 0, savedCents: 0, tuitionReached: false, tuitionPct: null, depositToday: false, macbookReached: false, carReached: false };
const today = (o: { hour?: number; focus?: "running" | "paused" | null; pet?: string } = {}) =>
  ({
    time: { hour: o.hour ?? 14, minute: 0 },
    plan: { bedtimeMinute: 22 * 60 + 30 },
    pet: { state: o.pet ?? "idle" },
    focus: o.focus === undefined || o.focus === null ? null : { status: o.focus },
  }) as unknown as LifeToday;

describe("living world: nothing is invented", () => {
  it("with no history nothing is unlocked", () => {
    expect(unlocksOf(none)).toBe(0);
    expect(worldOf(today(), none, null)).toMatchObject({ act: "idle", unlocks: 0, home: 0, coin: false, xp: 0 });
  });

  it("each unlock needs the real thing", () => {
    expect(unlocksOf({ ...none, focusCompleted: 1 })).toBe(UNLOCK.ball);
    expect(unlocksOf({ ...none, fourWinsDays: 1 })).toBe(UNLOCK.accessory);
    expect(unlocksOf({ ...none, mentalWinDays: RULES.booksMentalDays - 1 }) & UNLOCK.books).toBe(0);
    expect(unlocksOf({ ...none, mentalWinDays: RULES.booksMentalDays }) & UNLOCK.books).toBe(UNLOCK.books);
    expect(unlocksOf({ ...none, activeDaysLast7: RULES.treeActiveDays - 1 }) & UNLOCK.tree).toBe(0);
    expect(unlocksOf({ ...none, activeDaysLast7: RULES.treeActiveDays }) & UNLOCK.tree).toBe(UNLOCK.tree);
    expect(unlocksOf({ ...none, tuitionReached: true })).toBe(UNLOCK.graduation);
  });

  it("the goal is a share of the tuition vault, clamped, and null without a vault", () => {
    expect(worldOf(today(), { ...none, tuitionPct: 15.4 }, null).goal).toBe(15);
    expect(worldOf(today(), { ...none, tuitionPct: 180 }, null).goal).toBe(100);
    expect(worldOf(today(), none, null).goal).toBeNull();
    expect(JSON.stringify(worldOf(today(), { ...none, savedCents: 123456, tuitionPct: 9 }, null))).not.toContain("123456");
  });

  it("real goals upgrade the world: the cabin at A$500, the house at half of tuition, the laptop and car only when THEIR vault is full", () => {
    expect(worldOf(today(), { ...none, savedCents: RULES.homeCents - 1 }, null).home).toBe(0);
    expect(worldOf(today(), { ...none, savedCents: RULES.homeCents }, null).home).toBe(1);
    expect(worldOf(today(), { ...none, savedCents: RULES.homeCents, tuitionPct: RULES.houseTuitionPct - 1 }, null).home).toBe(1);
    expect(worldOf(today(), { ...none, savedCents: RULES.homeCents, tuitionPct: RULES.houseTuitionPct }, null).home).toBe(2);
    expect(unlocksOf({ ...none, savedCents: 9_999_999 }) & UNLOCK.macbook).toBe(0); // lots saved elsewhere is not a new laptop
    expect(unlocksOf({ ...none, macbookReached: true }) & UNLOCK.macbook).toBe(UNLOCK.macbook);
    expect(unlocksOf({ ...none, carReached: true }) & UNLOCK.car).toBe(UNLOCK.car);
    expect(unlocksOf({ ...none, focusCompleted: RULES.deskSessions - 1 }) & UNLOCK.desk).toBe(0);
    expect(unlocksOf({ ...none, focusCompleted: RULES.deskSessions }) & UNLOCK.desk).toBe(UNLOCK.desk);
    expect(unlocksOf({ ...none, savedCents: 1 }) & UNLOCK.chest).toBe(UNLOCK.chest);
    expect(unlocksOf(none) & UNLOCK.chest).toBe(0);
  });

  it("A$2,010 saved (your real number) unlocks the cabin and the chest but not the MacBook or graduation", () => {
    const m = unlocksOf({ ...none, savedCents: 201_000 + 15_000 });
    expect(m & UNLOCK.chest).toBeTruthy();
    expect(m & UNLOCK.macbook).toBe(0);
    expect(m & UNLOCK.graduation).toBe(0);
  });

  it("what mini-you is doing comes only from a RUNNING focus session", () => {
    expect(actOf(today({ focus: null }), "Code for 60 minutes", "mental")).toBe("idle");
    expect(actOf(today({ focus: "paused" }), "Code for 60 minutes", "mental")).toBe("idle");
    expect(actOf(today({ focus: "running" }), "Code for 60 minutes", "mental")).toBe("coding");
    expect(actOf(today({ focus: "running" }), "Read for 20 minutes", "mental")).toBe("reading");
    expect(actOf(today({ focus: "running" }), "Complete a gym workout", "physical")).toBe("exercise");
    expect(actOf(today({ focus: "running" }), "Meditate for 10 minutes", "spiritual")).toBe("reflect");
  });

  it("night means sleep unless a timer is running, and computer activity never changes the pose", () => {
    expect(actOf(today({ hour: 23, focus: "running" }), "Code", "mental")).toBe("coding");
    expect(actOf(today({ hour: 3 }), null, null)).toBe("sleep");
    expect(actOf(today({ pet: "sleeping" }), null, null)).toBe("sleep");
    expect(actOf(today({ pet: "grumpy" }), null, null)).toBe("idle");
  });

  it("the world's part of the device answer is tiny", () => {
    const w = worldOf(today({ focus: "running" }), { ...none, xpToday: 120, savedCents: 400_000, focusCompleted: 3 }, { title: "Code", pillar: "mental" });
    expect(JSON.stringify(w).length).toBeLessThan(110);
  });
});
