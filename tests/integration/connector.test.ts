import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { DELETE as revokeRoute, GET as statusRoute, POST as makeLink } from "@/app/api/connector/route";
import { GET as mcpGet, POST as mcpPost } from "@/app/api/mcp/[token]/route";
import { POST as decide } from "@/app/api/ai/proposals/[id]/route";
import { GET as getChat } from "@/app/api/ai/chat/route";
import { MAX_PENDING_FROM_CONNECTOR } from "@/lib/server/services/connector";
import { apiRequest, closeDb, params, resetDb, sessionCookie } from "../helpers/db";

const NOW = new Date("2026-10-28T01:00:00Z");
let base: Awaited<ReturnType<typeof resetDb>>;
let cookie: string;

beforeEach(async () => {
  base = await resetDb(NOW);
  cookie = await sessionCookie(base);
});
afterAll(closeDb);

async function newLink() {
  const res = await makeLink(apiRequest("/api/connector", { cookie, body: {} }));
  expect(res.status).toBe(200);
  const body = await res.json();
  return { url: body.url as string, token: (body.url as string).split("/api/mcp/")[1] };
}

let nextId = 1;
/** Claude calling the connector: no cookie, no Origin, only the secret link. */
async function rpc(token: string, method: string, rpcParams?: Record<string, unknown>) {
  const res = await mcpPost(apiRequest(`/api/mcp/${token}`, { origin: null, body: { jsonrpc: "2.0", id: nextId++, method, params: rpcParams } }), { params: Promise.resolve({ token }) });
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
}
const call = async (token: string, name: string, args: Record<string, unknown> = {}) => (await rpc(token, "tools/call", { name, arguments: args })).body.result;

describe("Connect Claude link", () => {
  it("is made by a logged-in player, shown once, and only its hash is stored", async () => {
    expect((await makeLink(apiRequest("/api/connector", { body: {} }))).status).toBe(401);
    const { url, token } = await newLink();
    expect(url).toMatch(/^http:\/\/localhost:3000\/api\/mcp\/fw_[A-Za-z0-9_-]{43}$/);
    const [row] = await base.sql<{ token_hash: string }[]>`select token_hash from connector_tokens`;
    expect(row.token_hash).not.toContain(token);
    const status = await (await statusRoute(apiRequest("/api/connector", { cookie }))).json();
    expect(status.connector).toMatchObject({ connected: true, lastUsedAt: null });
    expect(JSON.stringify(status)).not.toContain(token);
  });

  it("replacing or revoking the link stops the old one working", async () => {
    const first = await newLink();
    expect((await rpc(first.token, "ping")).status).toBe(200);
    const second = await newLink();
    expect((await rpc(first.token, "ping")).status).toBe(404);
    expect((await rpc(second.token, "ping")).status).toBe(200);
    await revokeRoute(apiRequest("/api/connector", { cookie, method: "DELETE" }));
    expect((await rpc(second.token, "ping")).status).toBe(404);
    expect((await rpc("not-a-token", "ping")).status).toBe(404);
  });
});

describe("MCP connector", () => {
  it("speaks the protocol: initialize, notifications, tools/list; GET is not offered", async () => {
    const { token } = await newLink();
    const init = await rpc(token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(init.body.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "four-wins" } });
    expect(init.body.result.instructions).toContain("get_dashboard");
    const old = await rpc(token, "initialize", { protocolVersion: "1999-01-01" });
    expect(old.body.result.protocolVersion).toBe("2025-06-18");

    const note = await mcpPost(apiRequest(`/api/mcp/${token}`, { origin: null, body: { jsonrpc: "2.0", method: "notifications/initialized" } }), { params: Promise.resolve({ token }) });
    expect(note.status).toBe(202);

    const tools = (await rpc(token, "tools/list")).body.result.tools.map((t: { name: string }) => t.name);
    expect(tools).toEqual(["get_dashboard", "get_mentor", "suggest_mission", "suggest_memory"]);
    expect((await rpc(token, "nope")).body.error.code).toBe(-32601);
    expect((await mcpGet()).status).toBe(405);
  });

  it("get_dashboard returns the player's real records; get_mentor returns the mentor's way of coaching", async () => {
    const { token } = await newLink();
    const dash = await call(token, "get_dashboard");
    const text = dash.content[0].text as string;
    expect(text).toMatch(/^<game_data>/);
    expect(text).toContain("Player: Sabin");
    expect(text).toContain("Last 7 days (weekly review");
    const hana = (await call(token, "get_mentor", { mentor: "hana" })).content[0].text as string;
    expect(hana).toContain("Keeper Hana");
    expect(hana).toContain("God");
    const iris = (await call(token, "get_mentor", { mentor: "iris" })).content[0].text as string;
    expect(iris).toContain("13 11 14");
    expect((await call(token, "get_mentor", { mentor: "bob" })).isError).toBe(true);
    const [row] = await base.sql<{ last_used_at: Date | null }[]>`select last_used_at from connector_tokens`;
    expect(row.last_used_at).not.toBeNull();
  });

  it("suggestions wait for the player's approval; nothing changes before that", async () => {
    const { token } = await newLink();
    const quests = async () => (await base.sql<{ n: number }[]>`select count(*)::int as n from quest_definitions where player_id = ${base.playerId}`)[0].n;
    const before = await quests();

    const res = await call(token, "suggest_mission", { pillar: "spiritual", title: "Pray for 10 minutes", xp: 12, reason: "Start the day with God." });
    expect(res.isError).toBeUndefined();
    expect(res.content[0].text).toContain("waiting in the app");
    expect(await quests()).toBe(before);

    const dup = await call(token, "suggest_mission", { pillar: "spiritual", title: "pray for 10 minutes", xp: 10, reason: "" });
    expect(dup.isError).toBe(true);

    const chat = await (await getChat(apiRequest("/api/ai/chat", { cookie }))).json();
    const pending = chat.proposals.find((p: { messageId: string | null }) => p.messageId === null);
    expect(pending.payload).toMatchObject({ pillar: "spiritual", title: "Pray for 10 minutes", xp: 10 });

    const approved = await decide(apiRequest(`/api/ai/proposals/${pending.id}`, { cookie, body: { decision: "approve" } }), params({ id: pending.id }));
    expect(approved.status).toBe(200);
    expect(await quests()).toBe(before + 1);

    const mem = await call(token, "suggest_memory", { category: "goal", content: "Wants to feel closer to God this year." });
    expect(mem.content[0].text).toContain("waiting");
    expect((await call(token, "suggest_mission", { pillar: "money", title: "x", xp: 10, reason: "" })).isError).toBe(true);
  });

  it("caps how many suggestions can pile up", async () => {
    const { token } = await newLink();
    for (let i = 0; i < MAX_PENDING_FROM_CONNECTOR; i++) {
      expect((await call(token, "suggest_mission", { pillar: "financial", title: `Save step ${i}`, xp: 10, reason: "" })).isError).toBeUndefined();
    }
    const over = await call(token, "suggest_mission", { pillar: "financial", title: "One more", xp: 10, reason: "" });
    expect(over.isError).toBe(true);
    expect(over.content[0].text).toContain("already");
  });
});
