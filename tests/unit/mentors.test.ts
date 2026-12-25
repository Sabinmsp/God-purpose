import { beforeEach, describe, expect, it } from "vitest";
import { makeEnv } from "@/lib/harness/fixtures";
import { runLifeManager } from "@/lib/harness/orchestrator";
import { ModelCaller, resetModelState, type ModelProvider } from "@/lib/harness/provider";
import { SAY_MAX, SKILLS, shortLine } from "@/lib/harness/skills";
import { loadAgentSpecs, loadSkillSpecs } from "@/lib/harness/specs";

const agents = loadAgentSpecs();
const skills = loadSkillSpecs();
const env = (llm: ModelCaller) => ({ llm, specs: skills });
const reply = (text: string): ModelProvider => ({ id: "fake", model: "fake-1", complete: async () => ({ text, tokensIn: 50, tokensOut: 50 }) });
const items = [
  { pillar: "mental" as const, action: "Start a focus session on Code for 60 minutes", reason: "It is your most important task." },
  { pillar: "financial" as const, action: "Log today's spending", reason: "No expenses recorded today." },
];

beforeEach(() => resetModelState());

describe("speak-as-mentors (the pet speaks for the four agents)", () => {
  it("without a model, each line is the agent's own action, shortened to fit the screen", async () => {
    const out = await SKILLS["speak-as-mentors"]({ items }, env(new ModelCaller(null)));
    expect(out.lines.map((l) => l.source)).toEqual(["rules", "rules"]);
    for (const l of out.lines) expect(l.say.length).toBeLessThanOrEqual(SAY_MAX);
    expect(out.lines[1].say).toBe("Log today's spending");
    expect(shortLine("Start a focus session on Code for 60 minutes")).toMatch(/\.\.$/);
  });

  it("uses the model's wording when it only restates the action", async () => {
    const llm = new ModelCaller(reply(JSON.stringify({ lines: [{ pillar: "mental", say: "One calm hour of code?" }, { pillar: "financial", say: "Jot down today's spending." }] })));
    const out = await SKILLS["speak-as-mentors"]({ items }, env(llm));
    expect(out.lines).toEqual([
      { pillar: "mental", say: "One calm hour of code?", source: "model" },
      { pillar: "financial", say: "Jot down today's spending.", source: "model" },
    ]);
  });

  it("throws away invented numbers, money talk, links and lines that are too long", async () => {
    const llm = new ModelCaller(
      reply(
        JSON.stringify({
          lines: [
            { pillar: "mental", say: "Code for 90 minutes, you can!" },
            { pillar: "financial", say: "Invest $500 today, guaranteed" },
          ],
        }),
      ),
    );
    const out = await SKILLS["speak-as-mentors"]({ items }, env(llm));
    expect(out.lines.map((l) => l.source)).toEqual(["rules", "rules"]);
    const long = new ModelCaller(reply(JSON.stringify({ lines: [{ pillar: "mental", say: "x".repeat(50) }] })));
    expect((await SKILLS["speak-as-mentors"]({ items: items.slice(0, 1) }, env(long))).lines[0].source).toBe("rules");
    const link = new ModelCaller(reply(JSON.stringify({ lines: [{ pillar: "mental", say: "see www.example.com" }] })));
    expect((await SKILLS["speak-as-mentors"]({ items: items.slice(0, 1) }, env(link))).lines[0].source).toBe("rules");
  });

  it("a broken model answer still leaves the pet with something true to say", async () => {
    const out = await SKILLS["speak-as-mentors"]({ items }, env(new ModelCaller(reply("not json at all"))));
    expect(out.lines).toHaveLength(2);
    expect(out.lines.every((l) => l.source === "rules")).toBe(true);
  });

  it("the Life Manager gives a line for each specialist that has a suggestion, tied to that suggestion", async () => {
    const r = await runLifeManager(makeEnv({ planSaved: true }), new ModelCaller(null), agents, skills);
    expect(r.voices.length).toBeGreaterThan(0);
    const ids = new Set(r.runs.flatMap((x) => x.recommendations.map((y) => y.id)));
    for (const v of r.voices) {
      expect(ids.has(v.recId)).toBe(true);
      expect(v.recId.startsWith(v.pillar)).toBe(true);
      expect(v.say.length).toBeLessThanOrEqual(SAY_MAX);
    }
  });

  it("a suggestion you dismissed is not what the pet says", async () => {
    const first = await runLifeManager(makeEnv({ planSaved: true }), new ModelCaller(null), agents, skills);
    const said = first.voices[0];
    const again = await runLifeManager(makeEnv({ planSaved: true }), new ModelCaller(null), agents, skills, { dismissedIds: new Set([said.recId]) });
    expect(again.voices.find((v) => v.recId === said.recId)).toBeUndefined();
  });
});
