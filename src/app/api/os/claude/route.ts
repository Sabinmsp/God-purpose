import { z } from "zod";
import { authed, json, readJson } from "@/lib/server/http";
import { agentStore, hookSecret } from "@/lib/server/services/claude-sessions";
import { deviceAgent, type AgentEvent } from "@/lib/shared/lifeos/agentState";

/** Claude Mission Control data. Login required (your session), like the rest of the Life OS. */
export const GET = authed(async () => {
  const store = agentStore();
  const now = Date.now();
  const shown = store.shown(now);
  return json({ ok: true, now, sessions: store.views(now), events: store.events(80), pinned: store.pinned, shown: shown?.id ?? null, device: deviceAgent(shown), hooksConfigured: hookSecret() !== null });
});

const Body = z.union([
  z.object({ pin: z.string().max(20).nullable() }).strict(),
  z.object({ reset: z.literal(true) }).strict(),
  z.object({ simulate: z.enum(["working", "attention", "finished", "verified", "failed"]) }).strict(),
]);

/** A scripted run, only for testing the dashboard: every event is flagged simulated and shown as such. */
const SCRIPTS: Record<string, Array<Pick<AgentEvent, "event" | "category">>> = {
  working: [{ event: "UserPromptSubmit" }, { event: "PreToolUse", category: "read" }, { event: "PostToolUse", category: "read" }, { event: "PreToolUse", category: "edit" }],
  attention: [{ event: "UserPromptSubmit" }, { event: "PermissionRequest" }],
  finished: [{ event: "UserPromptSubmit" }, { event: "PreToolUse", category: "edit" }, { event: "PostToolUse", category: "edit" }, { event: "Stop" }],
  verified: [{ event: "UserPromptSubmit" }, { event: "PreToolUse", category: "edit" }, { event: "PostToolUse", category: "edit" }, { event: "PreToolUse", category: "test" }, { event: "PostToolUse", category: "test" }, { event: "Stop" }],
  failed: [{ event: "UserPromptSubmit" }, { event: "PreToolUse", category: "test" }, { event: "PostToolUseFailure", category: "test" }, { event: "Stop" }],
};

export const POST = authed(async ({ req }) => {
  const body = await readJson(req, Body);
  const store = agentStore();
  if ("pin" in body) store.pin(body.pin);
  else if ("reset" in body) store.reset();
  else {
    const now = Date.now();
    for (const step of SCRIPTS[body.simulate]) store.ingest({ ...step, session: "simulate-session", project: "simulation", simulated: true }, now);
  }
  return json({ ok: true });
});
