import "server-only";
import { rank } from "@/lib/harness/retrieval";
import { SKILLS } from "@/lib/harness/skills";
import { ModelCaller } from "@/lib/harness/provider";
import type { MemoryRow } from "@/lib/harness/tools";
import type { Q } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import type { Ctx } from "./progress";

export const MEMORY_LAYERS = ["episodic", "semantic", "procedural"] as const;
export type MemoryLayer = (typeof MEMORY_LAYERS)[number];

export interface Memory {
  id: string;
  layer: MemoryLayer;
  body: string;
  source: "user" | "review" | "pattern";
  status: "candidate" | "active" | "rejected";
  evidence: string[];
  createdAt: Date;
  updatedAt: Date;
}

export async function listMemories(q: Q, playerId: string): Promise<Memory[]> {
  return q<Memory[]>`
    select id, layer, body, source, status, evidence, created_at as "createdAt", updated_at as "updatedAt"
    from memories where player_id = ${playerId} and status <> 'rejected' order by status desc, layer, updated_at desc, id
  `;
}

/** The same screen that guards context guards memory: no secrets, no card numbers. */
function screen(body: string) {
  const r = SKILLS["update-personal-context"]({ kind: "memory", body }, { llm: new ModelCaller(null), specs: new Map() }) as { ok: boolean; reason: string | null };
  if (!r.ok) throw badRequest(r.reason ?? "That cannot be stored", "UNSAFE_MEMORY");
}

export async function addMemory(ctx: Ctx, layer: MemoryLayer, body: string) {
  screen(body);
  const [{ n }] = await ctx.sql<{ n: number }[]>`select count(*)::int as n from memories where player_id = ${ctx.playerId}`;
  if (n >= 500) throw conflict("That's a lot of memories. Delete some first.");
  const rows = await ctx.sql`
    insert into memories (player_id, layer, body, source, status, created_at, updated_at)
    values (${ctx.playerId}, ${layer}, ${body}, 'user', 'active', ${ctx.now}, ${ctx.now})
    on conflict (player_id, layer, body) do update set status = 'active', source = 'user', updated_at = ${ctx.now}
    returning id
  `;
  return rows[0].id as string;
}

/** Editing the words makes the memory yours. Approving a candidate activates it. */
export async function updateMemory(ctx: Ctx, id: string, patch: { body?: string; status?: "active" | "rejected" }) {
  if (patch.body !== undefined) screen(patch.body);
  const rows = await ctx.sql`
    update memories set
      body = coalesce(${patch.body ?? null}, body),
      source = case when ${patch.body !== undefined} then 'user' else source end,
      status = coalesce(${patch.status ?? null}, case when ${patch.body !== undefined} then 'active' else status end),
      updated_at = ${ctx.now}
    where id = ${id} and player_id = ${ctx.playerId}
    returning id
  `;
  if (!rows.length) throw notFound("Memory not found");
}

export async function deleteMemory(ctx: Ctx, id: string) {
  const rows = await ctx.sql`delete from memories where id = ${id} and player_id = ${ctx.playerId} returning id`;
  if (!rows.length) throw notFound("Memory not found");
}

export async function deleteAllMemories(ctx: Ctx) {
  await ctx.sql`delete from memories where player_id = ${ctx.playerId}`;
}

/** What the get_memories tool returns: only active memories, best match first. */
export async function memoriesForTool(q: Q, playerId: string, query: string, limit: number, now: number): Promise<MemoryRow[]> {
  const rows = await q<{ id: string; layer: MemoryLayer; body: string; source: "user" | "review" | "pattern"; updated_at: Date; use_count: number }[]>`
    select id, layer, body, source, updated_at, use_count from memories
    where player_id = ${playerId} and status = 'active' order by updated_at desc limit 200
  `;
  const ranked = rank(
    rows.map((r) => ({ id: r.id, body: r.body, source: r.source, updatedAt: r.updated_at.getTime(), useCount: r.use_count, layer: r.layer })),
    query,
    Math.min(Math.max(limit, 1), 10),
    now,
  );
  return ranked.map((m) => ({ id: m.id, layer: m.layer, body: m.body, source: m.source }));
}

/** Weekly patterns become candidates. Nothing is remembered until you approve it. */
export async function proposePatterns(ctx: Ctx, patterns: { text: string; lesson: string; evidenceDates: string[] }[]) {
  let added = 0;
  for (const p of patterns) {
    const rows = await ctx.sql`
      insert into memories (player_id, layer, body, source, status, evidence, created_at, updated_at)
      values (${ctx.playerId}, 'semantic', ${p.lesson}, 'pattern', 'candidate', ${ctx.sql.json(p.evidenceDates)}, ${ctx.now}, ${ctx.now})
      on conflict (player_id, layer, body) do nothing returning id
    `;
    added += rows.length;
  }
  return added;
}

export async function addFeedback(ctx: Ctx, targetType: "recommendation" | "review" | "memory", targetId: string, rating: "helpful" | "not_helpful", note = "") {
  await ctx.sql`
    insert into user_feedback (player_id, target_type, target_id, rating, note, created_at)
    values (${ctx.playerId}, ${targetType}, ${targetId}, ${rating}, ${note.slice(0, 300)}, ${ctx.now})
  `;
}
