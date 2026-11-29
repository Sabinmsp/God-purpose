import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { aiReplySchema, type AiReply } from "@/lib/shared/ai";
import { compatibleProviderFromEnv } from "./openai-compatible";

export interface AiTurn {
  role: "user" | "assistant";
  content: string;
}

export interface AiRequest {
  /** Stable instructions (cached). */
  system: string;
  /** Earlier turns, oldest first. */
  history: AiTurn[];
  /** Fresh game data for this turn, labelled as data. */
  context: string;
  message: string;
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  reply(req: AiRequest): Promise<AiReply>;
  /**
   * One round of the agent loop: the model either asks for tools or answers.
   * Providers without tool support leave this out and the chat uses `reply`.
   */
  step?(req: AgentStepRequest): Promise<AgentStepResult>;
}

// ── The agent loop's wire-neutral shapes ─────────────────────────────────
// The harness (agent.ts) only sees these. Each provider turns them into its
// own API format, so the loop itself never depends on one vendor's SDK.

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema for the tool's input. */
  inputSchema: { type: "object"; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
}

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export interface ToolResult {
  id: string;
  /** JSON text the model reads. */
  content: string;
  isError: boolean;
}

/** One finished round: what the model said (kept exactly as the provider returned it) and the tool results. */
export interface AgentTurn {
  assistant: unknown;
  results: ToolResult[] | null;
}

export interface AgentStepRequest extends AiRequest {
  tools: ToolSpec[];
  /** Rounds already completed in this player message, oldest first. */
  turns: AgentTurn[];
}

export interface AgentStepResult {
  stop: "tool_use" | "end_turn" | "pause" | "refusal" | "max_tokens";
  /** The text the model wrote this round (the final reply when stop is end_turn). */
  text: string;
  calls: ToolCall[];
  /** The provider's own record of this round, passed back unchanged next round. */
  raw: unknown;
}

export type AiErrorKind = "unavailable" | "rate_limited" | "refused" | "bad_output" | "auth" | "timeout";

export class AiError extends Error {
  constructor(
    public kind: AiErrorKind,
    message: string,
  ) {
    super(message);
  }
}

type Effort = "low" | "medium" | "high" | "xhigh" | "max";
const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

/** Models that accept the server-side refusal fallback in its "default" form. */
const FALLBACK_MODELS = new Set(["claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);

/** Claude through the official Anthropic SDK, with a schema-validated reply. */
export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic";
  constructor(
    private client: Anthropic,
    readonly model: string,
    private effort: Effort,
  ) {}

  async reply(req: AiRequest): Promise<AiReply> {
    const fallback = FALLBACK_MODELS.has(this.model);
    try {
      const res = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: 16000,
        ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        output_config: { effort: this.effort, format: betaZodOutputFormat(aiReplySchema) },
        system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
        messages: [
          ...req.history.map((t) => ({ role: t.role, content: t.content })),
          {
            role: "user" as const,
            content: [
              { type: "text" as const, text: req.context },
              { type: "text" as const, text: req.message },
            ],
          },
        ],
      });
      if (res.stop_reason === "refusal") {
        throw new AiError("refused", "The AI declined to answer that. Try rephrasing your question.");
      }
      if (!res.parsed_output) {
        throw new AiError("bad_output", res.stop_reason === "max_tokens" ? "The answer was too long — try a narrower question." : "The AI's answer couldn't be read. Please try again.");
      }
      return res.parsed_output;
    } catch (err) {
      if (err instanceof AiError) throw err;
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        throw new AiError("auth", "The AI provider rejected the server's credentials. Check ANTHROPIC_API_KEY.");
      }
      if (err instanceof Anthropic.RateLimitError) throw new AiError("rate_limited", "The AI is busy right now. Please try again in a minute.");
      if (err instanceof Anthropic.APIConnectionTimeoutError) throw new AiError("timeout", "The AI took too long to answer. Please try again.");
      if (err instanceof Anthropic.APIConnectionError) throw new AiError("unavailable", "Couldn't reach the AI service. Check your connection and try again.");
      if (err instanceof Anthropic.APIError) {
        console.error("[ai] provider error", err.status, err.message);
        throw new AiError("unavailable", "The AI service had a problem. Please try again shortly.");
      }
      console.error("[ai] unexpected error", err);
      throw new AiError("unavailable", "Something went wrong talking to the AI.");
    }
  }

  /**
   * One round of the agent loop on the Messages API. The model's content
   * blocks (thinking, text, tool_use) go back unchanged on the next round,
   * as the API requires; the harness only adds tool_result blocks.
   */
  async step(req: AgentStepRequest): Promise<AgentStepResult> {
    const fallback = FALLBACK_MODELS.has(this.model);
    const messages: Anthropic.Beta.BetaMessageParam[] = [
      ...req.history.map((t) => ({ role: t.role, content: t.content })),
      {
        role: "user",
        content: [
          { type: "text", text: req.context },
          { type: "text", text: req.message },
        ],
      },
    ];
    for (const turn of req.turns) {
      messages.push({ role: "assistant", content: turn.assistant as Anthropic.Beta.BetaContentBlockParam[] });
      if (turn.results) {
        // Every result of a round goes back in one user message.
        messages.push({
          role: "user",
          content: turn.results.map((r) => ({ type: "tool_result" as const, tool_use_id: r.id, content: r.content, is_error: r.isError })),
        });
      }
    }
    try {
      const res = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 16000,
        ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        output_config: { effort: this.effort },
        // Tools render first, then the system prompt; both are fixed per thread, so they are cached together.
        tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema, strict: true })),
        system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
        messages,
      });
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
      const calls = res.content.flatMap((b) => (b.type === "tool_use" ? [{ id: b.id, name: b.name, input: b.input }] : []));
      const stop: AgentStepResult["stop"] =
        res.stop_reason === "refusal"
          ? "refusal"
          : res.stop_reason === "max_tokens" || res.stop_reason === "model_context_window_exceeded"
            ? "max_tokens"
            : res.stop_reason === "pause_turn"
              ? "pause"
              : res.stop_reason === "tool_use" && calls.length
                ? "tool_use"
                : "end_turn";
      return { stop, text, calls, raw: res.content };
    } catch (err) {
      throw toAiError(err);
    }
  }
}

