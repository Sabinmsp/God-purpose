import { describe, expect, it } from "vitest";
import {
  computeScore,
  estimateMinutes,
  pathToHundred,
  petEnergy,
  petState,
  type PetInput,
  type ScoreInput,
  type ScoreTask,
} from "@/lib/shared/lifeos/score";
import type { Pillar } from "@/lib/shared/pillars";
import { parseContextFile } from "@/lib/shared/lifeos/context-file";

const task = (id: string, pillar: Pillar, over: Partial<ScoreTask> = {}): ScoreTask => ({
  id, title: id, pillar, done: false, planned: true, importance: 2, minutes: 20, autoOnly: false, ...over,
});
const four = (done: boolean) => [
  task("m", "mental", { done }), task("p", "physical", { done }), task("s", "spiritual", { done }), task("f", "financial", { done }),
];
const day = (over: Partial<ScoreInput> = {}): ScoreInput => ({
  tasks: four(false), focusMinutes: 0, focusTargetMinutes: 50, balance: null, ...over,
});

describe("score", () => {
  it("is 0 on an untouched day and 100 when the chosen commitments are done", () => {
    expect(computeScore(day()).score).toBe(0);
    expect(computeScore(day({ tasks: four(true), focusMinutes: 50 })).score).toBe(100);
  });

  it("marks the score provisional when there is no activity tracker, without treating it as failure", () => {
    const s = computeScore(day({ tasks: four(true), focusMinutes: 50 }));
    expect(s.coverage).toBe(90);
    expect(s.provisional).toBe(true);
    expect(s.parts.find((p) => p.key === "balance")?.earned).toBeNull();
  });

  it("includes digital balance once there is data", () => {
    const on = day({ tasks: four(true), focusMinutes: 50, balance: { distractionMinutes: 30, budgetMinutes: 60 } });
    expect(computeScore(on)).toMatchObject({ score: 100, coverage: 100, provisional: false });
    const over = { ...on, balance: { distractionMinutes: 120, budgetMinutes: 60 } };
    expect(computeScore(over).score).toBe(90);
  });

  it("caps focus at the target: working more is not rewarded", () => {
    expect(computeScore(day({ focusMinutes: 500 })).score).toBe(computeScore(day({ focusMinutes: 50 })).score);
  });

  it("weighs importance, so trivial tasks can't outscore an important one", () => {
    const tasks = [task("big", "mental", { importance: 3, done: true }), task("a", "mental", { importance: 1 }), task("b", "mental", { importance: 1 })];
    expect(computeScore(day({ tasks })).parts[0].earned).toBeCloseTo(24);
  });

  it("counts a pillar once however many quests are done in it", () => {
    const tasks = [task("a", "mental", { done: true }), task("b", "mental", { done: true })];
    expect(computeScore(day({ tasks })).parts.find((p) => p.key === "wins")?.earned).toBe(7.5);
  });

  it("leaves out parts that don't apply instead of scoring them zero", () => {
    const s = computeScore(day({ tasks: four(true).map((t) => ({ ...t, planned: false })), focusTargetMinutes: 0 }));
    expect(s).toMatchObject({ score: 100, coverage: 30 });
  });
});

describe("path to 100", () => {
  it("lists steps whose points add up to exactly what is missing", () => {
    const p = pathToHundred(day(), 600);
    expect(p.steps).toHaveLength(5);
    expect(p.steps.reduce((n, s) => n + s.points, 0)).toBe(100);
    expect(p.realistic).toBe(true);
    expect(p.trimmed).toBeNull();
  });

  it("adds the quickest quest for a pillar with no commitment", () => {
    const tasks = [task("m", "mental"), task("slow", "physical", { planned: false, minutes: 60 }), task("quick", "physical", { planned: false, minutes: 5 })];
    const ids = pathToHundred(day({ tasks }), 600).steps.map((s) => s.id);
    expect(ids).toContain("quick");
    expect(ids).not.toContain("slow");
  });

  it("does not count focus time on top of task time", () => {
    expect(pathToHundred(day(), 600).neededMinutes).toBe(80);
  });

  it("offers a smaller plan when there isn't time, instead of asking for overwork", () => {
    const p = pathToHundred(day(), 45);
    expect(p.realistic).toBe(false);
    expect(p.trimmed!.stepIds.length).toBeGreaterThan(0);
    expect(p.trimmed!.score).toBeLessThan(100);
  });
});

describe("poodle", () => {
  const pet = (over: Partial<PetInput> = {}): PetInput => ({
    hour: 14, focus: null, secondsSinceLastWin: null, score: computeScore(day()), tasksDone: 0, focusSessions: 0, balance: null, ...over,
  });

  it("follows its rules in order", () => {
    expect(petState(pet())).toBe("idle");
    expect(petState(pet({ focus: "running", hour: 23 }))).toBe("focused");
    expect(petState(pet({ secondsSinceLastWin: 5 }))).toBe("celebrating");
    expect(petState(pet({ hour: 2 }))).toBe("sleeping");
    expect(petState(pet({ focus: "paused" }))).toBe("resting");
    expect(petState(pet({ score: computeScore(day({ tasks: four(true) })) }))).toBe("happy");
    expect(petState(pet({ balance: { distractionMinutes: 90, budgetMinutes: 60 } }))).toBe("grumpy");
  });

  it("is never grumpy just because there is no computer data", () => {
    expect(petState(pet({ balance: null }))).not.toBe("grumpy");
  });

  it("uses the firmware's energy rules", () => {
    expect(petEnergy(pet())).toBe(50);
    const oneTask = computeScore(day({ tasks: [task("m", "mental", { done: true })] }));
    expect(petEnergy(pet({ score: oneTask, tasksDone: 1 }))).toBe(85);
  });

  it("estimates minutes from the title", () => {
    expect(estimateMinutes("Read for 20 minutes")).toBe(20);
    expect(estimateMinutes("Complete a gym workout")).toBe(45);
    expect(estimateMinutes("Record today's expenses")).toBe(15);
  });
});

describe("context file", () => {
  it("reads facts under known headings and ignores everything else", () => {
    const text = "# Me\nintro\n## value\n- Be intentional\nnot a bullet\n## nonsense\n- skipped\n## routine\n- Gym in the morning\n";
    expect(parseContextFile(text)).toEqual([
      { kind: "value", body: "Be intentional" },
      { kind: "routine", body: "Gym in the morning" },
    ]);
  });
});
