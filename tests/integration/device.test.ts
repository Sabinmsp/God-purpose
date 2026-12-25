import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { DELETE as revokeRoute } from "@/app/api/os/device-tokens/[id]/route";
import { GET as listTokensRoute, POST as createTokenRoute } from "@/app/api/os/device-tokens/route";
import { POST as deviceAction } from "@/app/api/os/device-action/route";
import { GET as deviceState } from "@/app/api/os/device-state/route";
import { GET as todayRoute } from "@/app/api/os/today/route";
import { runHarness } from "@/lib/server/services/harness";
import { addContext, getToday } from "@/lib/server/services/lifeos";
import { DEVICE_STATE_VERSION } from "@/lib/shared/lifeos/device";
import { apiRequest, closeDb, ctxAt, params, resetDb, sessionCookie } from "../helpers/db";

let base: Awaited<ReturnType<typeof resetDb>>;
beforeEach(async () => {
  base = await resetDb(new Date());
});
afterAll(closeDb);

async function mint(label = "Desk board", canControl = false) {
  const cookie = await sessionCookie(base, new Date());
  const res = await createTokenRoute(apiRequest("/api/os/device-tokens", { body: { label, canControl }, cookie }), params({}));
  return { cookie, token: (await res.json()).token as string };
}
const bearer = (token: string, path = "/api/os/device-state") => new NextRequest(`http://localhost:3000${path}`, { headers: { authorization: `Bearer ${token}`, host: "localhost:3000" } });

describe("device tokens (contract only, no hardware)", () => {
  it("a token reads the small versioned answer, with no personal context", async () => {
    await addContext(ctxAt(base, new Date()), "value", "SECRET-CONTEXT-VALUE", "user");
    const { token } = await mint();
    const res = await deviceState(bearer(token), params({}));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.version).toBe(DEVICE_STATE_VERSION);
    expect(Object.keys(body).sort()).toEqual(["agents", "date", "energy", "focus", "focusMinutes", "focusSessions", "generatedAt", "next", "pet", "provisional", "rafa", "score", "task", "tasks", "time", "version", "vision", "weather", "wins", "work", "world"]); // vision: the seeded goals are real purposes (two small numbers)
    expect(body.weather).toBeNull(); // the test setup switches real weather off, so nothing goes to the internet
    expect(JSON.stringify(body)).not.toContain("SECRET-CONTEXT-VALUE");
    expect(JSON.stringify(body).length).toBeLessThan(2000);
    expect(body.wins).toHaveLength(4);
    expect(body.tasks.length).toBeGreaterThan(0);
    expect(body.tasks.length).toBeLessThanOrEqual(8);
    expect(Object.keys(body.tasks[0]).sort()).toEqual(["done", "id", "min", "title"]);
  });

  it("the token itself is never stored, only its hash", async () => {
    const { token } = await mint();
    const rows = await base.sql`select token_hash, prefix from device_tokens`;
    expect(rows[0].token_hash).not.toContain(token);
    expect(rows[0].token_hash).toHaveLength(64);
    expect(token.startsWith(rows[0].prefix)).toBe(true);
    const { cookie } = await mint("Second");
    const list = await (await listTokensRoute(apiRequest("/api/os/device-tokens", { cookie }), params({}))).json();
    expect(JSON.stringify(list)).not.toContain(token);
  });

  it("a token cannot open any other endpoint", async () => {
    const { token } = await mint();
    expect((await todayRoute(bearer(token, "/api/os/today"), params({}))).status).toBe(401);
  });

  it("a revoked or invented token is refused", async () => {
    const { cookie, token } = await mint();
    expect((await deviceState(bearer("fwd_" + "x".repeat(30)), params({}))).status).toBe(401);
    const [t] = await base.sql<{ id: string }[]>`select id from device_tokens`;
    expect((await revokeRoute(apiRequest(`/api/os/device-tokens/${t.id}`, { method: "DELETE", cookie }), params({ id: t.id }))).status).toBe(200);
    expect((await deviceState(bearer(token), params({}))).status).toBe(401);
  });

  it("each token only ever shows its own owner's day", async () => {
    const { token } = await mint();
    const [ana] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Ana') returning id`;
    await base.sql`insert into device_tokens (player_id, label, token_hash, prefix) values (${ana.id}, 'x', ${"a".repeat(64)}, 'fwd_aaaa')`;
    const body = await (await deviceState(bearer(token), params({}))).json();
    expect(body.date).toBeTruthy();
    const [owner] = await base.sql<{ player_id: string }[]>`select player_id from device_tokens where prefix = ${token.slice(0, 8)}`;
    expect(owner.player_id).toBe(base.playerId);
  });

  it("limits the number of live tokens", async () => {
    const cookie = await sessionCookie(base, new Date());
    for (let i = 0; i < 5; i++) await createTokenRoute(apiRequest("/api/os/device-tokens", { body: { label: `d${i}` }, cookie }), params({}));
    expect((await createTokenRoute(apiRequest("/api/os/device-tokens", { body: { label: "one too many" }, cookie }), params({}))).status).toBe(409);
  });

  it("creating a token requires a login and a same-origin request", async () => {
    expect((await createTokenRoute(apiRequest("/api/os/device-tokens", { body: { label: "x" } }), params({}))).status).toBe(401);
    const cookie = await sessionCookie(base, new Date());
    expect((await createTokenRoute(apiRequest("/api/os/device-tokens", { body: { label: "x" }, cookie, origin: "https://evil.example" }), params({}))).status).toBe(403);
  });

  it("session login still works for the Device Studio page", async () => {
    const cookie = await sessionCookie(base, new Date());
    const res = await deviceState(apiRequest("/api/os/device-state", { cookie }), params({}));
    expect(res.status).toBe(200);
    expect((await res.json()).version).toBe(1);
  });
});

