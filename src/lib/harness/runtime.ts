/**
 * Runs one agent safely. The RunContext is the only way an agent can reach data or skills,
 * so permissions, step limits and the audit trail are enforced in one place.
 */
import { recommendationSchema, type AgentRunTrace, type AgentSpec, type Evidence, type Recommendation, type RecKind, type SkillSpec } from "./types";
import type { ModelCaller } from "./provider";
import { SKILLS, SKILL_OUTPUT, type SkillIO, type SkillName } from "./skills";
import { TOOLS, type ToolArgs, type ToolEnv, type ToolName, type ToolOutputs } from "./tools";

export class PermissionDenied extends Error {}
export class StepLimitError extends Error {}

/** What an agent proposes. The runtime adds the id, the owner and the expiry. */
export interface RecDraft {
  kind: RecKind;
  action: string;
  reason: string;
  evidenceIds: string[];
  goal: string;
  estimatedMinutes: number;
  priority: Recommendation["priority"];
  confidence: number;
  requiresConfirmation?: boolean;
  taskId?: string | null;
  payload?: unknown;
  /** Distinguishes recommendations of the same kind on the same day. */
  key?: string;
  /** How long it stays useful. Defaults to two hours. */
  ttlMinutes?: number;
}

const short = (v: unknown) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 160 ? `${s.slice(0, 157)}...` : s;
};

export class RunContext {
  readonly skills: AgentRunTrace["skills"] = [];
  readonly tools: AgentRunTrace["tools"] = [];
  readonly evidence = new Map<string, Evidence>();
  steps = 0;

  constructor(
    readonly spec: AgentSpec,
    readonly env: ToolEnv,
    readonly llm: ModelCaller,
    readonly skillSpecs: Map<string, SkillSpec>,
    readonly maxSteps = 30,
  ) {}

  private step() {
    if (++this.steps > this.maxSteps) throw new StepLimitError(`Step limit of ${this.maxSteps} reached`);
  }

  async tool<N extends ToolName>(name: N, args: ToolArgs = {}): Promise<ToolOutputs[N]> {
    this.step();
    const started = Date.now();
    if (!this.spec.tools.includes(name)) {
      this.tools.push({ tool: name, args, ok: false, denied: true, ms: 0, error: `${this.spec.id} may not use ${name}` });
      throw new PermissionDenied(`${this.spec.id} may not use the tool ${name}`);
    }
    try {
      const res = await (TOOLS[name] as { run(env: ToolEnv, args: ToolArgs): Promise<{ data: ToolOutputs[N]; evidence: Evidence[] }> }).run(this.env, args);
      for (const e of res.evidence) this.evidence.set(e.id, e);
      this.tools.push({ tool: name, args, ok: true, denied: false, ms: Date.now() - started, error: null });
      return res.data;
    } catch (err) {
      this.tools.push({ tool: name, args, ok: false, denied: false, ms: Date.now() - started, error: err instanceof Error ? err.message : "failed" });
      throw err;
    }
  }

  async skill<N extends SkillName>(name: N, input: SkillIO[N][0]): Promise<SkillIO[N][1]> {
    this.step();
    const started = Date.now();
    if (!this.spec.skills.includes(name)) {
      this.skills.push({ skill: name, ok: false, denied: true, ms: 0, summary: null, error: `${this.spec.id} may not use ${name}` });
      throw new PermissionDenied(`${this.spec.id} may not use the skill ${name}`);
    }
    try {
      const raw = await (SKILLS[name] as (i: unknown, e: { llm: ModelCaller; specs: Map<string, SkillSpec> }) => unknown)(input, { llm: this.llm, specs: this.skillSpecs });
      const parsed = SKILL_OUTPUT[name].safeParse(raw);
      if (!parsed.success) throw new Error(`Invalid output from ${name}: ${parsed.error.issues[0]?.message ?? "bad shape"}`);
      this.skills.push({ skill: name, ok: true, denied: false, ms: Date.now() - started, summary: short(parsed.data), error: null });
      return parsed.data as SkillIO[N][1];
    } catch (err) {
      this.skills.push({ skill: name, ok: false, denied: false, ms: Date.now() - started, summary: null, error: err instanceof Error ? err.message : "failed" });
      throw err;
    }
  }
}

export interface RunOptions {
  maxSteps?: number;
}

/** Day key for stable ids, so running twice never creates the same suggestion twice. */
export function toRecommendation(spec: AgentSpec, d: RecDraft, env: ToolEnv): Recommendation {
  const ttl = (d.ttlMinutes ?? 120) * 60_000;
  return {
    id: `${spec.id}:${d.kind}:${d.key ?? d.taskId ?? "-"}:${env.date}`,
    agentId: spec.id,
    kind: d.kind,
    action: d.action,
    reason: d.reason,
    evidenceIds: d.evidenceIds,
    goal: d.goal,
    estimatedMinutes: d.estimatedMinutes,
    priority: d.priority,
    confidence: d.confidence,
    requiresConfirmation: d.requiresConfirmation ?? false,
    expiresAt: new Date(env.now + ttl).toISOString(),
    taskId: d.taskId ?? null,
    payload: d.payload,
  };
}

/**
 * Run an agent's behaviour, then check what it proposed: valid shape, and every evidence ID
 * must be something this agent actually read. Anything else is dropped and recorded.
 */
export async function runAgent(
  spec: AgentSpec,
  behaviour: (h: RunContext) => Promise<RecDraft[]>,
  env: ToolEnv,
  llm: ModelCaller,
  skillSpecs: Map<string, SkillSpec>,
  opts: RunOptions = {},
): Promise<AgentRunTrace> {
  const h = new RunContext(spec, env, llm, skillSpecs, opts.maxSteps);
  const before = { in: llm.tokensIn, out: llm.tokensOut, cost: llm.costMicros, retries: llm.retries, calls: llm.calls };
  const base = () => ({
    agentId: spec.id,
    steps: h.steps,
    evidenceIds: [...h.evidence.keys()],
    evidence: [...h.evidence.values()],
    skills: h.skills,
    tools: h.tools,
    tokensIn: llm.tokensIn - before.in,
    tokensOut: llm.tokensOut - before.out,
    costMicros: llm.costMicros - before.cost,
    retries: llm.retries - before.retries,
    mode: (llm.calls > before.calls ? "llm" : "deterministic") as "llm" | "deterministic",
    model: llm.calls > before.calls ? (llm.provider?.model ?? null) : null,
  });

  let drafts: RecDraft[];
  try {
    drafts = await behaviour(h);
  } catch (err) {
    return { ...base(), status: "failed", error: err instanceof Error ? err.message : "The agent failed", recommendations: [] };
  }

  const recommendations: Recommendation[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const d of drafts) {
    const parsed = recommendationSchema.safeParse(toRecommendation(spec, d, env));
    if (!parsed.success) {
      problems.push(`Dropped "${d.action.slice(0, 40)}": ${parsed.error.issues[0]?.message ?? "invalid"}`);
      continue;
    }
    const missing = parsed.data.evidenceIds.filter((id) => !h.evidence.has(id));
    if (missing.length) {
      problems.push(`Dropped "${d.action.slice(0, 40)}": cites evidence it never read (${missing[0]})`);
      continue;
    }
    if (seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    recommendations.push(parsed.data);
  }
  return { ...base(), status: problems.length ? "degraded" : "succeeded", error: problems.length ? problems.join("; ") : null, recommendations };
}
