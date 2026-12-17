import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseFrontmatter } from "./frontmatter";
import { AGENT_IDS, type AgentId, type AgentSpec, type SkillSpec } from "./types";

/** The AGENT.md / SKILL.md files that define the runtime agents. They live in the repo's lifeos/ folder. */
export const LIFEOS_DIR = process.env.LIFEOS_DIR ?? path.join(process.cwd(), "lifeos");

export const AGENT_HEADINGS = [
  "Responsibilities",
  "Context requirements",
  "Output schema",
  "Escalation rules",
  "Prohibited actions",
  "Failure handling",
  "Evaluation criteria",
];
export const SKILL_HEADINGS = [
  "When to invoke",
  "Required inputs",
  "Permissions",
  "Procedure",
  "Output schema",
  "Validation",
  "Failure behaviour",
  "Examples",
  "Evaluation cases",
];

const list = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

let agents: Map<AgentId, AgentSpec> | null = null;
let skills: Map<string, SkillSpec> | null = null;

export function loadAgentSpecs(dir = LIFEOS_DIR): Map<AgentId, AgentSpec> {
  if (agents && dir === LIFEOS_DIR) return agents;
  const out = new Map<AgentId, AgentSpec>();
  for (const id of AGENT_IDS) {
    const { data, body } = parseFrontmatter(readFileSync(path.join(dir, "agents", id, "AGENT.md"), "utf8"));
    out.set(id, {
      id,
      name: String(data.name ?? id),
      purpose: String(data.purpose ?? ""),
      tools: list(data.tools),
      skills: list(data.skills),
      memory: list(data.memory),
      triggers: list(data.triggers),
      body,
    });
  }
  if (dir === LIFEOS_DIR) agents = out;
  return out;
}

export function loadSkillSpecs(dir = LIFEOS_DIR): Map<string, SkillSpec> {
  if (skills && dir === LIFEOS_DIR) return skills;
  const out = new Map<string, SkillSpec>();
  for (const name of readdirSync(path.join(dir, "skills"))) {
    let text: string;
    try {
      text = readFileSync(path.join(dir, "skills", name, "SKILL.md"), "utf8");
    } catch {
      continue;
    }
    const { data, body } = parseFrontmatter(text);
    out.set(String(data.name ?? name), {
      name: String(data.name ?? name),
      purpose: String(data.purpose ?? ""),
      permissions: list(data.permissions),
      llm: data.llm === "optional" ? "optional" : "none",
      body,
    });
  }
  if (dir === LIFEOS_DIR) skills = out;
  return out;
}
