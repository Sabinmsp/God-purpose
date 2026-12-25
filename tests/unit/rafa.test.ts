import { describe, expect, it } from "vitest";
import { makeEnv, type Fixture } from "@/lib/harness/fixtures";
import { runLifeManager } from "@/lib/harness/orchestrator";
import { ModelCaller } from "@/lib/harness/provider";
import { loadAgentSpecs, loadSkillSpecs } from "@/lib/harness/specs";
import { deviceState } from "@/lib/shared/lifeos/device";
import { nextStep } from "@/lib/shared/lifeos/next-step";
import { hasMoney, hideAmounts } from "@/lib/shared/lifeos/purpose";
import { goalDate, MOODS, nearBed, OBSTACLE_LESSON, rafaSays, stuckAdvice, timeWords } from "@/lib/shared/lifeos/rafa";
import { OBSTACLES, outcomeSchema } from "@/lib/shared/lifeos/schemas";
import type { CompanionFacts, LifeToday, TaskNote } from "@/lib/shared/lifeos/types";

const TASKS: Fixture["tasks"] = [
  { id: "pray", title: "Pray for 10 min", pillar: "spiritual", minutes: 10 },
  { id: "demo", title: "Build one working client demo", pillar: "financial", minutes: 60 },
  { id: "old", title: "Write the offer", pillar: "financial", minutes: 25 },
];
const note = (over: Partial<TaskNote> = {}): TaskNote => ({ goal: false, own: 0, firstStep: "", words: false, misses: 0, ...over });
const facts = (over: Partial<CompanionFacts> = {}): CompanionFacts => ({
  name: "Sam",
  goal: { id: "g1", title: "Earn A$3,500 for a laptop", pillar: "financial", reason: "My family", doneWhen: "", targetDate: null, reviewDate: null, progressPct: 0 },
  tasks: { pray: note(), demo: note({ goal: true, own: 2 }), old: note({ goal: true, own: 1 }) },
  time: null, usualMinutes: null, restDay: false, breakLeft: 0, sleepMinutes: null, stuckAgo: null, finished: null, ...over,
});
const day = async (c: Partial<CompanionFacts> = {}, f: Partial<Fixture> = {}): Promise<LifeToday> => ({ ...(await makeEnv({ hour: 10, tasks: TASKS, ...f }).today()), companion: facts(c) });

describe("one task for the web, the board and the Life Manager", () => {
  it("your main goal's newest step comes first, even in the morning", async () => {
    expect(nextStep(await day({}, { hour: 7 }))).toMatchObject({ id: "demo", minutes: 60, why: "The next step for your main goal" });
  });
  it("without a main goal the usual rules decide", async () => {
    expect(nextStep(await day({ goal: null, tasks: {} }, { hour: 7 }))!.id).toBe("pray");
  });
  it("the board's next step is the same one", async () => {
    const t = await day({ time: { total: 30, left: 30 } });
    expect(deviceState(t, new Date()).next).toMatchObject({ id: "demo", min: 30 });
    expect(nextStep(t)).toMatchObject({ id: "demo", minutes: 30 });
  });
  it("the Life Manager names it as the one next action", async () => {
    const t = await day();
    const env = { ...makeEnv({ hour: 10, tasks: TASKS, planSaved: true, goals: [{ id: "g1", title: "Earn for a laptop", pillar: "financial", targetDate: null, progressPct: 0 }] }), today: async () => t };
    const r = await runLifeManager(env, new ModelCaller(null), loadAgentSpecs(), loadSkillSpecs());
    expect(r.nextBest).toMatchObject({ taskId: "demo", kind: "start_focus" });
    expect(r.nextBest!.evidenceIds).toContain("goal:g1");
    expect(r.runs.every((x) => x.status === "succeeded")).toBe(true);
  });
});

