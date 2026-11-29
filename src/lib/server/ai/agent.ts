import "server-only";
import type { AiActionView, AiProposalView } from "@/lib/shared/ai";
import { AiError, type AgentStepResult, type AgentTurn, type AiProvider, type AiRequest, type ToolResult } from "./provider";
import { TOOL_SPECS, runTool, type ToolContext } from "./tools";

/**
 * The agent loop (the "harness"). It is deliberately small:
 *
 *   1. send the conversation + tools to the model
 *   2. if the model asks for tools, run each one for the signed-in player
 *      (validated, logged) and send the real results back
 *   3. repeat until the model answers in words, or the round limit is hit
 *
 * The model decides WHAT to do; this code decides WHETHER it is allowed and
 * does it. Nothing the model writes changes the game except through a tool
 * call that this loop ran.
 */

/** Enough for read → save goal → set step → remind → answer, with room to fix one error. */
export const MAX_ROUNDS = 6;

export interface AgentRun {
  text: string;
  actions: AiActionView[];
  proposals: AiProposalView[];
  rounds: number;
}

type StepProvider = AiProvider & { step: NonNullable<AiProvider["step"]> };
export const canUseTools = (p: AiProvider | null): p is StepProvider => Boolean(p?.step);

/** A plain account of what was really done, for when the model can't finish its reply. */
function doneSoFar(actions: AiActionView[]) {
  const done = actions.filter((a) => a.ok && a.tool !== "read_pillar");
  return done.length ? `Here's what I did before that:\n${done.map((a) => `- ${a.summary}`).join("\n")}` : "";
}

export async function runAgent(provider: StepProvider, req: AiRequest, tc: ToolContext): Promise<AgentRun> {
  const turns: AgentTurn[] = [];
  const actions: AiActionView[] = [];
  const finish = (text: string, rounds: number): AgentRun => ({ text, actions, proposals: tc.proposals, rounds });

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    let out: AgentStepResult;
    try {
      out = await provider.step({ ...req, tools: TOOL_SPECS, turns });
    } catch (err) {
      // Before anything happened, let the caller retry another way; after, report what did happen.
      if (!actions.length || !(err instanceof AiError)) throw err;
      return finish([err.message, doneSoFar(actions)].filter(Boolean).join("\n\n"), round);
    }

    if (out.stop === "refusal") {
      // A refusal can cut a tool call off halfway, so none of this round's calls are run.
      if (!actions.length) throw new AiError("refused", "The AI declined to answer that. Try rephrasing your question.");
      return finish(["I can't continue with that.", doneSoFar(actions)].filter(Boolean).join("\n\n"), round);
    }
    if (out.stop === "pause") {
      turns.push({ assistant: out.raw, results: null });
      continue;
    }
    if (out.stop === "max_tokens") {
      // Never run tools from a cut-off round: their input may be incomplete.
      return finish(out.text || ["My answer got cut off. Please ask again a bit more narrowly.", doneSoFar(actions)].filter(Boolean).join("\n\n"), round);
    }
    if (out.stop === "end_turn" || !out.calls.length) {
      return finish(out.text || doneSoFar(actions) || "Done.", round);
    }

    // The model asked for tools: run them in order, for this player only, and log each one.
    const results: ToolResult[] = [];
    for (const call of out.calls) {
      const outcome = await runTool(call.name, call.input, tc);
      const [row] = await tc.ctx.sql<{ id: string }[]>`
        insert into ai_actions (player_id, tool, input, ok, summary, result, created_at)
        values (${tc.ctx.playerId}, ${call.name.slice(0, 60)}, ${tc.ctx.sql.json((call.input ?? {}) as never)}, ${outcome.ok},
                ${outcome.summary.slice(0, 300)}, ${tc.ctx.sql.json(outcome.data as never)}, ${tc.ctx.now})
        returning id
      `;
      actions.push({ id: row.id, messageId: null, tool: call.name, ok: outcome.ok, summary: outcome.summary });
      results.push({ id: call.id, content: JSON.stringify(outcome.data), isError: !outcome.ok });
    }
    turns.push({ assistant: out.raw, results });
  }
  return finish(["I ran out of steps for this message.", doneSoFar(actions)].filter(Boolean).join("\n\n"), MAX_ROUNDS);
}