describe("database safety", () => {
  it("every Life OS table has row-level security and no public grants", async () => {
    const tables = ["context_items", "day_plans", "day_plan_items", "plan_revisions", "focus_sessions", "lifeos_settings", "activity_minutes", "activity_state", "activity_rules",
      "action_log", "planned_breaks", "intervention_events", "harness_events", "agent_runs", "agent_recommendations", "skill_executions", "tool_calls", "memories", "daily_reviews", "user_feedback", "device_tokens",
      "opportunities", "promises", "follow_tasks"];
    const rows = await base.sql<{ relname: string; relrowsecurity: boolean }[]>`select relname, relrowsecurity from pg_class where relname = any(${tables}) and relkind = 'r'`;
    expect(rows.map((r) => r.relname).sort()).toEqual([...tables].sort());
    expect(rows.filter((r) => !r.relrowsecurity)).toEqual([]);
  });
  it("every Life OS table belongs to a player and is deleted with them", async () => {
    const rows = await base.sql<{ table_name: string }[]>`
      select c.table_name from information_schema.columns c
      where c.table_schema = 'public' and c.table_name in ('memories', 'daily_reviews', 'user_feedback', 'device_tokens', 'agent_runs', 'agent_recommendations', 'harness_events', 'opportunities', 'promises', 'follow_tasks') and c.column_name = 'player_id'`;
    expect(rows).toHaveLength(10);
  });
});

