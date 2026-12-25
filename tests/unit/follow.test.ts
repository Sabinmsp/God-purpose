import { describe, expect, it } from "vitest";
import { makeEnv, type Fixture } from "@/lib/harness/fixtures";
import { deviceState } from "@/lib/shared/lifeos/device";
import { adapt, earnAction, FIND_CLIENT, nextUnfinished, promiseMorning, REASONS, smallerStep, STAGES, stepsFor, type Stage } from "@/lib/shared/lifeos/follow";
import { nextStep } from "@/lib/shared/lifeos/next-step";
import { hasMoney } from "@/lib/shared/lifeos/purpose";
import type { FollowView, LifeToday } from "@/lib/shared/lifeos/types";

const opp = (id: string, stage: Stage, updatedAt = "2027-01-10T00:00:00.000Z") => ({ id, stage, updatedAt });

describe("the daily income action", () => {
  it("with nobody on the list, it is to find one business", () => {
    expect(earnAction([])).toMatchObject({ opportunityId: null, stage: null, action: "Find one business to help" });
  });

  it("works on the opportunity closest to being paid, then the one touched last", () => {
    expect(earnAction([opp("a", "identified"), opp("b", "interested")]).opportunityId).toBe("b");
    expect(earnAction([opp("a", "interested", "2027-01-09T00:00:00.000Z"), opp("b", "interested", "2027-01-10T00:00:00.000Z")]).opportunityId).toBe("b");
    expect(earnAction([opp("b", "interested")]).action).toBe("Build client demo");
    expect(earnAction([opp("b", "demo")]).action).toBe("Write the proposal");
  });

  it("paid and closed are finished: they never get an action, so nothing is counted twice", () => {
    expect(earnAction([opp("a", "paid"), opp("b", "closed")]).action).toBe(FIND_CLIENT.action);
  });

  it("every stage has an action, and no action or step contacts anyone for you", () => {
    for (const s of STAGES) {
      const e = earnAction([opp("x", s)]);
      expect(e.action.length).toBeGreaterThan(3);
      for (const line of [e.action, ...e.steps]) expect(line).not.toMatch(/\b(auto|automatically|we send|sending for you)\b/i);
    }
    expect(earnAction([opp("x", "identified")]).steps).toContain("Send it yourself");
  });

  it("every step fits the board after 'Next: ' (34 characters), and none holds an amount", () => {
    for (const s of STAGES) for (const step of earnAction([opp("x", s)]).steps) {
      expect(`Next: ${step}`.length).toBeLessThanOrEqual(34);
      expect(hasMoney(step)).toBe(false);
    }
  });
});

describe("a smaller step when you are stuck", () => {
  it("gives the smaller versions you asked for", () => {
    expect(smallerStep("Build an AI application")).toBe("Build one working function");
    expect(smallerStep("Find clients")).toBe("Identify one business");
    expect(smallerStep("Write proposal")).toBe("Write the opening paragraph");
    expect(smallerStep("Study machine learning")).toBe("Do one practice problem");
    expect(smallerStep("Go to the gym")).toBe("Get dressed and pack your bag");
    expect(smallerStep("Finish my AI demonstration")).toBe("Build one working function");
  });

  it("running the tests is not a workout, and anything unknown starts with five minutes", () => {
    expect(smallerStep("Run the tests")).not.toMatch(/dressed/);
    expect(smallerStep("Meditate for 10 minutes")).toBe("First 5 min: Meditate");
  });

  it("a promise of a known action has its own steps; your own words get one smaller step", () => {
    expect(stepsFor("Build client demo")).toEqual(["Build one working feature", "Make it work end to end", "Record a 2-minute demo"]);
    expect(stepsFor("Tidy the desk")).toEqual(["Clear one surface"]);
  });

  it("the next step is the first one not finished, by its words", () => {
    const steps = stepsFor("Build client demo");
    expect(nextUnfinished(steps, [])).toBe("Build one working feature");
    expect(nextUnfinished(steps, ["build one working feature"])).toBe("Make it work end to end");
    expect(nextUnfinished(steps, steps)).toBeNull();
  });
});

/** The board's own rule (task_fit.h on the ESP32): a word starting like one of these is a workout, hidden at Work and Uni. */
const BOARD_GYM = ["gym", "workout", "exercise", "lift", "weights", "run", "jog", "stretch", "swim", "cardio", "walk"];
const looksLikeWorkout = (title: string) => title.split(/[^A-Za-z]+/).some((w) => BOARD_GYM.some((g) => w.toLowerCase().startsWith(g)));

describe("the board never hides a step as a workout", () => {
  it("no step of any action, and no smaller step of desk work, looks like a workout to the board", () => {
    const steps = [...STAGES.flatMap((s) => earnAction([opp("x", s)]).steps)];
    for (const t of ["Build an AI application", "Find clients", "Write proposal", "Study machine learning", "Reply to the email", "Code for 60 minutes", "Tidy the desk", "Read for 20 minutes"]) steps.push(smallerStep(t));
    expect(steps.filter(looksLikeWorkout)).toEqual([]);
    expect(looksLikeWorkout("Make it run end to end")).toBe(true); // why that name was changed
  });
});

