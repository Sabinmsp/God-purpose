import { describe, expect, it } from "vitest";
import { FACTORS, FACTOR_IDS } from "@/lib/shared/lifeos/purpose";
import { CENTRAL, REMINDER_MAX, REMINDER_SECONDS, VISION, VISION_CELL, goalMask, goalsOf, reminderFor, reminderOk, reminderPool, safeVision, visionInCell, wrapLine } from "@/lib/shared/lifeos/vision";
import { deviceState, type DeviceStateV1 } from "@/lib/shared/lifeos/device";
import { makeEnv } from "@/lib/harness/fixtures";

describe("vision board: which purposes appear", () => {
  it("the mask round-trips and follows the order of the six purposes", () => {
    expect(goalMask([])).toBe(0);
    expect(goalMask(["education"])).toBe(1 << FACTOR_IDS.indexOf("education"));
    for (const ids of [["macbook"], ["faith", "education"], [...FACTOR_IDS]] as const) expect(goalsOf(goalMask(ids)).sort()).toEqual([...ids].sort());
    expect(goalsOf(0b1000000)).toEqual([]); // a bit that is not a purpose is nothing
  });
  it("every purpose has a picture name, and none of the text holds money", () => {
    for (const id of FACTOR_IDS) {
      expect(VISION[id].scenery.length).toBeGreaterThan(3);
      expect(reminderOk(VISION[id].label)).toBe(true);
    }
  });
  it("safeVision keeps only two small valid numbers", () => {
    expect(safeVision(null)).toBeNull();
    expect(safeVision("x")).toBeNull();
    expect(safeVision({ goals: 0, focus: null })).toBeNull();
    expect(safeVision({ goals: 0b101, focus: 2 })).toEqual({ goals: 5, focus: 2 });
    expect(safeVision({ goals: 0xffff, focus: 99, extra: "My secret goal text" })).toEqual({ goals: 63, focus: null });
    expect(safeVision({ goals: 1.5, focus: -1 })).toBeNull();
  });
});

describe("vision board: reminders in your own words", () => {
  const all = (faith: boolean, resting: boolean) => reminderPool({ faith, resting });
  it("the central message comes back between all the others", () => {
    const pool = all(true, false);
    expect(pool[0]).toBe(CENTRAL);
    pool.forEach((l, i) => i % 2 === 0 && expect(l).toBe(CENTRAL));
    expect(pool.length).toBeGreaterThan(8);
  });
  it("faith lines appear only when faith is one of your purposes", () => {
    const without = all(false, false).join("|");
    expect(without).not.toMatch(/God|Faith|pray/);
    const withFaith = all(true, false).join("|");
    for (const l of ["God sees my effort.", "Faith and action.", "Build the future you pray for.", "Stay disciplined.", "Make today worthwhile.", "Be grateful. Keep going."]) expect(withFaith).toContain(l);
  });
  it("at rest time the lines are about rest, never about work", () => {
    const rest = all(true, true);
    expect(rest.join("|")).toMatch(/Rest/);
    expect(rest.join("|")).not.toMatch(/disciplined|worthwhile|started|God/);
  });
  it("every line fits two short rows, has no money and no guilt wording", () => {
    for (const faith of [true, false])
      for (const resting of [true, false])
        for (const l of all(faith, resting)) {
          expect(l.length).toBeLessThanOrEqual(REMINDER_MAX);
          expect(reminderOk(l)).toBe(true);
          expect(l).not.toMatch(/\b(lazy|failed?|failure|guilt\w*|wasted?|should have|behind)\b/i);
          expect(wrapLine(l, 26, 2).join(" ")).toBe(l);
        }
  });
  it("the same moment always gives the same line, and it changes every few seconds", () => {
    const o = { faith: true, resting: false };
    expect(reminderFor(100, o)).toBe(reminderFor(100, o));
    expect(reminderFor(0, o)).toBe(CENTRAL);
    expect(reminderFor(REMINDER_SECONDS, o)).not.toBe(CENTRAL);
    expect(reminderFor(-5, o)).toBe(CENTRAL);
  });
  it("wrapLine breaks at spaces", () => {
    expect(wrapLine("God is watching. Work with purpose.", 26, 2)).toEqual(["God is watching. Work with", "purpose."]);
    expect(wrapLine("Next: 25 min on your task", 12, 4)).toEqual(["Next: 25 min", "on your task"]);
    expect(wrapLine("", 10)).toEqual([]);
  });
});

describe("vision board: scenery in the world", () => {
  it("nothing without purposes; otherwise the purposes take turns, one at a time", () => {
    expect(visionInCell(1, 0, [])).toBeNull();
    const goals = ["education", "macbook", "faith"] as const;
    const seen = Array.from({ length: 6 }, (_, c) => visionInCell(7, c, goals));
    expect(new Set(seen.slice(0, 3)).size).toBe(3);
    expect(seen.slice(0, 3)).toEqual(seen.slice(3, 6));
    expect(visionInCell(7, -1, goals)).not.toBeNull(); // negative cells work (the world goes both ways)
    expect(VISION_CELL).toBeGreaterThan(171); // wider than the screen plus a picture, so two never show at once
  });
  it("the world's seed decides which purpose comes first", () => {
    const goals = ["education", "macbook", "faith"] as const;
    const firsts = new Set([1, 2, 3, 4, 5, 6].map((seed) => visionInCell(seed, 0, goals)));
    expect(firsts.size).toBeGreaterThan(1);
  });
});

describe("vision board: in the device answer", () => {
  it("is left out when there is nothing to show", async () => {
    const today = await makeEnv({ hour: 8 }).today();
    expect("vision" in deviceState(today, new Date())).toBe(false);
    expect("vision" in deviceState(today, new Date(), [], undefined, null, [], null)).toBe(false);
  });
  it("carries two small numbers, never a goal's text, and keeps the payload small", async () => {
    const today = await makeEnv({ hour: 8 }).today();
    const d: DeviceStateV1 = deviceState(today, new Date(), [], undefined, null, ["Yesterday: 3/4 done, 45m focus", "Try: start small", "Start: Code"], { goals: goalMask([...FACTOR_IDS]), focus: 1 });
    expect(d.vision).toEqual({ goals: 63, focus: 1 });
    expect(JSON.stringify(d).length).toBeLessThan(2000);
    expect(JSON.stringify(d.vision)).not.toMatch(/MacBook|tuition|degree/i);
  });
  it("every purpose with a reminder line is one the picture board knows", () => {
    for (const f of FACTORS) expect(FACTOR_IDS).toContain(f.id);
  });
});
