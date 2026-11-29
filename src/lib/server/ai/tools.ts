import "server-only";
import { z } from "zod";
import { MEMORY_CATEGORIES, type AiProposalView, type AiReply, type MemoryProposal, type MissionProposal } from "@/lib/shared/ai";
import { PROOF_KEY_LIST, darwinHm, stepTitle, type ProofKey } from "@/lib/shared/coach";
import { PILLARS, PILLAR_META } from "@/lib/shared/pillars";
import { localClock } from "@/lib/shared/time";
import type { Tx } from "../db";
import { AppError } from "../errors";
import { completeStep, readPillar, saveGoal, scheduleReminder, setNextStep } from "../services/coach";
import type { Ctx } from "../services/progress";
import type { ToolSpec } from "./provider";

/**
 * The agent's tools. The model only ever supplies the arguments: the player
 * comes from the signed-in session (`ctx`), every argument is validated here
 * with Zod, and the real work is done by the same coach service the game's
 * buttons use. A tool returns what actually happened, which the model reads
 * before it tells the player anything.
 */

export interface ToolContext {
  ctx: Ctx;
  /** The player's message this turn (record_completion checks its evidence against it). */
  message: string;
  memoryEnabled: boolean;
  existingTitles: string[];
  existingMemories: string[];
  /** Approval cards created this turn; linked to the reply once it is saved. */
  proposals: AiProposalView[];
  tx: (fn: (tx: Tx) => Promise<string>) => Promise<string>;
  /** The chat's existing checks for AI suggestions (allowed XP, no duplicates, length limits). */
  sanitize: (reply: AiReply, titles: string[], memories: string[], memoryEnabled: boolean) => { missions: MissionProposal[]; memories: MemoryProposal[] };
}

export interface ToolOutcome {
  ok: boolean;
  /** One line for the chip under the reply. */
  summary: string;
  /** What the model reads back. */
  data: Record<string, unknown>;
}

interface Tool<S extends z.ZodType> {
  name: string;
  description: string;
  schema: S;
  run(input: z.infer<S>, tc: ToolContext): Promise<ToolOutcome>;
}

const pillar = z.enum(PILLARS).describe("mental | physical | spiritual | financial");
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const when = (at: Date) => `${DAYS[localClock(at).weekday]} ${darwinHm(at)}`;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const define = <S extends z.ZodType>(t: Tool<S>) => t;

