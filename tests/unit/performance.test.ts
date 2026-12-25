import { describe, expect, it } from "vitest";
import { makeEnv } from "@/lib/harness/fixtures";
import { runLifeManager } from "@/lib/harness/orchestrator";
import { ModelCaller } from "@/lib/harness/provider";
import { loadAgentSpecs, loadSkillSpecs } from "@/lib/harness/specs";
import { classify } from "@/lib/shared/lifeos/activity";
import { computeScore, pathToHundred } from "@/lib/shared/lifeos/score";

// Generous limits: these catch accidental O(n^2) or runaway loops, not small slowdowns.
describe("performance", () => {
  it("a whole agent run (5 agents) takes well under 50 ms on average", async () => {
    const agents = loadAgentSpecs();
    const skills = loadSkillSpecs();
    const env = makeEnv({ planSaved: true, tracking: { enabled: true, recent: [["building", "Code", 30], ["distraction", "reddit.com", 6]] }, focus: { taskTitle: "Study TypeScript for 25 min" } });
    await runLifeManager(env, new ModelCaller(null), agents, skills);
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) await runLifeManager(env, new ModelCaller(null), agents, skills);
    expect((performance.now() - t0) / 100).toBeLessThan(50);
  });

  it("a very full day (60 tasks) still scores and plans quickly", () => {
    const tasks = Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, title: `Task ${i}`, pillar: (["mental", "physical", "spiritual", "financial"] as const)[i % 4], done: i % 3 === 0, planned: true, importance: 1 + (i % 3), minutes: 10 + (i % 5) * 10, autoOnly: false }));
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) {
      const input = { tasks, focusMinutes: 20, focusTargetMinutes: 50, balance: null };
      computeScore(input);
      pathToHundred(input, 240);
    }
    expect((performance.now() - t0) / 200).toBeLessThan(25);
  });

  it("classifying a day of window events is fast", () => {
    const t0 = performance.now();
    for (let i = 0; i < 20_000; i++) classify({ app: "Google Chrome", title: `Page ${i} tutorial`, domain: i % 2 ? "youtube.com" : "github.com" });
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("agent work is bounded: no agent exceeds its step limit on a busy day", async () => {
    const env = makeEnv({ planSaved: true, tasks: Array.from({ length: 40 }, (_, i) => ({ title: `Task ${i} for 20 min`, pillar: (["mental", "physical", "spiritual", "financial"] as const)[i % 4] })) });
    const r = await runLifeManager(env, new ModelCaller(null), loadAgentSpecs(), loadSkillSpecs());
    for (const run of r.runs) expect(run.steps).toBeLessThanOrEqual(30);
  });
});
