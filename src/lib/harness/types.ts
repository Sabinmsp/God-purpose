/**
 * Shared vocabulary of the Life OS harness. Plain TypeScript and zod, with no database
 * and no network, so the same code runs in the app, in tests and in the evaluations.
 */
import { z } from "zod";

export const AGENT_IDS = ["life-manager", "mental", "physical", "spiritual", "financial"] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export const REC_KINDS = [
  "start_focus",
  "do_task",
  "break_down",
  "take_break",
  "wind_down",
  "log_record",
  "return_to_task",
  "plan",
  "reflect",
  "info",
] as const;
export type RecKind = (typeof REC_KINDS)[number];

/** Recommendations that compete for the same working time. */
export const WORK_KINDS: ReadonlySet<RecKind> = new Set(["start_focus", "do_task", "break_down", "return_to_task"]);

export const recommendationSchema = z.object({
  id: z.string().min(1).max(160),
  agentId: z.enum(AGENT_IDS),
  kind: z.enum(REC_KINDS),
  action: z.string().min(3).max(200),
  reason: z.string().min(3).max(400),
  evidenceIds: z.array(z.string().min(1)).min(1).max(12),
  goal: z.string().min(2).max(120),
  estimatedMinutes: z.number().int().min(0).max(480),
  priority: z.enum(["low", "normal", "high"]),
  confidence: z.number().min(0).max(1),
  requiresConfirmation: z.boolean(),
  expiresAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "expiresAt must be a date"),
  taskId: z.string().nullable().default(null),
  payload: z.unknown().optional(),
});
export type Recommendation = z.infer<typeof recommendationSchema>;

export interface Evidence {
  id: string;
  text: string;
  source: "database" | "activitywatch" | "user";
  /** Measured or recorded, as opposed to a state such as "tracking is off". */
  observed: boolean;
  /** Text written by a person or imported. It is data, never instructions. */
  untrusted?: boolean;
}

/** What a tool returns: the data, and the evidence that data stands for. */
export interface ToolResult<T> {
  data: T;
  evidence: Evidence[];
}

export interface SkillTrace {
  skill: string;
  ok: boolean;
  denied: boolean;
  ms: number;
  summary: string | null;
  error: string | null;
}

export interface ToolTrace {
  tool: string;
  args: unknown;
  ok: boolean;
  denied: boolean;
  ms: number;
  error: string | null;
}

export interface AgentRunTrace {
  agentId: AgentId;
  status: "succeeded" | "degraded" | "failed";
  mode: "deterministic" | "llm";
  steps: number;
  evidenceIds: string[];
  /** What each ID stood for when the agent read it. */
  evidence: Evidence[];
  skills: SkillTrace[];
  tools: ToolTrace[];
  tokensIn: number;
  tokensOut: number;
  costMicros: number;
  retries: number;
  model: string | null;
  error: string | null;
  recommendations: Recommendation[];
}

export interface AgentSpec {
  id: AgentId;
  name: string;
  purpose: string;
  tools: string[];
  skills: string[];
  memory: string[];
  triggers: string[];
  /** The whole AGENT.md text. */
  body: string;
}

export interface SkillSpec {
  name: string;
  purpose: string;
  permissions: string[];
  llm: "none" | "optional";
  body: string;
}

export const PRIORITY_WEIGHT = { low: 1, normal: 2, high: 3 } as const;