export const TOOLS = [
  define({
    name: "read_pillar",
    description:
      "Read one pillar's goal, what 'finished' means, the waiting next step (with its step_id), recently finished steps, missed scheduled days, the next reminder and today's wellbeing check-in. Use before planning, and to answer 'what did I finish and what's next?'.",
    schema: z.object({ pillar }),
    async run({ pillar: p }, { ctx }) {
      const data = await readPillar(ctx, p);
      return { ok: true, summary: `Read ${PILLAR_META[p].name}`, data: { ok: true, ...data } };
    },
  }),

  define({
    name: "save_goal",
    description:
      "Save the player's goal for a pillar with its weekly plan, once they have agreed it. Creates the goal (or updates the pillar's current goal) and schedules the first reminder. Set replaces_current true only when the player wants a different goal instead of the current one.",
    schema: z.object({
      pillar,
      title: z.string().describe("The goal in the player's words, under 100 characters, e.g. 'Ship my portfolio site'"),
      done_definition: z.array(z.string()).describe("1-5 concrete checks that mean the goal is finished, e.g. '3 projects with a summary and screenshots'"),
      deadline: z.string().nullable().describe("YYYY-MM-DD in Darwin time, or null"),
      session_minutes: z.number().int().describe("Minutes the player has per session, 5-240"),
      days_of_week: z.array(z.number().int()).describe("Days they can work on it: 0=Sunday … 6=Saturday. Weekdays are [1,2,3,4,5]"),
      remind_at: z.string().describe("Daily reminder time, 24-hour HH:MM Darwin time, between 06:00 and 22:30"),
      replaces_current: z.boolean(),
    }),
    async run(i, { ctx }) {
      const r = await saveGoal(ctx, {
        pillar: i.pillar,
        title: i.title,
        doneDefinition: i.done_definition,
        deadline: i.deadline,
        sessionMinutes: i.session_minutes,
        daysOfWeek: i.days_of_week,
        remindAt: i.remind_at,
        replacesCurrent: i.replaces_current,
      });
      const next = r.nextReminder ? when(r.nextReminder) : "none";
      return {
        ok: true,
        summary: `🎯 Goal saved: “${i.title.trim()}” · reminders ${i.days_of_week.length === 5 && !i.days_of_week.includes(0) && !i.days_of_week.includes(6) ? "weekdays" : `${i.days_of_week.length} days/week`} at ${i.remind_at}`,
        data: { ok: true, goal_id: r.goalId, replaced_previous_goal: r.replaced, first_reminder: next },
      };
    },
  }),

  define({
    name: "set_next_step",
    description:
      "Agree the ONE next concrete step for a pillar's goal, plus a smaller version of the same step for low-energy days. It replaces any waiting step and appears on today's board. The full step must fit the player's session minutes.",
    schema: z.object({
      pillar,
      title: z.string().describe("A specific action, under 120 characters, e.g. 'Write the project summary for your portfolio'"),
      minutes: z.number().int().describe("Minutes the full step takes"),
      smaller_title: z.string().describe("The same step made smaller, e.g. 'Write the first sentence of the project summary'"),
      smaller_minutes: z.number().int().describe("Minutes the smaller step takes; less than minutes"),
      proof: z
        .enum(PROOF_KEY_LIST as [ProofKey, ...ProofKey[]])
        .nullable()
        .describe("An in-game record that proves it automatically (learning note, workout, savings deposit…), or null if the player will confirm it"),
    }),
    async run(i, { ctx }) {
      const r = await setNextStep(ctx, {
        pillar: i.pillar,
        title: i.title,
        minutes: i.minutes,
        smallTitle: i.smaller_title,
        smallMinutes: i.smaller_minutes,
        proofKey: i.proof,
      });
      return {
        ok: true,
        summary: `👣 Next step: ${r.step.title} (${r.step.minutes} min)`,
        data: { ok: true, step_id: r.step.id, on_board_today: r.onBoardToday, proven_by: i.proof ?? "player confirms" },
      };
    },
  }),

  define({
    name: "schedule_reminder",
    description:
      "Set a one-off phone reminder for a pillar's step (a time today or on a date, or in N minutes), or change the regular daily reminder time with every_scheduled_day true. Reminders arrive even when the game is closed.",
    schema: z.object({
      pillar,
      time: z.string().nullable().describe("24-hour HH:MM Darwin time, or null when using in_minutes"),
      date: z.string().nullable().describe("YYYY-MM-DD for a one-off on another day, or null for today"),
      in_minutes: z.number().int().nullable().describe("Minutes from now for a one-off, or null"),
      every_scheduled_day: z.boolean().describe("true to change the regular daily time (needs time); false for a one-off"),
    }),
    async run(i, { ctx }) {
      const r = await scheduleReminder(ctx, { pillar: i.pillar, time: i.time, date: i.date, inMinutes: i.in_minutes, everyScheduledDay: i.every_scheduled_day });
      const at = r.dueAt ? when(r.dueAt) : "no scheduled day";
      return {
        ok: true,
        summary: r.kind === "regular" ? `⏰ Daily reminder moved to ${i.time} · next ${at}` : `⏰ Reminder set: ${at}`,
        data: { ok: true, kind: r.kind, due: at, due_iso: r.dueAt?.toISOString() ?? null },
      };
    },
  }),

  define({
    name: "record_completion",
    description:
      "Record that the player finished their waiting step. Only call it when the player says in this message that they did it; put their exact words in evidence. Completing it awards the step's XP once through the normal quest rules.",
    schema: z.object({
      pillar,
      step_id: z.string().describe("The waiting step's step_id from read_pillar or game_data"),
      evidence: z.string().describe("The player's own words from this message saying they finished it, quoted exactly"),
      note: z.string().describe("Anything worth keeping about how it went, or empty"),
    }),
    async run(i, { ctx, message }) {
      const quote = norm(i.evidence);
      if (quote.length < 2 || !norm(message).includes(quote)) {
        throw new AppError(400, "evidence must be the player's exact words from this message saying they finished. If they didn't say that, ask them instead.", "NO_EVIDENCE");
      }
      const r = await completeStep(ctx, i.step_id, i.note);
      if (r.step.pillar !== i.pillar) throw new AppError(400, "That step belongs to another pillar");
      return {
        ok: true,
        summary: `✅ Done: ${stepTitle(r.step)}${r.xp ? ` · +${r.xp} XP` : ""}`,
        data: {
          ok: true,
          step: stepTitle(r.step),
          completed_on: r.step.completedOn,
          xp_awarded: r.xp,
          note: r.xpCounted ? "Counted on today's board." : "Saved as done; goal-step XP for this pillar was already earned today.",
          next: "Agree the next step with set_next_step.",
        },
      };
    },
  }),

  define({
    name: "suggest_mission",
    description: "Offer an extra mission for today's board as a card the player approves. Use sparingly, only when it helps and isn't already on the board.",
    schema: z.object({
      pillar,
      title: z.string().describe("Concrete, doable action, under 80 characters"),
      xp: z.number().int().describe("One of 5, 10, 15, 20, 25, 30, 40, 50, 75, 100; bigger for harder"),
      reason: z.string().describe("One sentence on why, from the player's data"),
    }),
    async run(i, tc) {
      const { missions } = tc.sanitize({ reply: "", proposed_missions: [i], proposed_memories: [] }, tc.existingTitles, [], tc.memoryEnabled);
      if (!missions.length) throw new AppError(409, "That mission is already on the board or in the quest library");
      if (tc.proposals.filter((p) => p.kind === "mission").length >= 3) throw new AppError(409, "That's enough missions for one message");
      const payload = missions[0];
      const id = await tc.tx((tx) =>
        tx<{ id: string }[]>`
          insert into ai_proposals (player_id, kind, payload, created_at) values (${tc.ctx.playerId}, 'mission', ${tx.json(payload as never)}, ${tc.ctx.now}) returning id
        `.then((r) => r[0].id),
      );
      tc.existingTitles.push(payload.title);
      tc.proposals.push({ id, messageId: null, kind: "mission", payload, status: "pending" });
      return { ok: true, summary: `💡 Mission suggested: ${payload.title}`, data: { ok: true, status: "waiting for the player to approve the card" } };
    },
  }),

  define({
    name: "remember",
    description:
      "Offer to remember a durable fact the player stated about themselves (a skill they have or are learning, their background, routine, preference, target or deadline). It becomes a card the player approves; nothing is saved without that.",
    schema: z.object({
      category: z.enum(MEMORY_CATEGORIES),
      content: z.string().describe("The fact in a short sentence, e.g. 'Knows React and TypeScript; learning SQL'"),
    }),
    async run(i, tc) {
      if (!tc.memoryEnabled) throw new AppError(409, "The player turned memory off. Don't offer memories.");
      const { memories } = tc.sanitize({ reply: "", proposed_missions: [], proposed_memories: [i] }, [], tc.existingMemories, true);
      if (!memories.length) throw new AppError(409, "That is already remembered");
      if (tc.proposals.filter((p) => p.kind === "memory").length >= 3) throw new AppError(409, "That's enough memories for one message");
      const payload = memories[0];
      const id = await tc.tx((tx) =>
        tx<{ id: string }[]>`
          insert into ai_proposals (player_id, kind, payload, created_at) values (${tc.ctx.playerId}, 'memory', ${tx.json(payload as never)}, ${tc.ctx.now}) returning id
        `.then((r) => r[0].id),
      );
      tc.existingMemories.push(payload.content);
      tc.proposals.push({ id, messageId: null, kind: "memory", payload, status: "pending" });
      return { ok: true, summary: `🧠 Offered to remember: ${payload.content}`, data: { ok: true, status: "waiting for the player to approve the card" } };
    },
  }),
] as const;

