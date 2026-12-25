import { describe, expect, it } from "vitest";
import { AgentEventSchema, AgentStore, applyEvent, deviceAgent, pickSession, viewOf, type AgentEvent, type Session } from "@/lib/shared/lifeos/agentState";

const ev = (event: AgentEvent["event"], extra: Partial<AgentEvent> = {}): AgentEvent => ({ event, session: "abcdef12-3456", project: "esp32", ...extra });
const run = (events: AgentEvent[], t0 = 1000) => {
  let s: Session | undefined;
  events.forEach((e, i) => (s = applyEvent(s, e, t0 + i * 1000)));
  return s as Session;
};

describe("Claude session state machine", () => {
  it("follows a normal turn: prompt, read, edit, check, reply", () => {
    let s = run([ev("SessionStart")]);
    expect(s.status).toBe("idle");
    s = applyEvent(s, ev("UserPromptSubmit"), 2000);
    expect(s.status).toBe("working");
    s = applyEvent(s, ev("PreToolUse", { category: "read" }), 3000);
    expect([s.status, s.tool]).toEqual(["reading", "read"]);
    s = applyEvent(s, ev("PostToolUse", { category: "read" }), 4000);
    expect([s.status, s.tool]).toEqual(["working", null]);
    s = applyEvent(s, ev("PreToolUse", { category: "edit" }), 5000);
    expect(s.status).toBe("editing");
    s = applyEvent(s, ev("PreToolUse", { category: "test" }), 6000);
    expect(s.status).toBe("testing");
  });

  it("a finished reply is NOT proof of success: only a passing check after the last edit is", () => {
    const base = [ev("UserPromptSubmit"), ev("PreToolUse", { category: "edit" }), ev("PostToolUse", { category: "edit" })];
    expect(run([...base, ev("Stop")]).outcome).toBe("unconfirmed"); // no check ran
    expect(run([...base, ev("Stop")]).status).toBe("complete");
    const passed = run([...base, ev("PreToolUse", { category: "test" }), ev("PostToolUse", { category: "test" }), ev("Stop")]);
    expect([passed.outcome, passed.status]).toEqual(["verified", "verified"]);
    const editedAfter = run([...base, ev("PreToolUse", { category: "test" }), ev("PostToolUse", { category: "test" }), ev("PreToolUse", { category: "edit" }), ev("PostToolUse", { category: "edit" }), ev("Stop")]);
    expect(editedAfter.outcome).toBe("unconfirmed"); // the check is out of date
    const failed = run([...base, ev("PreToolUse", { category: "test" }), ev("PostToolUseFailure", { category: "test" }), ev("Stop")]);
    expect([failed.outcome, failed.status]).toEqual(["failed", "complete"]);
    expect(failed.errors).toBe(1);
  });

  it("a failing tool shows as error until the next step; a new prompt starts a clean slate", () => {
    let s = run([ev("UserPromptSubmit"), ev("PreToolUse", { category: "run" }), ev("PostToolUseFailure", { category: "run" })]);
    expect([s.status, s.errors]).toEqual(["error", 1]);
    s = applyEvent(s, ev("PreToolUse", { category: "run" }), 9000);
    expect(s.status).toBe("working");
    s = applyEvent(s, ev("UserPromptSubmit"), 9500);
    expect([s.errors, s.outcome, s.lastTest]).toEqual([0, null, null]);
  });

  it("asking for permission needs you; the next tool clears it", () => {
    let s = run([ev("UserPromptSubmit"), ev("PermissionRequest", { category: "run" })]);
    expect([s.status, s.attention, s.attentionNote]).toEqual(["waiting", true, "permission"]);
    s = applyEvent(s, ev("PreToolUse", { category: "run" }), 9000);
    expect([s.status, s.attention]).toEqual(["working", false]);
    s = applyEvent(s, ev("Notification", { note: "permission_prompt" }), 9500);
    expect(s.status).toBe("waiting");
    s = applyEvent(s, ev("Stop"), 9800);
    s = applyEvent(s, ev("Notification", { note: "idle_prompt" }), 10000);
    expect([s.attention, s.attentionNote]).toEqual([true, "waiting for you"]);
    s = applyEvent(s, ev("Notification", { note: "auth_success" }), 11000);
    expect(s.attention).toBe(true); // unrelated notices change nothing
  });

  it("counts subagents and ends sessions", () => {
    let s = run([ev("UserPromptSubmit"), ev("SubagentStart"), ev("SubagentStart"), ev("SubagentStop")]);
    expect(s.subagents).toBe(1);
    s = applyEvent(s, ev("SubagentStop"), 9000);
    s = applyEvent(s, ev("SubagentStop"), 9001);
    expect(s.subagents).toBe(0); // never negative
    expect(applyEvent(s, ev("SessionEnd"), 9500).status).toBe("offline");
  });

  it("is honest about silence: finished work fades, long-silent busy work is flagged", () => {
    const done = run([ev("UserPromptSubmit"), ev("Stop")], 0);
    expect(viewOf(done, 5_000).display).toBe("complete");
    expect(viewOf(done, 120_000).display).toBe("idle");
    const busy = run([ev("UserPromptSubmit"), ev("PreToolUse", { category: "test" })], 0);
    expect(viewOf(busy, 60_000).quiet).toBe(false);
    expect(viewOf(busy, 6 * 60_000).quiet).toBe(true);
    expect(viewOf(busy, 6 * 60_000).display).toBe("testing"); // we do not invent "idle" or "failed"
  });

  it("the store keeps several sessions, lets you pin one, and prefers the one that needs you", () => {
    const st = new AgentStore();
    st.ingest({ ...ev("UserPromptSubmit"), session: "aaaaaaaa-1", project: "alpha" }, 1000);
    st.ingest({ ...ev("UserPromptSubmit"), session: "bbbbbbbb-2", project: "beta" }, 2000);
    expect(st.shown(3000)?.project).toBe("beta"); // the most recently busy one
    st.ingest({ ...ev("PermissionRequest"), session: "aaaaaaaa-1", project: "alpha" }, 2500);
    expect(st.shown(3000)?.project).toBe("alpha"); // needs you
    st.pin("bbbbbbbb");
    expect(st.shown(3000)?.project).toBe("beta"); // you chose
    st.pin("nope");
    expect(st.pinned).toBeNull();
    expect(st.views(3000)).toHaveLength(2);
    st.ingest({ ...ev("SessionEnd"), session: "aaaaaaaa-1", project: "alpha" }, 4000);
    expect(pickSession(st.views(4001), null)?.project).toBe("beta");
    expect(st.views(4000 + 11 * 60_000).map((v) => v.project)).toEqual(["beta"]); // the ended one is forgotten
    expect(st.events(3).length).toBe(3);
    st.reset();
    expect(st.views(5000)).toEqual([]);
  });

  it("bounds its memory", () => {
    const st = new AgentStore();
    for (let i = 0; i < 40; i++) st.ingest({ ...ev("UserPromptSubmit"), session: `s${String(i).padStart(7, "0")}-x` }, 1000 + i);
    expect(st.views(2000).length).toBeLessThanOrEqual(12);
    for (let i = 0; i < 500; i++) st.ingest(ev("PreToolUse", { category: "read" }), 3000 + i);
    expect(st.events(1000).length).toBeLessThanOrEqual(200);
  });
});