describe("what is in the way", () => {
  it("never makes a promise longer, and only 'no longer important' lets it go", () => {
    for (const r of REASONS) {
      const a = adapt(r, 120);
      expect(a.minutes).toBeLessThanOrEqual(120);
      expect(a.drop).toBe(r === "not_important");
      expect(a.say).not.toMatch(/\b(fail|lazy|should have|again\?|disappoint)/i);
    }
    expect(adapt("no_time", 120).minutes).toBe(30);
    expect(adapt("low_energy", 120).minutes).toBe(15);
    expect(adapt("no_time", 20).minutes).toBe(20);
  });
});

describe("the morning memory", () => {
  it("about a promise from an earlier day: what you promised, where you stopped, what is next", () => {
    expect(promiseMorning({ title: "Build client demo", madeBefore: true }, ["Build one working feature"], "Make it work end to end")).toEqual([
      "You promised: Build client demo",
      "Done: Build one working feature",
      "Next: Make it work end to end",
    ]);
    expect(promiseMorning({ title: "Build client demo", madeBefore: true }, [], "Build one working feature")).toEqual(["You promised: Build client demo", "Next: Build one working feature"]);
  });

  it("says nothing about a promise made today, or none", () => {
    expect(promiseMorning({ title: "Build client demo", madeBefore: false }, [], null)).toEqual([]);
    expect(promiseMorning(null, [], null)).toEqual([]);
  });
});

const DAY: Fixture["tasks"] = [
  { title: "Code for 60 minutes", pillar: "mental", minutes: 60 },
  { title: "Complete a gym workout", pillar: "physical", minutes: 45 },
  { title: "Build client demo", pillar: "financial", minutes: 120 },
  { title: "Build one working feature", pillar: "financial", minutes: 5 },
];
const at = async (hour: number): Promise<LifeToday> => makeEnv({ hour, tasks: DAY }).today();
const withFollow = (t: LifeToday, f: Partial<FollowView>): LifeToday => {
  const id = (title: string) => t.tasks.find((x) => x.title === title)!.id;
  return {
    ...t,
    follow: {
      promise: { id: "p1", title: "Build client demo", why: "", doneWhen: "", forDate: t.date, atMinute: null, minutes: 120, taskId: id("Build client demo"), carried: 0, reason: null, madeBefore: false, opportunityId: null },
      done: [],
      next: "Build one working feature",
      openStep: null,
      ...f,
    },
  };
};

describe("one next action", () => {
  it("your promise comes before anything worth more points", async () => {
    const t = withFollow(await at(14), {});
    expect(nextStep(t)).toMatchObject({ title: "Build client demo", minutes: 120, why: "Start: Build one working feature" });
  });

  it("an open smaller step comes first; once it is done the promise is next, with the next step as its why", async () => {
    const base = await at(14);
    const step = base.tasks.find((x) => x.title === "Build one working feature")!;
    expect(nextStep(withFollow(base, { openStep: { taskId: step.id, title: step.title, parentTaskId: null } }))).toMatchObject({ id: step.id, minutes: 5 });
    const later = withFollow(base, { done: ["Build one working feature"], next: "Make it work end to end" });
    expect(nextStep(later)).toMatchObject({ title: "Build client demo", why: "Next: Make it work end to end" });
  });

  it("nothing is added while a timer runs, and a finished promise gives way to the usual order", async () => {
    const base = await at(14);
    const done = { ...base, tasks: base.tasks.map((x) => (x.title === "Build client demo" ? { ...x, done: true } : x)) };
    expect(nextStep(withFollow(done, {}))?.title).not.toBe("Build client demo");
    const timing = withFollow({ ...base, focus: { id: "f", status: "running", dailyQuestId: null, plannedSeconds: 1500, remainingSeconds: 900 } }, {});
    expect(nextStep(timing)).toBeNull();
  });

  it("the board always gets the task its buttons need, even with more than 8 tasks today", async () => {
    const many: Fixture["tasks"] = [...Array.from({ length: 10 }, (_, i) => ({ title: `Task ${i + 1}`, pillar: "mental" as const, minutes: 15 })), { title: "Build client demo", pillar: "financial", minutes: 120 }, { title: "Build one working feature", pillar: "financial", minutes: 5 }];
    const t = withFollow(await makeEnv({ hour: 14, tasks: many }).today(), {});
    const s = deviceState(t, new Date());
    expect(s.tasks).toHaveLength(8);
    expect(s.tasks.map((x) => x.id)).toContain(s.next!.id);
    expect(s.tasks.find((x) => x.id === s.next!.id)?.title).toBe("Build client demo");
  });

  it("long names on the board's list are cut at a word", async () => {
    const t = withFollow(await at(14), {});
    expect(deviceState(t, new Date()).tasks.map((x) => x.title)).toContain("Build one working");
  });
});