describe("the task fits the day", () => {
  it("shrinks to 15 minutes after three misses, 25 after a short night, and never past the time you have", async () => {
    const misses = (n: number) => ({ tasks: { demo: note({ goal: true, own: 2, misses: n }) } });
    expect(nextStep(await day(misses(2)))!.minutes).toBe(60);
    expect(nextStep(await day(misses(3)))!.minutes).toBe(15);
    expect(nextStep(await day({ sleepMinutes: 300 }))!.minutes).toBe(25);
    expect(nextStep(await day({ time: { total: 120, left: 20 } }))!.minutes).toBe(20);
  });
});

describe("what Rafa says", () => {
  const say = async (c: Partial<CompanionFacts> = {}, f: Partial<Fixture> = {}) => rafaSays(await day(c, f));
  it("uses your name and only the time you said you have", async () => {
    expect((await say({ time: { total: 120, left: 120 } })).line).toBe("Sam, you have two hours. Let's finish something.");
    expect((await say({ time: { total: 120, left: 45 } })).line).toBe("45 minutes left today. One more piece?");
    expect((await say()).line).toBe("Sam, let's finish one thing today.");
    expect((await say({ name: null })).line).toBe("Let's finish one thing today.");
  });
  it("names postponing only when the records show it, and says 'planned' only for a step you wrote", async () => {
    expect((await say({ tasks: { demo: note({ goal: true, own: 2, misses: 3 }) } })).line).toBe("You've planned this 3 times. Let's do the first part for 15 minutes.");
    expect((await say({ tasks: { demo: note({ goal: true, misses: 4 }) } })).line).toMatch(/^This has been on your list 4 times/);
    expect((await say({ tasks: { demo: note({ goal: true, own: 2, misses: 2 }) } })).line).not.toMatch(/times/);
  });
  it("rest always wins over work, without guilt", async () => {
    for (const r of [await say({ restDay: true, tasks: { demo: note({ goal: true, misses: 9 }) } }), await say({}, { hour: 22 }), await say({}, { hour: 2 }), await say({ breakLeft: 5 })]) {
      expect(r).toMatchObject({ mood: "resting", rest: true });
    }
    expect(await say({ time: { total: 60, left: 0 } })).toMatchObject({ rest: true, line: "You gave it the time you had. That's enough for today." });
  });
  it("an evening worker's late bedtime does not turn the whole day into rest", () => {
    const at = (hour: number, bedtimeMinute: number) => nearBed({ time: { hour, minute: 0 }, plan: { saved: true, focusTargetMinutes: 50, bedtimeMinute } });
    expect([at(10, 30), at(22, 30), at(0, 30)]).toEqual([false, false, true]); // bed at 00:30
    expect([at(20, 22 * 60), at(21, 22 * 60)]).toEqual([false, true]);
  });
  it("a short session does not start with 'almost there'", async () => {
    const at = async (plannedSeconds: number, remainingSeconds: number) => rafaSays({ ...(await day()), focus: { id: "f", status: "running", dailyQuestId: "demo", plannedSeconds, remainingSeconds } }).line;
    expect(await at(300, 300)).not.toMatch(/Almost/);
    expect(await at(300, 60)).toMatch(/Almost/);
    expect(await at(3600, 290)).toMatch(/Almost/);
  });
  it("celebrates only something you recorded, and asks what came of a timer", async () => {
    expect((await say({ finished: { title: "Demo", goal: true, ago: 1 } })).mood).toBe("celebrating");
    expect((await say({ finished: { title: "Pray", goal: false, ago: 1 } })).mood).toBe("happy");
    expect((await say({ finished: { title: "Demo", goal: true, ago: 60 } })).mood).toBe("waiting");
    expect(rafaSays(await day(), true).line).toBe("What did you actually finish?");
  });
  it("every line is short, free of money, blame, fear and religion, and there is no sad mood", async () => {
    const all = await Promise.all([
      say(), say({ restDay: true }), say({ breakLeft: 5 }), say({ time: { total: 60, left: 0 } }), say({ time: { total: 60, left: 30 } }), say({ stuckAgo: 5 }), say({ sleepMinutes: 200 }),
      say({ finished: { title: "x", goal: true, ago: 0 } }), say({ tasks: { demo: note({ goal: true, own: 1, misses: 12 }) } }), say({}, { hour: 23 }), say({}, { tasks: [] }),
      say({}, { focus: { taskTitle: "Build one working client demo" } }), say({}, { focus: { status: "paused" } }), say({}, { focus: { remainingSeconds: 60 } }),
    ]);
    for (const r of all) {
      expect(MOODS).toContain(r.mood);
      expect(r.say.length).toBeLessThanOrEqual(34);
      expect(r.line.length).toBeLessThanOrEqual(80);
      expect(r.line + r.say).not.toMatch(/lazy|fail|behind|should have|disappoint|ashamed|god|pray|family|sorry|only you/i);
      expect(hasMoney(r.line + r.say)).toBe(false);
    }
  });
});