describe("what may be stored or sent", () => {
  it("the schema refuses prompts, commands, paths and anything else it did not ask for", () => {
    expect(AgentEventSchema.safeParse(ev("PreToolUse", { category: "run" })).success).toBe(true);
    for (const extra of [{ prompt: "ship it" }, { command: "rm -rf /" }, { file_path: "/Users/me/secret.txt" }, { tool_input: {} }, { transcript_path: "/x" }, { cwd: "/Users/me/app" }]) {
      expect(AgentEventSchema.safeParse({ ...ev("PreToolUse"), ...extra }).success).toBe(false);
    }
    expect(AgentEventSchema.safeParse({ ...ev("Stop"), event: "Banana" }).success).toBe(false);
    expect(AgentEventSchema.safeParse({ ...ev("Stop"), project: "x".repeat(41) }).success).toBe(false);
  });

  it("the device summary is tiny and carries no path, prompt or money", () => {
    const s = viewOf(run([ev("UserPromptSubmit"), ev("PreToolUse", { category: "test" })], 0), 2000);
    const d = deviceAgent(s);
    expect(d).toEqual({ st: "testing", proj: "esp32", act: "test", att: false, out: null, age: 1 });
    expect(JSON.stringify(d).length).toBeLessThan(100);
    expect(deviceAgent(null)).toBeNull();
    const long = viewOf(run([ev("UserPromptSubmit", { project: "a-very-long-project-folder-name" })]), 2000);
    expect(deviceAgent(long)?.proj.length).toBeLessThanOrEqual(16);
  });
});
