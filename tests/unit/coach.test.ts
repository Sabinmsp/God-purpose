import { describe, expect, it } from "vitest";
import { coach, expectedMinutes, hm, incomeLine, recoveryPlan, WORK_GOAL_MINUTES, type CoachIn } from "@/lib/shared/lifeos/coach";

const base: CoachIn = { hour: 10, minute: 0, doneMinutes: 0, goalMinutes: WORK_GOAL_MINUTES, running: false, remainingSeconds: 0, asking: false, sinceSessionMinutes: null, nextTitle: "Code", openTasks: 5 };
const say = (over: Partial<CoachIn>) => coach({ ...base, ...over }).say;

describe("hours and minutes", () => {
  it("writes them the short way", () => {
    expect(hm(75)).toBe("1h 15m");
    expect(hm(120)).toBe("2h");
    expect(hm(45)).toBe("45m");
    expect(hm(0)).toBe("0m");
  });
});

describe("the pace of the day", () => {
  it("spreads the goal evenly over 08:00 to 20:00", () => {
    expect(expectedMinutes(7, 0, 480)).toBe(0);
    expect(expectedMinutes(8, 0, 480)).toBe(0);
    expect(expectedMinutes(14, 0, 480)).toBe(240);
    expect(expectedMinutes(20, 0, 480)).toBe(480);
    expect(expectedMinutes(23, 0, 480)).toBe(480);
  });
});

describe("the coach", () => {
  it("counts what you did against the goal", () => {
    const c = coach({ ...base, doneMinutes: 130 });
    expect(c).toMatchObject({ doneMinutes: 130, goalMinutes: 480 });
  });

  it("says how far behind you are, in plain words, once it matters", () => {
    // 14:00 should be 4h; you did 3h15 => 45 behind
    const c = coach({ ...base, hour: 14, doneMinutes: 195 });
    expect(c.behindMinutes).toBe(45);
    expect(c.say).toBe("You're 45m behind. Start now.");
    expect(say({ hour: 14, doneMinutes: 60 })).toBe("You're 3h behind. Start now.");
  });

  it("does not nag about a few minutes", () => {
    const c = coach({ ...base, hour: 14, doneMinutes: 225 });
    expect(c.behindMinutes).toBe(0);
    expect(c.say).toBe("4h 15m to go. One more session.");
  });

  it("starts the day with an invitation, not a scolding", () => {
    expect(say({ hour: 8, minute: 30, doneMinutes: 0 })).toBe("8h to go. Let's start.");
    expect(say({ hour: 6 })).toBe("8h to go. Start at 8.");
  });

  it("encourages a break right after a session, then asks for the next", () => {
    expect(say({ sinceSessionMinutes: 3, doneMinutes: 60 })).toBe("Great work. Take a 5 min break.");
    expect(say({ sinceSessionMinutes: 30, doneMinutes: 60, hour: 9 })).toMatch(/to go/);
  });

  it("is quiet and specific while you work", () => {
    expect(say({ running: true, remainingSeconds: 1500 })).toBe("Stay with it. Phone away.");
    expect(say({ running: true, remainingSeconds: 240 })).toBe("Almost there. Finish strong.");
  });

  it("asks the question when one is waiting", () => {
    expect(say({ asking: true })).toBe("Did you finish it?");
  });

  it("celebrates the goal and then lets you rest", () => {
    expect(say({ doneMinutes: 480, hour: 18 })).toBe("8h done. Rest well.");
    expect(say({ doneMinutes: 500, hour: 18, sinceSessionMinutes: 2 })).toBe("8h done. Rest well.");
  });

  it("when a money goal is behind, now and then suggests a practical way to earn (tuition first)", () => {
    expect(say({ hour: 10, minute: 0, doneMinutes: 120, behindMoney: "tuition" })).toMatch(/^Tuition first\. /); // 600 min: slot 20 % 3 = 2
    expect(say({ hour: 10, minute: 0, doneMinutes: 120, behindMoney: "other" })).toMatch(/^Earn more\. /);
    expect(say({ hour: 10, minute: 40, doneMinutes: 120, behindMoney: "tuition" })).toMatch(/to go/); // other slots stay about work
    expect(incomeLine("tuition", 9)).not.toMatch(/\$/);
    for (let h = 0; h < 24; h++) expect(incomeLine("tuition", h).length).toBeLessThanOrEqual(34);
  });

  it("gives a recovery plan from the time left, only while behind", () => {
    // 14:00, 3h15 done: 285 to go = 6 sessions = 6*50+5*10 = 350 min needed, 360 left until 20:00
    expect(coach({ ...base, hour: 14, doneMinutes: 195 }).plan).toBe("6 x 50m, 10m breaks. Go.");
    // 17:00, 3h done: 300 to go needs 6 sessions = 350 min, only 180 left: 3 sessions fit (3*60-10)
    expect(coach({ ...base, hour: 17, doneMinutes: 180 }).plan).toBe("Only 2h 30m fits. Do 3 x 50m.");
    expect(coach({ ...base, hour: 19, minute: 50, doneMinutes: 100 }).plan).toBe("Rest now. Fresh start at 8.");
    expect(coach({ ...base, hour: 14, doneMinutes: 240 }).plan).toBeNull(); // on pace: no plan
    expect(coach({ ...base, hour: 14, doneMinutes: 195, running: true, remainingSeconds: 900 }).plan).toBeNull();
    expect(recoveryPlan(14 * 60, 480, 480)).toBeNull();
    for (let h = 8; h < 21; h++) for (const d of [0, 100, 300, 470]) {
      const p = recoveryPlan(h * 60, d, 480);
      if (p) { expect(p.length).toBeLessThanOrEqual(34); expect(p).not.toMatch(/\$/); }
    }
  });

  it("winds down late in the evening", () => {
    expect(say({ hour: 21, doneMinutes: 200 })).toBe("Wind down. Plan tomorrow.");
  });

  it("every message fits the board's 34 characters and holds no money", () => {
    for (let hour = 0; hour < 24; hour++) for (const done of [0, 45, 200, 479, 480, 600]) for (const since of [null, 2, 40]) {
      for (const running of [false, true]) {
        const s = say({ hour, doneMinutes: done, sinceSessionMinutes: since, running, remainingSeconds: 100, openTasks: 0, nextTitle: null });
        expect(s.length).toBeLessThanOrEqual(34);
        expect(s).not.toMatch(/\$|A\$/);
      }
    }
  });
});
