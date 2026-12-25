/**
 * Claude Code sessions as a small, honest state machine.
 *
 * Claude Code hooks tell us WHAT happened (a tool started, a permission was asked, the reply ended). We turn
 * those facts into a status per session. Nothing here guesses: there are no completion percentages, no
 * "reasoning", and "the reply ended" is never taken as "the task succeeded". A task only counts as verified
 * when a test or check command succeeded AFTER the last edit of the turn.
 *
 * Privacy: events carry only a project folder name, a tool CATEGORY and a few flags. Never prompts, commands,
 * file paths, tool output or transcripts. The schema is strict, so anything else is rejected rather than stored.
 * Pure TypeScript with no server imports, so the dashboard, the tests and (later) the device summary share it.
 */
import { z } from "zod";

export const EVENT_NAMES = [
  "SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest",
  "Notification", "SubagentStart", "SubagentStop", "Stop", "SessionEnd",
] as const;
export type AgentEventName = (typeof EVENT_NAMES)[number];
export const CATEGORIES = ["read", "search", "web", "edit", "test", "run", "agent", "mcp", "other"] as const;
export type ToolCategory = (typeof CATEGORIES)[number];

export const AgentEventSchema = z
  .object({
    event: z.enum(EVENT_NAMES),
    session: z.string().min(1).max(80),
    project: z.string().min(1).max(40),
    category: z.enum(CATEGORIES).optional(),
    /** Name of the tool, only for MCP tools the server's name (never arguments). */
    tool: z.string().max(40).optional(),
    /** The session's title if Claude Code gave one. Truncated; shown on the dashboard only. */
    title: z.string().max(60).optional(),
    /** Notification type, e.g. permission_prompt. */
    note: z.string().max(40).optional(),
    simulated: z.boolean().optional(),
  })
  .strict();
export type AgentEvent = z.infer<typeof AgentEventSchema>;

export type AgentStatus = "offline" | "idle" | "working" | "reading" | "editing" | "testing" | "waiting" | "error" | "complete" | "verified";
export type Outcome = "verified" | "failed" | "unconfirmed";

export interface Session {
  id: string; // the first 8 characters of Claude's session id
  project: string;
  title: string | null;
  status: AgentStatus;
  tool: ToolCategory | null;
  since: number; // when the status last changed (ms)
  lastAt: number; // the last event of any kind (ms)
  attention: boolean;
  attentionNote: string | null;
  subagents: number;
  errors: number; // tool failures in the current turn
  lastError: { category: ToolCategory | null; at: number } | null;
  turns: number;
  outcome: Outcome | null;
  editedSinceTest: boolean;
  lastTest: "pass" | "fail" | null;
  simulated: boolean;
}

/** Quiet this long while "busy": the picture says so instead of pretending. Waiting for you never expires early. */
export const QUIET_MS = 5 * 60_000;
export const FRESH_COMPLETE_MS = 60_000; // "Ready for review" stays this long on the device
export const FORGET_MS = 6 * 3_600_000; // sessions silent for this long are dropped
const MAX_SESSIONS = 12;
const MAX_EVENTS = 200;

const sid = (s: string) => s.slice(0, 8);
const BUSY: AgentStatus[] = ["working", "reading", "editing", "testing", "error"];

function fresh(id: string, project: string, now: number): Session {
  return {
    id, project, title: null, status: "idle", tool: null, since: now, lastAt: now, attention: false, attentionNote: null, subagents: 0,
    errors: 0, lastError: null, turns: 0, outcome: null, editedSinceTest: false, lastTest: null, simulated: false,
  };
}

/** The new session state after one event. Pure: returns a copy. */
export function applyEvent(prev: Session | undefined, ev: AgentEvent, now: number): Session {
  const s: Session = { ...(prev ?? fresh(sid(ev.session), ev.project, now)) };
  s.project = ev.project;
  s.lastAt = now;
  s.simulated = ev.simulated === true;
  if (ev.title) s.title = ev.title;
  const set = (status: AgentStatus) => {
    if (status !== s.status) s.since = now;
    s.status = status;
  };
  const cat = ev.category ?? null;
  switch (ev.event) {
    case "SessionStart":
      Object.assign(s, fresh(s.id, ev.project, now), { title: s.title, turns: 0 });
      break;
    case "SessionEnd":
      set("offline");
      s.attention = false;
      s.attentionNote = null;
      s.subagents = 0;
      s.tool = null;
      break;
    case "UserPromptSubmit":
      set("working");
      s.tool = null;
      s.attention = false;
      s.attentionNote = null;
      s.errors = 0;
      s.lastError = null;
      s.outcome = null;
      s.editedSinceTest = false;
      s.lastTest = null;
      break;
    case "PreToolUse":
      s.tool = cat;
      s.attention = false; // a tool is starting: whatever was asked has been answered
      s.attentionNote = null;
      if (cat === "edit") s.editedSinceTest = true;
      set(cat === "read" || cat === "search" || cat === "web" ? "reading" : cat === "edit" ? "editing" : cat === "test" ? "testing" : "working");
      break;
    case "PostToolUse":
      s.tool = null;
      if (cat === "test") {
        s.lastTest = "pass";
        s.editedSinceTest = false;
      }
      set("working"); // thinking about the result
      break;
    case "PostToolUseFailure":
      s.tool = null;
      s.errors += 1;
      s.lastError = { category: cat, at: now };
      if (cat === "test") s.lastTest = "fail";
      set("error");
      break;
    case "PermissionRequest":
      s.attention = true;
      s.attentionNote = "permission";
      set("waiting");
      break;
    case "Notification":
      if (ev.note === "permission_prompt" || ev.note === "elicitation_dialog") {
        s.attention = true;
        s.attentionNote = ev.note === "permission_prompt" ? "permission" : "question";
        set("waiting");
      } else if (ev.note === "idle_prompt") {
        s.attention = true; // Claude has finished and is waiting for you
        s.attentionNote = "waiting for you";
      }
      break;
    case "SubagentStart":
      s.subagents += 1;
      break;
    case "SubagentStop":
      s.subagents = Math.max(0, s.subagents - 1);
      break;
    case "Stop": {
      s.turns += 1;
      s.tool = null;
      s.subagents = 0;
      s.attention = false;
      s.attentionNote = null;
      // The reply ended. That is NOT proof of success: only a passing check after the last edit is.
      s.outcome = s.lastTest === "pass" && !s.editedSinceTest ? "verified" : s.lastTest === "fail" ? "failed" : "unconfirmed";
      set(s.outcome === "verified" ? "verified" : "complete");
      break;
    }
  }
  return s;
}

