import "server-only";
import { randomBytes } from "node:crypto";
import { AI_LIMITS, MEMORY_CATEGORIES, type MemoryCategory, type MentorId, MENTORS_BY_ID } from "@/lib/shared/ai";
import { PILLARS, type Pillar } from "@/lib/shared/pillars";
import { hashToken } from "../auth/session";
import { buildAiContext } from "../ai/context";
import { mentorPrompt } from "../ai/prompt";
import type { Q } from "../db";
import { AppError } from "../errors";
import { gatherContext, sanitizeProposals } from "./ai";
import type { Ctx } from "./progress";

/** Suggestions from Claude waiting for the player at once; more are refused until some are decided. */
export const MAX_PENDING_FROM_CONNECTOR = 10;

export interface ConnectorStatus {
  connected: boolean;
  createdAt: string | null;
  lastUsedAt: string | null;
}

export async function connectorStatus(q: Q, playerId: string): Promise<ConnectorStatus> {
  const [row] = await q<{ created_at: Date; last_used_at: Date | null }[]>`
    select created_at, last_used_at from connector_tokens where player_id = ${playerId}
  `;
  return { connected: Boolean(row), createdAt: row?.created_at.toISOString() ?? null, lastUsedAt: row?.last_used_at?.toISOString() ?? null };
}

/**
 * Creates (or replaces) the player's connector secret. The plain token is
 * returned once and only its hash is stored, so an old link stops working the
 * moment a new one is made.
 */
export async function rotateConnector(ctx: Ctx): Promise<string> {
  const token = `fw_${randomBytes(32).toString("base64url")}`;
  await ctx.sql`
    insert into connector_tokens (player_id, token_hash, created_at) values (${ctx.playerId}, ${hashToken(token)}, ${ctx.now})
    on conflict (player_id) do update set token_hash = excluded.token_hash, created_at = excluded.created_at, last_used_at = null
  `;
  return token;
}

export async function revokeConnector(ctx: Ctx) {
  await ctx.sql`delete from connector_tokens where player_id = ${ctx.playerId}`;
}

/** The player a connector token belongs to, or null. Malformed tokens never reach SQL. */
export async function playerForToken(q: Q, token: string, now: Date): Promise<string | null> {
  if (!/^fw_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await q<{ player_id: string }[]>`
    update connector_tokens set last_used_at = ${now} where token_hash = ${hashToken(token)} returning player_id
  `;
  return row?.player_id ?? null;
}

// ── What Claude can do with the connector ─────────────────────────────────

/** The full dashboard, exactly what the in-app AI sees: stored records only. */
export async function dashboardText(ctx: Ctx): Promise<string> {
  const { state, memories, restDates, study } = await gatherContext(ctx);
  return buildAiContext(state, { memories, restDates, study });
}

export function mentorGuide(id: MentorId): string {
  const m = MENTORS_BY_ID[id];
  return `${m.icon} ${m.name} — ${m.role} (pillar: ${m.pillar}).\nFocus: ${m.focus}.\nGood openers: ${m.starters.join(" · ")}\n${mentorPrompt(id).trim()}`;
}

async function pendingFromConnector(q: Q, playerId: string) {
  const [row] = await q<{ n: number }[]>`
    select count(*)::int as n from ai_proposals where player_id = ${playerId} and message_id is null and status = 'pending'
  `;
  return row.n;
}

/**
 * Claude's suggestions go through the same checks as the in-app AI's and are
 * stored as *pending*: nothing changes until the player approves in the app.
 */
export async function suggestFromConnector(
  ctx: Ctx,
  input: { kind: "mission"; pillar: Pillar; title: string; xp: number; reason: string } | { kind: "memory"; category: MemoryCategory; content: string },
): Promise<string> {
  if ((await pendingFromConnector(ctx.sql, ctx.playerId)) >= MAX_PENDING_FROM_CONNECTOR) {
    throw new AppError(429, `There are already ${MAX_PENDING_FROM_CONNECTOR} suggestions waiting in the app. Ask the player to approve or dismiss some first.`, "TOO_MANY_PENDING");
  }
  const { state, memories, memoryEnabled } = await gatherContext(ctx);
  const titles = [...state.today.quests.map((q) => q.title), ...state.questLibrary.map((q) => q.title)];
  const pendingTitles = (
    await ctx.sql<{ title: string }[]>`
      select payload->>'title' as title from ai_proposals where player_id = ${ctx.playerId} and kind = 'mission' and status = 'pending'
    `
  ).map((r) => r.title);
  const { missions, memories: mems } = sanitizeProposals(
    input.kind === "mission"
      ? { reply: "", proposed_missions: [{ pillar: input.pillar, title: input.title, xp: input.xp, reason: input.reason }], proposed_memories: [] }
      : { reply: "", proposed_missions: [], proposed_memories: [{ category: input.category, content: input.content }] },
    [...titles, ...pendingTitles],
    (memories ?? []).map((m) => m.content),
    memoryEnabled,
  );
  const payload = missions[0] ?? mems[0];
  if (!payload) {
    if (input.kind === "memory" && !memoryEnabled) throw new AppError(409, "The player has turned memory off, so memories can't be suggested.", "MEMORY_OFF");
    throw new AppError(409, "That is already a quest, a memory or a waiting suggestion.", "DUPLICATE");
  }
  await ctx.sql`
    insert into ai_proposals (player_id, message_id, kind, payload, created_at)
    values (${ctx.playerId}, null, ${input.kind}, ${ctx.sql.json(payload as never)}, ${ctx.now})
  `;
  return input.kind === "mission"
    ? `Suggested mission "${missions[0].title}" (${missions[0].pillar}, ${missions[0].xp} XP). It is waiting in the app (Four Wins AI → Suggestions from Claude); nothing changes until the player approves it.`
    : `Suggested memory "${mems[0].content}". It is waiting in the app for the player to approve.`;
}

export const CONNECTOR_LIMITS = { titleChars: 80, reasonChars: 200, memoryChars: AI_LIMITS.memoryChars, pillars: PILLARS, categories: MEMORY_CATEGORIES };
