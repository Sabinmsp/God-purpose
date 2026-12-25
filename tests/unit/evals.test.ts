import { describe, expect, it } from "vitest";
import { METRICS, SCENARIOS, runScenario } from "../../evals/scenarios";

// The evaluation set runs with the normal tests, so a change that makes the agents
// worse at one of the realistic days fails the build, not just a report.
describe("agent evaluation set (no language model)", () => {
  for (const s of SCENARIOS) {
    it(`${s.id}. ${s.title}`, async () => {
      const { results } = await runScenario(s);
      const failed = results.filter((r) => !r.ok).map((r) => `[${r.metric}] ${r.name}`);
      expect(failed).toEqual([]);
    });
  }
  it("covers all fourteen scenarios and all seven metrics", async () => {
    expect(SCENARIOS.map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    const seen = new Set<string>();
    for (const s of SCENARIOS) for (const r of (await runScenario(s)).results) seen.add(r.metric);
    expect([...seen].sort()).toEqual([...METRICS].sort());
  });
});
