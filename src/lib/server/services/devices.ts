import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import type { Q } from "../db";
import { conflict, notFound } from "../errors";
import type { Ctx } from "./progress";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const MAX_TOKENS = 5;

export interface DeviceToken {
  id: string;
  label: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  canControl: boolean;
}

export async function listTokens(q: Q, playerId: string): Promise<DeviceToken[]> {
  return q<DeviceToken[]>`
    select id, label, prefix, created_at as "createdAt", last_used_at as "lastUsedAt", revoked_at as "revokedAt", can_control as "canControl"
    from device_tokens where player_id = ${playerId} order by created_at desc
  `;
}

/** The only time the token itself exists in readable form. */
export async function createToken(ctx: Ctx, label: string, canControl = false) {
  const [{ n }] = await ctx.sql<{ n: number }[]>`select count(*)::int as n from device_tokens where player_id = ${ctx.playerId} and revoked_at is null`;
  if (n >= MAX_TOKENS) throw conflict("Revoke an old device token first.");
  const token = `fwd_${randomBytes(24).toString("base64url")}`;
  await ctx.sql`
    insert into device_tokens (player_id, label, token_hash, prefix, can_control, created_at)
    values (${ctx.playerId}, ${label}, ${hash(token)}, ${token.slice(0, 8)}, ${canControl}, ${ctx.now})
  `;
  return token;
}

export async function revokeToken(ctx: Ctx, id: string) {
  const rows = await ctx.sql`update device_tokens set revoked_at = ${ctx.now} where id = ${id} and player_id = ${ctx.playerId} and revoked_at is null returning id`;
  if (!rows.length) throw notFound("Token not found");
}

/** Resolve "Authorization: Bearer fwd_..." to a player and what the token may do, or null. Records last use at most once a minute. */
export async function playerFromBearer(q: Q, req: NextRequest, now: Date): Promise<{ playerId: string; canControl: boolean } | null> {
  const h = req.headers.get("authorization");
  const m = h && /^Bearer (fwd_[A-Za-z0-9_-]{20,})$/.exec(h);
  if (!m) return null;
  const [row] = await q<{ id: string; player_id: string; last_used_at: Date | null; can_control: boolean }[]>`
    select id, player_id, last_used_at, can_control from device_tokens where token_hash = ${hash(m[1])} and revoked_at is null
  `;
  if (!row) return null;
  if (!row.last_used_at || now.getTime() - row.last_used_at.getTime() > 60_000) {
    await q`update device_tokens set last_used_at = ${now} where id = ${row.id}`;
  }
  return { playerId: row.player_id, canControl: row.can_control };
}
