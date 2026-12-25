import { describe, expect, it } from "vitest";
import { askTitle, nextAsk } from "@/lib/shared/lifeos/ask";

const task = (id: string, title: string, over: { done?: boolean; skipped?: boolean; autoOnly?: boolean; minutes?: number } = {}) => ({
  id, title, pillar: "mental" as const, done: false, planned: true, importance: 2, minutes: 15, autoOnly: false, skipped: false, ...over,
});
const code = task("code", "Code for 60 minutes"), read = task("read", "Read for 20 minutes");

describe("when to ask Done?", () => {
  it("asks once the task has had its full time, and not a second before", () => {
    expect(nextAsk([code], [{ taskId: "code", seconds: 3599 }])).toBeNull();
    expect(nextAsk([code], [{ taskId: "code", seconds: 3600 }])).toEqual({ taskId: "code", title: "Code for 60 minutes", minutes: 60 });
  });
  it("uses the planned length when the title names none", () => {
    const gym = task("gym", "Complete a gym workout", { minutes: 45 });
    expect(nextAsk([gym], [{ taskId: "gym", seconds: 25 * 60 }])).toBeNull();
    expect(nextAsk([gym], [{ taskId: "gym", seconds: 45 * 60 }])?.taskId).toBe("gym");
  });
  it("never asks about a task that is done, skipped, gone, ticks itself, or has no timer", () => {
    const long = [{ taskId: "x", seconds: 9999 }];
    expect(nextAsk([task("x", "Code for 60 minutes", { done: true })], long)).toBeNull();
    expect(nextAsk([task("x", "Code for 60 minutes", { skipped: true })], long)).toBeNull();
    expect(nextAsk([task("x", "Train for 30 minutes", { autoOnly: true })], long)).toBeNull();
    expect(nextAsk([task("x", "Meet your nutrition goal")], long)).toBeNull();
    expect(nextAsk([], long)).toBeNull();
  });
  it("asks about the newest first, then the one before it", () => {
    const times = [{ taskId: "read", seconds: 1200 }, { taskId: "code", seconds: 3600 }];
    expect(nextAsk([code, read], times)?.taskId).toBe("read");
    expect(nextAsk([code, { ...read, done: true }], times)?.taskId).toBe("code");
  });
});

describe("the short name on the board", () => {
  it("drops the length, which is shown as real minutes instead", () => {
    expect(askTitle("Code for 60 minutes")).toBe("Code");
    expect(askTitle("Meditate for 10 min")).toBe("Meditate");
    expect(askTitle("Study for the exam")).toBe("Study for the exam");
  });
  it("always fits", () => expect(askTitle("Write three long gratitude notes to my family").length).toBeLessThanOrEqual(24));
});