/** Anthropic's error classes mapped to the chat's own error kinds. */
function toAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new AiError("auth", "The AI provider rejected the server's credentials. Check ANTHROPIC_API_KEY.");
  }
  if (err instanceof Anthropic.RateLimitError) return new AiError("rate_limited", "The AI is busy right now. Please try again in a minute.");
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new AiError("timeout", "The AI took too long to answer. Please try again.");
  if (err instanceof Anthropic.APIConnectionError) return new AiError("unavailable", "Couldn't reach the AI service. Check your connection and try again.");
  if (err instanceof Anthropic.APIError) {
    console.error("[ai] provider error", err.status, err.message);
    return new AiError("unavailable", "The AI service had a problem. Please try again shortly.");
  }
  console.error("[ai] unexpected error", err);
  return new AiError("unavailable", "Something went wrong talking to the AI.");
}

/**
 * Tries the main provider, and when it fails (busy, down, slow, misconfigured) asks the backup instead.
 * A refusal is an answer, not an outage, so it is never retried elsewhere.
 */
export class FallbackProvider implements AiProvider {
  constructor(
    private primary: AiProvider,
    private backup: AiProvider,
  ) {}

  get name() {
    return `${this.primary.name} (backup: ${this.backup.name})`;
  }

  get model() {
    return this.primary.model;
  }

  /**
   * Tool rounds stay on the main provider: a conversation's tool calls can't
   * move to another model halfway. If it is down, the chat service answers
   * through `reply` instead, which does use the backup.
   */
  get step() {
    return this.primary.step?.bind(this.primary);
  }

  async reply(req: AiRequest): Promise<AiReply> {
    let first: AiError;
    try {
      return await this.primary.reply(req);
    } catch (err) {
      if (!(err instanceof AiError) || err.kind === "refused") throw err;
      first = err;
    }
    console.warn(`[ai] ${this.primary.name} failed (${first.kind}); trying ${this.backup.name}`);
    try {
      return await this.backup.reply(req);
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      console.error(`[ai] backup ${this.backup.name} also failed (${err.kind}): ${err.message}`);
      if (first.kind === "rate_limited" && err.kind === "rate_limited") {
        throw new AiError("rate_limited", "Both free AIs are at their limit right now. Wait a minute and try again.");
      }
      throw new AiError(err.kind, `${first.message} The backup AI also failed: ${err.message}`);
    }
  }
}

let override: AiProvider | null | undefined;

/** Tests inject a provider here; `undefined` restores the configured one. */
export function setAiProvider(provider: AiProvider | null | undefined) {
  override = provider;
}

/**
 * The configured provider, or null when no credentials are set. Everything is
 * read from server-only environment variables:
 *   AI_PROVIDER        anthropic (default) | groq | openrouter | ollama | openai-compatible
 *   ANTHROPIC_API_KEY  required for anthropic
 *   AI_MODEL           default claude-opus-5-5 (anthropic); see openai-compatible.ts for the others
 *   AI_EFFORT          low | medium (default) | high | xhigh | max (anthropic only)
 *   AI_API_KEY         key for groq / openrouter / openai-compatible
 *   AI_BASE_URL        endpoint for openai-compatible, or to override a preset
 *   AI_FALLBACK        optional backup provider, tried when the main one fails (e.g. openrouter)
 *   AI_FALLBACK_API_KEY / AI_FALLBACK_MODEL / AI_FALLBACK_BASE_URL   the backup's own settings
 */
export function getAiProvider(): AiProvider | null {
  if (override !== undefined) return override;
  const name = configuredProviderName();
  const primary = providerFromEnv(name, "primary");
  const backupName = (process.env.AI_FALLBACK ?? "").trim().toLowerCase();
  const backup = backupName && backupName !== name ? providerFromEnv(backupName, "fallback") : null;
  if (primary && backup) return new FallbackProvider(primary, backup);
  // If only one of the two is set up, the chat still works with that one.
  return primary ?? backup;
}

function providerFromEnv(name: string, role: "primary" | "fallback"): AiProvider | null {
  if (name !== "anthropic") return compatibleProviderFromEnv(name, role);
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return null;
  const effortEnv = (process.env.AI_EFFORT ?? "medium") as Effort;
  const effort = EFFORTS.includes(effortEnv) ? effortEnv : "medium";
  const model = (role === "primary" ? process.env.AI_MODEL : process.env.AI_FALLBACK_MODEL) || "claude-opus-5-5";
  return new AnthropicProvider(new Anthropic({ timeout: 90_000, maxRetries: 1 }), model, effort);
}

export function configuredProviderName() {
  return (process.env.AI_PROVIDER ?? "anthropic").toLowerCase();
}
