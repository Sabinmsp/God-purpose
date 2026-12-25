import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { AgentStore } from "@/lib/shared/lifeos/agentState";

/**
 * Live Claude Code sessions, kept in memory (a globalThis singleton, because Next can load a route's code
 * more than once in development). It is deliberately not in the database: it is a live view that rebuilds
 * itself from new hook events, so nothing about your coding sessions is stored on disk by the app.
 *
 * Who may send events: only a program that knows the secret in ~/.life-guardian/hook-secret (made by
 * `node scripts/lg-hooks.mjs init`, readable only by you). If that file does not exist, hooks are off and the
 * endpoint answers 503. The app listens on 127.0.0.1 only.
 */
const g = globalThis as unknown as { __lgAgents?: AgentStore };
export const agentStore = () => (g.__lgAgents ??= new AgentStore());

export const LG_DIR = process.env.LG_HOME ?? join(homedir(), ".life-guardian");
let cached: { at: number; mtime: number; secret: string | null } = { at: 0, mtime: 0, secret: null };

/** The shared secret, or null when hooks have not been set up (or are switched off). Re-read every 2 seconds. */
export function hookSecret(now = Date.now()): string | null {
  if (now - cached.at < 2000) return cached.secret;
  let secret: string | null = null;
  try {
    secret = readFileSync(join(LG_DIR, "hook-secret"), "utf8").trim();
    if (secret.length < 32) secret = null; // a short secret is not a secret
  } catch {
    secret = null; // never set up
  }
  if (secret) {
    try {
      statSync(join(LG_DIR, "disabled"));
      secret = null; // the "disabled" flag file exists: `node scripts/lg-hooks.mjs disable`
    } catch {
      // not disabled
    }
  }
  cached = { at: now, mtime: 0, secret };
  return secret;
}

/** Constant-time check of a bearer secret. */
export function secretMatches(given: string | null, expected: string | null): boolean {
  if (!given || !expected) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