export interface SessionView extends Session {
  /** What to show now: finished work fades to idle, a long-silent busy session is flagged. */
  display: AgentStatus;
  quiet: boolean;
  ageSec: number;
}
export function viewOf(s: Session, now: number): SessionView {
  const age = now - s.lastAt;
  const quiet = (BUSY.includes(s.status) && age > QUIET_MS) || (s.status === "waiting" && age > 2 * 3_600_000);
  const display: AgentStatus = (s.status === "complete" || s.status === "verified") && age > FRESH_COMPLETE_MS ? "idle" : s.status;
  return { ...s, display, quiet, ageSec: Math.max(0, Math.round(age / 1000)) };
}

export interface LogEntry {
  at: number;
  session: string;
  project: string;
  event: AgentEventName;
  label: string;
  simulated: boolean;
}

/** The sessions and recent events in memory. Live data: it is rebuilt from new events, not stored in the database. */
export class AgentStore {
  private sessions = new Map<string, Session>();
  private log: LogEntry[] = [];
  pinned: string | null = null;

  ingest(ev: AgentEvent, now: number): Session {
    const id = sid(ev.session);
    const next = applyEvent(this.sessions.get(id), ev, now);
    this.sessions.set(id, next);
    this.log.push({ at: now, session: id, project: ev.project, event: ev.event, label: ev.category ? `${ev.event} · ${ev.category}${ev.tool ? ` (${ev.tool})` : ""}` : ev.note ? `${ev.event} · ${ev.note}` : ev.event, simulated: ev.simulated === true });
    if (this.log.length > MAX_EVENTS) this.log.splice(0, this.log.length - MAX_EVENTS);
    if (this.sessions.size > MAX_SESSIONS) this.prune(now, true);
    return next;
  }

  /** Drop sessions that ended a while ago or went silent for hours (or, when over the cap, the oldest). */
  prune(now: number, force = false) {
    for (const [id, s] of this.sessions) {
      if ((s.status === "offline" && now - s.lastAt > 10 * 60_000) || now - s.lastAt > FORGET_MS) this.sessions.delete(id);
    }
    while (force && this.sessions.size > MAX_SESSIONS) {
      const oldest = [...this.sessions.values()].sort((a, b) => a.lastAt - b.lastAt)[0];
      this.sessions.delete(oldest.id);
    }
    if (this.pinned && !this.sessions.has(this.pinned)) this.pinned = null;
  }

  views(now: number): SessionView[] {
    this.prune(now);
    return [...this.sessions.values()].map((s) => viewOf(s, now)).sort((a, b) => b.lastAt - a.lastAt);
  }
  events(limit = 60): LogEntry[] {
    return this.log.slice(-limit).reverse();
  }
  /** Which session the physical companion shows: the one you pinned, else one that needs you, else the busiest, else the newest. */
  shown(now: number): SessionView | null {
    return pickSession(this.views(now), this.pinned);
  }
  pin(id: string | null) {
    this.pinned = id && this.sessions.has(id) ? id : null;
  }
  reset() {
    this.sessions.clear();
    this.log = [];
    this.pinned = null;
  }
}

export function pickSession(views: SessionView[], pinned: string | null): SessionView | null {
  const live = views.filter((v) => v.display !== "offline");
  const pin = pinned ? live.find((v) => v.id === pinned) : undefined;
  if (pin) return pin;
  return live.find((v) => v.attention) ?? live.find((v) => BUSY.includes(v.display)) ?? live[0] ?? null;
}

/**
 * The tiny summary the board will need (a later step; nothing is sent yet). Under 100 bytes, no paths, no
 * prompts, no amounts: status, a short project name, what it is doing, whether it needs you, and the outcome.
 */
export interface DeviceAgentV1 {
  st: AgentStatus;
  proj: string;
  act: ToolCategory | null;
  att: boolean;
  out: Outcome | null;
  age: number;
}
export function deviceAgent(v: SessionView | null): DeviceAgentV1 | null {
  if (!v) return null;
  return { st: v.display, proj: v.project.slice(0, 16), act: v.tool, att: v.attention, out: v.display === "idle" ? null : v.outcome, age: Math.min(v.ageSec, 3600) };
}
