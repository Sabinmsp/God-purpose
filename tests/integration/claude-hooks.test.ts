import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The hook script (what runs inside Claude Code) and the receiving route, tested without any Claude: the
 * script is fed real hook JSON on stdin and we look at exactly what it would send.
 */
const HOOK = resolve(__dirname, "../../scripts/claude-hooks/lg_hook.py");
const SECRET = "s".repeat(48);
const home = mkdtempSync(join(tmpdir(), "lg-home-"));
const project = mkdtempSync(join(tmpdir(), "lg-project-"));
const other = mkdtempSync(join(tmpdir(), "lg-other-"));
process.env.LG_HOME = home;

let server: Server;
let url = "";
const received: { auth: string | undefined; body: Record<string, unknown> }[] = [];

beforeAll(async () => {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "hook-secret"), SECRET);
  writeFileSync(join(home, "projects"), `# allowed\n${project}\n`);
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      received.push({ auth: req.headers.authorization, body: JSON.parse(raw) });
      res.end("{}");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/os/agent-events`;
});
afterAll(() => {
  server.close();
  for (const d of [home, project, other]) rmSync(d, { recursive: true, force: true });
});

function hook(input: object, env: Record<string, string> = {}): Promise<{ code: number | null; out: string; ms: number }> {
  return new Promise((done) => {
    const t0 = Date.now();
    const p = spawn("python3", ["-I", HOOK], { env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", LG_HOME: home, LG_URL: url, ...env } as unknown as NodeJS.ProcessEnv });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => done({ code, out, ms: Date.now() - t0 }));
    p.stdin.end(JSON.stringify(input));
  });
}
const base = { session_id: "11111111-2222-3333-4444-555555555555", cwd: project, transcript_path: "/Users/me/.claude/t.jsonl", permission_mode: "default" };

describe("lg_hook.py: what leaves Claude Code", () => {
  it("sends only a project name and a category, never the command, path, prompt or output", async () => {
    received.length = 0;
    const r = await hook({ ...base, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npx vitest run --secret-flag=hunter2" }, tool_use_id: "x" });
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
    expect(received).toHaveLength(1);
    expect(received[0].auth).toBe(`Bearer ${SECRET}`);
    expect(received[0].body).toEqual({ event: "PreToolUse", session: base.session_id, project: project.split("/").pop(), category: "test" });
    const all = JSON.stringify(received);
    for (const leak of ["vitest", "hunter2", "transcript", "/Users/me", tmpdir()]) expect(all.replace(SECRET, "")).not.toContain(leak);

    received.length = 0;
    await hook({ ...base, hook_event_name: "UserPromptSubmit", prompt: "my secret plan: quit my job" });
    await hook({ ...base, hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: "/Users/me/private/notes.md", new_string: "hello" } });
    await hook({ ...base, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "rm -rf build" } });
    await hook({ ...base, hook_event_name: "PreToolUse", tool_name: "mcp__life-guardian__get_daily_plan", tool_input: { secret: 1 } });
    await hook({ ...base, hook_event_name: "Notification", notification_type: "permission_prompt", message: "Claude needs your permission to run rm -rf" });
    expect(received.map((x) => x.body)).toEqual([
      { event: "UserPromptSubmit", session: base.session_id, project: project.split("/").pop() },
      { event: "PreToolUse", session: base.session_id, project: project.split("/").pop(), category: "edit" },
      { event: "PreToolUse", session: base.session_id, project: project.split("/").pop(), category: "run" },
      { event: "PreToolUse", session: base.session_id, project: project.split("/").pop(), category: "mcp", tool: "life-guardian" },
      { event: "Notification", session: base.session_id, project: project.split("/").pop(), note: "permission_prompt" },
    ]);
    expect(JSON.stringify(received)).not.toMatch(/secret plan|notes\.md|rm -rf|hello|permission to run/);
  });

  it("does nothing for a project you did not allow, when disabled, or for unknown events", async () => {
    received.length = 0;
    await hook({ ...base, cwd: other, hook_event_name: "Stop" });
    await hook({ ...base, hook_event_name: "PreCompact" });
    writeFileSync(join(home, "disabled"), "1");
    await hook({ ...base, hook_event_name: "Stop" });
    rmSync(join(home, "disabled"));
    expect(received).toHaveLength(0);
    await hook({ ...base, hook_event_name: "Stop" });
    expect(received).toHaveLength(1);
  });

  it("can never hurt Claude: exits 0 and prints nothing when the app is down, the input is junk, or there is no secret", async () => {
    const down = await hook({ ...base, hook_event_name: "Stop" }, { LG_URL: "http://127.0.0.1:9/api/os/agent-events" });
    expect([down.code, down.out]).toEqual([0, ""]);
    expect(down.ms).toBeLessThan(2500);
    const junk = await new Promise<{ code: number | null; out: string }>((done) => {
      const p = spawn("python3", ["-I", HOOK], { env: { PATH: process.env.PATH ?? "", LG_HOME: home, LG_URL: url } as unknown as NodeJS.ProcessEnv });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.on("close", (code) => done({ code, out }));
      p.stdin.end("not json {{{");
    });
    expect(junk).toEqual({ code: 0, out: "" });
    const nosecret = await hook({ ...base, hook_event_name: "Stop" }, { LG_HOME: other });
    expect([nosecret.code, nosecret.out]).toEqual([0, ""]);
  });
});

describe("the receiving route", () => {
  const post = async (body: unknown, auth: string | null = `Bearer ${SECRET}`) => {
    const { POST } = await import("@/app/api/os/agent-events/route");
    return POST(new NextRequest("http://127.0.0.1:3000/api/os/agent-events", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) } }));
  };
  it("accepts a good event only with the secret, and refuses anything extra", async () => {
    const { agentStore } = await import("@/lib/server/services/claude-sessions");
    agentStore().reset();
    const ev = { event: "UserPromptSubmit", session: "abcdef12-0000", project: "esp32" };
    expect((await post(ev, null)).status).toBe(401);
    expect((await post(ev, "Bearer wrong")).status).toBe(401);
    expect((await post({ ...ev, prompt: "hello" })).status).toBe(400);
    expect((await post({ ...ev, simulated: true })).status).toBe(200);
    const [s] = agentStore().views(Date.now());
    expect([s.status, s.simulated]).toEqual(["working", false]); // a hook can not pretend to be a simulation
    writeFileSync(join(home, "disabled"), "1");
    await new Promise((r) => setTimeout(r, 2100)); // the secret is re-read every 2 seconds
    expect((await post(ev)).status).toBe(503);
    rmSync(join(home, "disabled"));
    agentStore().reset();
  }, 15000);
});
