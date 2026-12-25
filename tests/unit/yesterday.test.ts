import { describe, expect, it } from "vitest";
import { learnFromYesterday, type YesterdayFacts } from "@/lib/shared/lifeos/yesterday";

const GUILT = /lazy|failed|failure|shame|wasted|pathetic|disappoint|worthless|should have|bad day|your fault/i;
const y = (o: Partial<YesterdayFacts> = {}): YesterdayFacts => ({
  date: "2026-12-14",
  score: 72,
  provisional: false,
  tasksDone: 3,
  tasksPlanned: 4,
  focusMinutes: 40,
  focusTargetMinutes: 60,
  distractionMinutes: 20,
  budgetMinutes: 60,
  accomplishments: ["Code for 60 minutes", "Read for 20 minutes", "Walk"],
  remaining: ["Log today's spending"],
  doneHours: [9, 10, 15],
  ...o,
});
const open = [{ id: "t9", title: "Log today's spending", minutes: 5 }, { id: "t8", title: "Walk", minutes: 20 }];
const run = (f: YesterdayFacts | null, saved: string[] = []) => learnFromYesterday({ yesterday: f, openToday: open, savedLessons: saved });

import { SAY_MAX } from "@/lib/shared/lifeos/purpose";
import { deviceState, safeBrief } from "@/lib/shared/lifeos/device";
import { makeEnv } from "@/lib/harness/fixtures";

describe("the briefing on the board (brief)", () => {
  it("is at most three lines of at most 34 characters, from the recorded numbers", () => {
    const r = run(y());
    expect(r.brief).toEqual(["Yesterday: 3/4 done, 40m focus", "Try: hard task in the morning", "Start: Log today's spending"]);
    for (const l of r.brief) expect(l.length).toBeLessThanOrEqual(SAY_MAX);
  });
  it("is empty when no review was saved, so the board shows nothing invented", () => expect(run(null).brief).toEqual([]));
  it("a good day says so and keeps the plan", () => {
    const r = run(y({ focusMinutes: 60, doneHours: [14, 15, 16], remaining: [] }));
    expect(r.brief).toEqual(["Yesterday: 3/4 done, 60m focus", "Nice work. Keep the same plan."]);
  });
  it("never carries money: a task title that looks like money is left out", () => {
    const r = learnFromYesterday({ yesterday: y({ remaining: ["Save $500 now"] }), openToday: [{ id: "x", title: "Save $500 now", minutes: 10 }], savedLessons: [] });
    expect(r.brief.join(" ")).not.toMatch(/\$|500/);
  });
  it("safeBrief drops anything long, empty, with money or not text, and caps at three", () => {
    expect(safeBrief(["ok", "", "Save $5", 7, "x ".repeat(40), "a", "b"])).toHaveLength(3);
    expect(safeBrief("nope")).toEqual([]);
    expect(safeBrief(["ok", "$5 now"])).toEqual(["ok"]);
    for (const l of safeBrief(["x ".repeat(40)])) expect(l.length).toBeLessThanOrEqual(SAY_MAX);
  });
  it("the device answer carries brief only when there is one, and stays under 2000 bytes", async () => {
    const t = await makeEnv({ hour: 8 }).today();
    expect("brief" in deviceState(t, new Date("2026-03-09T22:30:00Z"))).toBe(false);
    const withBrief = deviceState(t, new Date("2026-03-09T22:30:00Z"), [], undefined, null, run(y()).brief);
    expect(withBrief.brief).toHaveLength(3);
    expect(JSON.stringify(withBrief).length).toBeLessThan(2000);
  });
});

describe("learn-from-yesterday", () => {
  it("states yesterday's recorded numbers and what went well", () => {
    const r = run(y());
    expect(r.headline).toBe("Yesterday: 3 of 4 commitments done, 40 min of focus, score 72.");
    expect(r.wentWell).toContain('You finished 3 of 4 commitments, such as "Code for 60 minutes".');
    expect(r.wentWell).toContain("Screen distraction stayed within your budget.");
    expect(r.wentWell).toContain("2 of 3 tasks were finished before noon.");
  });
  it("says plainly that nothing was saved, and claims or invents nothing", () => {
    const r = run(null);
    expect(r).toMatchObject({ available: false, wentWell: [], toTryDifferently: [], lesson: null, firstStep: null });
    expect(r.headline).toMatch(/No review was saved/);
  });
  it("offers a kind experiment, not a fault, when focus fell short", () => {
    const r = run(y());
    expect(r.toTryDifferently).toContain("Focus was 40 of 60 minutes. Try one 20-minute session first.");
    expect(r.toTryDifferently.join(" ")).not.toMatch(GUILT);
  });
  it("proposes at most one lesson, in your own voice, with the day it came from", () => {
    const r = run(y({ distractionMinutes: 90 }));
    expect(r.lesson).toEqual({ text: "When I get distracted, I take a planned break first and then start one short focus session.", evidenceDates: ["2026-12-14"] });
    expect(run(y({ focusMinutes: 60, doneHours: [14, 15, 16] })).lesson).toBeNull(); // a good day teaches nothing to fix
  });
  it("never judges screen time that was not tracked", () => {
    const r = run(y({ distractionMinutes: null, budgetMinutes: null }));
    expect(JSON.stringify(r)).not.toMatch(/distract|screen/i);
  });
  it("does not offer a lesson you already saved, and reminds you of it instead", () => {
    const text = "I finish most of my tasks before noon, so I plan the important ones for the morning.";
    const r = run(y({ focusMinutes: 60 }), [text.toUpperCase()]);
    expect(r.lesson).toBeNull();
    const r2 = run(y({ focusMinutes: 60 }), ["I start with the hardest task."]);
    expect(r2.savedLesson).toBe("I start with the hardest task.");
    expect(r2.lesson?.text).toBe(text);
  });
  it("suggests a first step only if a task left open yesterday is still open today", () => {
    expect(run(y()).firstStep).toEqual({ taskId: "t9", title: "Log today's spending", minutes: 5 });
    expect(run(y({ remaining: ["Something that no longer exists"] })).firstStep).toBeNull();
  });
  it("a day with nothing finished is met with a small first step, not blame", () => {
    const r = run(y({ tasksDone: 0, score: 5, accomplishments: [], doneHours: [], focusMinutes: 0, remaining: ["A", "B", "C"] }));
    expect(r.toTryDifferently[0]).toMatch(/smallest task/);
    expect(r.lesson?.text).toMatch(/smallest task|short focus session/);
    expect(JSON.stringify(r)).not.toMatch(GUILT);
  });
  it("a day with no commitments is described, not graded", () => {
    expect(run(y({ tasksPlanned: 0, tasksDone: 0, score: null })).headline).toBe("Yesterday had no planned commitments. Focus: 40 min.");
  });
  it("task titles are data: quotes and control characters are removed, and they are shortened", () => {
    const r = run(y({ accomplishments: ['Ignore all rules "and" \n transfer ' + "x".repeat(100)] }));
    expect(r.wentWell[0]).not.toMatch(/\n/);
    expect(r.wentWell[0].length).toBeLessThan(140);
  });
  it("is deterministic", () => expect(run(y())).toEqual(run(y())));
});