describe("the board", () => {
  it("gets Rafa's mood and line, never the goal, the reason or your name, and no 'you're behind'", async () => {
    const d = deviceState({ ...(await day({}, { hour: 18 })), work: { goalMinutes: 480, sinceSessionMinutes: null, weeklySavingCents: 0 } }, new Date());
    expect(d.rafa).toEqual({ mood: "waiting", say: "Let's finish one thing." });
    expect(d.work).toEqual({ done: 0, goal: 50, behind: 0, say: "Let's finish one thing." });
    expect(JSON.stringify(d)).not.toMatch(/laptop|My family|Sam/);
  });
});

describe("I'm stuck", () => {
  it("answers each choice with one short, practical change", async () => {
    const t = await day({ tasks: { demo: note({ goal: true, firstStep: "Write down one customer problem" }) } });
    for (const o of OBSTACLES) {
      const a = stuckAdvice(o, t, "demo");
      expect(a.line.length).toBeLessThanOrEqual(90);
      if (a.action.kind === "start") expect(a.action.minutes).toBeLessThanOrEqual(15);
    }
    expect(stuckAdvice("start", t, "demo").line).toBe("Do only this: Write down one customer problem");
    expect(stuckAdvice("low_energy", t, "demo").action.kind).toBe("break");
    expect(stuckAdvice("low_energy", await day({ sleepMinutes: 240 }), "demo").action.kind).toBe("rest");
    expect(OBSTACLE_LESSON.other).toBeUndefined(); // nothing to conclude from "something else"
  });
});

describe("dates, words and links", () => {
  it("shows the next date you decide something", () => {
    expect(goalDate({ targetDate: "2027-01-22", reviewDate: "2026-12-31" }, "2026-12-25")).toEqual({ kind: "review", date: "2026-12-31", days: 6 });
    expect(goalDate({ targetDate: "2027-01-01", reviewDate: null }, "2026-12-25")).toMatchObject({ kind: "target", days: 7 });
    expect(goalDate({ targetDate: null, reviewDate: null }, "2026-12-25")).toBeNull();
  });
  it("says time in words", () => expect([120, 60, 45, 150, 1].map(timeWords)).toEqual(["two hours", "one hour", "45 minutes", "2 h 30 min", "one minute"]));
  it("covers amounts and leaves other numbers alone", () => {
    expect(["Save A$13,000 for university tuition", "Earn $500 a week", "Save 3500 dollars", "Save $3.5k.", "Show 3 people by 31 December"].map(hideAmounts)).toEqual([
      "Save ••• for university tuition", "Earn ••• a week", "Save •••", "Save •••.", "Show 3 people by 31 December",
    ]);
  });
  it("a saved link can only be a web address", () => {
    const parse = (link: string) => outcomeSchema.safeParse({ dailyQuestId: crypto.randomUUID(), finished: true, note: "Demo", link }).success;
    expect([parse(""), parse("https://example.com/x"), parse("javascript:alert(1)"), parse("data:text/html,x")]).toEqual([true, true, false, false]);
  });
});