const BY_NAME = new Map<string, (typeof TOOLS)[number]>(TOOLS.map((t) => [t.name, t]));

/** Strict tool schemas can't carry numeric/length limits; Zod still enforces them when the call arrives. */
const UNSUPPORTED = new Set(["$schema", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "pattern", "minItems", "maxItems", "multipleOf"]);
function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (node && typeof node === "object") {
    return Object.fromEntries(Object.entries(node).filter(([k]) => !UNSUPPORTED.has(k)).map(([k, v]) => [k, clean(v)]));
  }
  return node;
}

/** What the model is told about the tools (JSON Schema generated from the same Zod schemas). */
export const TOOL_SPECS: ToolSpec[] = TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  inputSchema: clean(z.toJSONSchema(t.schema)) as ToolSpec["inputSchema"],
}));

/**
 * Validates and runs one tool call for the signed-in player. Never throws:
 * a bad input or a refused action comes back as an error the model can read
 * and correct.
 */
export async function runTool(name: string, input: unknown, tc: ToolContext): Promise<ToolOutcome> {
  const tool = BY_NAME.get(name);
  if (!tool) return { ok: false, summary: `⚠️ Unknown tool ${name}`, data: { ok: false, error: `There is no tool called ${name}.` } };
  const parsed = tool.schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const error = `Invalid input: ${issue.path.join(".") || "input"}: ${issue.message}`;
    return { ok: false, summary: `⚠️ ${name}: ${error}`, data: { ok: false, error } };
  }
  try {
    // Each tool's schema and runner are defined together above, so the input matches.
    return await (tool.run as (i: unknown, tc: ToolContext) => Promise<ToolOutcome>)(parsed.data, tc);
  } catch (err) {
    if (err instanceof AppError) return { ok: false, summary: `⚠️ ${name}: ${err.message}`, data: { ok: false, error: err.message } };
    if (err instanceof z.ZodError) {
      const issue = err.issues[0];
      const error = `Invalid input: ${issue.path.join(".") || "input"}: ${issue.message}`;
      return { ok: false, summary: `⚠️ ${name}: ${error}`, data: { ok: false, error } };
    }
    console.error(`[agent] tool ${name} failed`, err);
    return { ok: false, summary: `⚠️ ${name} failed`, data: { ok: false, error: "The game couldn't do that because of a server error. Tell the player it didn't work." } };
  }
}