const press = (token: string, body: unknown) =>
  deviceAction(
    new NextRequest("http://localhost:3000/api/os/device-action", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, host: "localhost:3000", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

describe("device buttons (control token)", () => {
  async function shownTask(token: string) {
    return (await (await deviceState(bearer(token), params({}))).json()).task as { id: string; title: string };
  }

  it("the state names the task a button press would be about", async () => {
    const { token } = await mint();
    const task = await shownTask(token);
    expect(task.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("right tap starts, pauses and resumes the focus timer; left hold stops it", async () => {
    const { token } = await mint("Board", true);
    const task = await shownTask(token);
    const res = await press(token, { action: "toggle", taskId: task.id });
    expect(res.status).toBe(200);
    let body = await res.json();
    expect(body.result).toBe("started");
    expect(body.focus.status).toBe("running");
    body = await (await press(token, { action: "toggle" })).json();
    expect(body.result).toBe("paused");
    body = await (await press(token, { action: "toggle" })).json();
    expect(body.result).toBe("resumed");
    body = await (await press(token, { action: "stop" })).json();
    expect(body.result).toBe("stopped");
    expect(body.focus).toBeNull();
    expect((await (await press(token, { action: "stop" })).json()).result).toBe("nothing to stop");
  });

  it("right hold completes the shown task, once, and never an auto-verified one", async () => {
    const { token } = await mint("Board", true);
    const tasks = (await getToday(ctxAt(base, new Date()))).tasks;
    const manual = tasks.find((t) => !t.autoOnly && !t.done)!;
    expect((await (await press(token, { action: "complete", taskId: manual.id })).json()).result).toBe("done");
    expect((await (await press(token, { action: "complete", taskId: manual.id })).json()).result).toBe("already done");
    const auto = tasks.find((t) => t.autoOnly && !t.done);
    if (auto) expect((await (await press(token, { action: "complete", taskId: auto.id })).json()).result).toBe("log it in the app");
  });

  it("a read-only token cannot press anything", async () => {
    const { token } = await mint("Reader", false);
    const res = await press(token, { action: "toggle" });
    expect(res.status).toBe(403);
    expect((await base.sql`select 1 from focus_sessions`).length).toBe(0);
  });

  it("a login cookie is not accepted, and an invented token is refused", async () => {
    const cookie = await sessionCookie(base, new Date());
    const viaCookie = await deviceAction(apiRequest("/api/os/device-action", { body: { action: "toggle" }, cookie }));
    expect(viaCookie.status).toBe(401);
    expect((await press("fwd_" + "x".repeat(30), { action: "toggle" })).status).toBe(401);
  });

  it("only the listed actions exist, and the task must be real and the owner's", async () => {
    const { token } = await mint("Board", true);
    expect((await press(token, { action: "delete-everything" })).status).toBe(400);
    expect((await press(token, { action: "complete", taskId: "not-a-uuid" })).status).toBe(400);
    expect((await press(token, { action: "complete" })).status).toBe(400);
    expect((await press(token, { action: "not_yet" })).status).toBe(400);
    const stranger = "11111111-1111-4111-8111-111111111111";
    expect([404, 409, 400]).toContain((await press(token, { action: "complete", taskId: stranger })).status);
  });

  it("the control token still cannot reach any other endpoint", async () => {
    const { token } = await mint("Board", true);
    expect((await todayRoute(bearer(token, "/api/os/today"), params({}))).status).toBe(401);
  });
});

describe("the pet speaks for the four agents", () => {
  it("always four agents, in order, each with a short line, before the agents have run", async () => {
    const { token } = await mint();
    const body = await (await deviceState(bearer(token), params({}))).json();
    expect(body.agents.map((a: { name: string }) => a.name)).toEqual(["Iris", "Rafa", "Hana", "Otto"]);
    expect(body.agents.map((a: { pillar: string }) => a.pillar)).toEqual(["mental", "physical", "spiritual", "financial"]);
    for (const a of body.agents) {
      expect(a.say.length).toBeGreaterThan(0);
      expect(a.say.length).toBeLessThanOrEqual(34);
    }
  });

  it("after the agents run, the lines come from their open suggestions", async () => {
    const now = new Date();
    await runHarness(ctxAt(base, now), { type: "manual", key: "test-run" });
    const [run] = await base.sql<{ voices: { pillar: string; say: string; recId: string }[] }[]>`
      select decisions -> 'voices' as voices from agent_runs where agent_id = 'life-manager' order by finished_at desc limit 1`;
    expect(run.voices.length).toBeGreaterThan(0);
    const { token } = await mint();
    const body = await (await deviceState(bearer(token), params({}))).json();
    const open = await base.sql<{ rec_key: string }[]>`select rec_key from agent_recommendations where status in ('pending','deferred')`;
    const live = run.voices.filter((v) => open.some((o) => o.rec_key === v.recId));
    expect(live.length).toBeGreaterThan(0);
    for (const v of live) expect(body.agents.find((a: { pillar: string }) => a.pillar === v.pillar).say).toBe(v.say);
  });

  it("a line about a suggestion you dismissed is replaced by a plain fact", async () => {
    await runHarness(ctxAt(base, new Date()), { type: "manual", key: "test-run" });
    const [run] = await base.sql<{ voices: { pillar: string; say: string; recId: string }[] }[]>`
      select decisions -> 'voices' as voices from agent_runs where agent_id = 'life-manager' order by finished_at desc limit 1`;
    expect(run.voices.length).toBeGreaterThan(0);
    const v = run.voices[0];
    await base.sql`update agent_recommendations set status = 'dismissed' where rec_key = ${v.recId}`;
    const { token } = await mint();
    const body = await (await deviceState(bearer(token), params({}))).json();
    const said = body.agents.find((a: { pillar: string }) => a.pillar === v.pillar).say;
    expect(said).not.toBe(v.say);
  });
});

describe("the living world uses real records", () => {
  const world = async (token: string) => (await (await deviceState(bearer(token), params({}))).json()).world as { act: string; xp: number; unlocks: number; home: number; coin: boolean };

  it("a fresh account has an empty world", async () => {
    const { token } = await mint();
    expect(await world(token)).toMatchObject({ act: expect.any(String), xp: 0, home: 0, coin: false });
    expect((await world(token)).unlocks & 1).toBe(0);
  });

  it("a real deposit puts a coin in the chest, and A$500 in total upgrades the home", async () => {
    const { token } = await mint();
    const [goal] = await base.sql<{ id: string }[]>`select id from savings_goals where player_id = ${base.playerId} order by sort_order limit 1`;
    await base.sql`insert into savings_ledger (player_id, goal_id, request_id, kind, amount_cents, occurred_on)
                   values (${base.playerId}, ${goal.id}, gen_random_uuid(), 'deposit', 20000, current_date)`;
    let w = await world(token);
    expect(w.coin).toBe(true);
    expect(w.unlocks & 64).toBe(64);
    expect(w.home).toBe(0);
    await base.sql`insert into savings_ledger (player_id, goal_id, request_id, kind, amount_cents, occurred_on)
                   values (${base.playerId}, ${goal.id}, gen_random_uuid(), 'deposit', 30000, current_date - 1)`;
    w = await world(token);
    expect(w.home).toBe(1);
    expect(w.unlocks & 16).toBe(0);
  });

  it("a finished task keeps its place in the list, so the board can cross it out", async () => {
    const { token } = await mint("Board", true);
    const read = async () => (await (await deviceState(bearer(token), params({}))).json()).tasks as { id: string; done: boolean }[];
    const before = await read();
    const manual = before.find((t) => !t.done && !(t as { min?: number }).min)!;
    await press(token, { action: "complete", taskId: manual.id });
    const after = await read();
    expect(after.map((t) => t.id)).toEqual(before.map((t) => t.id));
    expect(after.find((t) => t.id === manual.id)!.done).toBe(true);
  });

  it("a completed task adds to today's XP", async () => {
    const { token } = await mint("Board", true);
    const tasks = (await getToday(ctxAt(base, new Date()))).tasks;
    const manual = tasks.find((t) => !t.autoOnly && !t.done)!;
    await press(token, { action: "complete", taskId: manual.id });
    expect((await world(token)).xp).toBeGreaterThan(0);
  });
});

describe("the right button times a task by its own length", () => {
  const press = (token: string, taskId: string) =>
    deviceAction(new NextRequest("http://localhost:3000/api/os/device-action", { method: "POST", headers: { authorization: `Bearer ${token}`, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ action: "toggle", taskId }) }));
  const taskNamed = async (title: RegExp) => (await getToday(ctxAt(base, new Date()))).tasks.find((t) => title.test(t.title))!;

  it("60 minutes of code is a 60 minute timer", async () => {
    const { token } = await mint("b", true);
    const body = await (await press(token, (await taskNamed(/60 minutes/)).id)).json();
    expect(body.focus.plannedSeconds).toBe(3600);
  });

  it("food starts no timer", async () => {
    const { token } = await mint("b", true);
    const body = await (await press(token, (await taskNamed(/nutrition/i)).id)).json();
    expect(body.focus).toBeNull();
    expect(body.result).toBe("no timer: hold done");
  });
});

describe("deadlines reach the Today page and the board", () => {
  it("a vault with a target date becomes a deadline, and the board gets no amount", async () => {
    const ctx = ctxAt(base, new Date());
    const day = (await getToday(ctx)).date;
    expect((await getToday(ctx)).deadlines).toEqual([]); // no dates yet: no deadlines
    const in70 = new Date(Date.parse(`${day}T00:00:00Z`) + 70 * 86_400_000).toISOString().slice(0, 10);
    await base.sql`update savings_goals set target_date = ${in70} where player_id = ${base.playerId} and key = 'tuition'`;
    const t = await getToday(ctx);
    expect(t.deadlines).toHaveLength(1);
    expect(t.deadlines![0]).toMatchObject({ short: "Tuition", tag: "Uni", daysLeft: 70, pct: 0, weeklyNeededCents: 130_000, onTrack: false });
    const { token } = await mint();
    const body = await (await deviceState(bearer(token), params({}))).json();
    expect(body.goals).toEqual([{ n: "Tuition", t: "Uni", p: 0, pct: 0, days: 70, ok: false }]);
    expect(JSON.stringify(body.goals)).not.toMatch(/cents|\$|13,?000/);
    expect(JSON.stringify(body).length).toBeLessThan(2000);
  });
});
