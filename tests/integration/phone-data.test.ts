import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as getHistory, POST as postHistory } from "@/app/api/wellbeing/history/route";
import { POST as postWellbeing } from "@/app/api/wellbeing/route";
import { buildAiContext } from "@/lib/server/ai/context";
import { pillarXp } from "@/lib/server/services/progress";
import { seedPlayer } from "@/lib/server/services/seed";
import { buildState } from "@/lib/server/services/state";
import { addDays, localDate } from "@/lib/shared/time";
import { apiRequest, closeDb, ctxAt, resetDb, rid, sessionCookie } from "../helpers/db";

let base: Awaited<ReturnType<typeof resetDb>>;
let cookie: string;
const NOW = new Date();
const day = (n: number) => addDays(localDate(NOW), n);

beforeEach(async () => {
  base = await resetDb();
  cookie = await sessionCookie(base);
});
afterAll(closeDb);

const save = (days: unknown, c = cookie) => postHistory(apiRequest("/api/wellbeing/history", { cookie: c, body: { days } }));
const history = async (c = cookie) => (await (await getHistory(apiRequest("/api/wellbeing/history", { cookie: c }))).json()).days;
const state = () => buildState(ctxAt(base, NOW));

describe("phone data for past days", () => {
  it("needs a session, a same-origin body and sensible days", async () => {
    expect((await getHistory(apiRequest("/api/wellbeing/history"))).status).toBe(401);
    expect((await postHistory(apiRequest("/api/wellbeing/history", { body: { days: [{ date: day(-1), steps: 1 }] } }))).status).toBe(401);
    expect((await postHistory(apiRequest("/api/wellbeing/history", { cookie, body: { days: [{ date: day(-1), steps: 1 }] }, origin: "https://evil.example" }))).status).toBe(403);
    for (const days of [[], [{ date: day(1), steps: 1 }], [{ date: day(-400), steps: 1 }], [{ date: "2026-02-31", steps: 1 }], [{ date: day(-1), steps: -1 }], [{ date: day(-1), screenMinutes: 1441 }], [{ date: day(-1), steps: 1 }, { date: day(-1), steps: 2 }]]) {
      expect((await save(days)).status, JSON.stringify(days)).toBe(400);
    }
    expect(await history()).toEqual([]);
  });

  it("merges with what is there: omitted keeps, null clears, an empty day goes", async () => {
    await postWellbeing(apiRequest("/api/wellbeing", { cookie, body: { mood: 4, steps: 100 } }));
    await save([{ date: day(0), steps: 5200 }, { date: day(-1), steps: 800, screenMinutes: 240 }]);
    expect(await history()).toMatchObject([{ date: day(0), mood: 4, steps: 5200 }, { date: day(-1), steps: 800, screenMinutes: 240, sleepMinutes: null }]);
    await save([{ date: day(-1), steps: null }]);
    expect((await history())[1]).toMatchObject({ steps: null, screenMinutes: 240 });
    await save([{ date: day(-1), screenMinutes: null }]);
    expect(await history()).toHaveLength(1);
  });

  it("does not let mood or energy be written for past days", async () => {
    await save([{ date: day(-2), steps: 10, mood: 5 }]);
    expect((await history())[0]).toMatchObject({ steps: 10, mood: null });
  });

  it("imports a full year at once and awards nothing", async () => {
    const xp = await pillarXp(base.sql, base.playerId);
    const res = await (await save(Array.from({ length: 400 }, (_, i) => ({ date: day(-i), steps: 4000 + i, screenMinutes: 200, sleepMinutes: 420 })))).json();
    expect(res.events).toEqual([]);
    expect(await history()).toHaveLength(30);
    expect(res.state.wellbeing.recent).toHaveLength(7);
    expect(res.state.forecast.phoneDays).toBe(31);
    expect(await pillarXp(base.sql, base.playerId)).toEqual(xp);
  });

  it("keeps each player's days private", async () => {
    await save([{ date: day(-1), steps: 5 }]);
    const [other] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Other') returning id`;
    await base.sql.begin((tx) => seedPlayer(tx, other.id, localDate(NOW)));
    const theirs = await sessionCookie({ sql: base.sql, playerId: other.id });
    expect(await history(theirs)).toEqual([]);
    await save([{ date: day(-1), steps: 9 }], theirs);
    expect((await history())[0].steps).toBe(5);
  });
});

describe("forecast in the state", () => {
  it("counts recorded wins and savings, and reaches the AI", async () => {
    expect((await state()).forecast).toMatchObject({ chance: null, wonToday: false });
    for (const n of [-10, -9, -2]) {
      await base.sql`
        insert into daily_quests (player_id, local_date, quest_def_id, pillar, title, xp, status, xp_awarded, completed_at)
        select player_id, ${day(n)}, id, pillar, title, xp, 'done', xp, now() from quest_definitions
        where player_id = ${base.playerId} and pillar = 'mental' and not auto_only limit 1`;
    }
    const [vault] = await base.sql<{ id: string; name: string }[]>`select id, name from savings_goals where player_id = ${base.playerId} order by name limit 1`;
    const put = (kind: string, cents: number, on: string) =>
      base.sql`insert into savings_ledger (player_id, goal_id, request_id, kind, amount_cents, occurred_on) values (${base.playerId}, ${vault.id}, ${rid()}, ${kind}, ${cents}, ${on})`;
    await put("deposit", 20_000, day(-5));
    await put("withdrawal", -5_000, day(-3));
    await put("adjustment", 90_000, day(-2)); // a correction, not saving
    await put("deposit", 70_000, day(-40)); // too long ago

    const s = await state();
    expect(s.forecast.basis).toEqual({ kind: "recent", wins: 3, days: 10 });
    expect(s.forecast.chance).toBe(35);
    expect(s.forecast.vaults.find((v) => v.name === vault.name)?.savedCents).toBe(15_000);
    expect(buildAiContext(s, { memories: [] })).toContain("Chance of at least one mission today: about 35%. You won a mission on 3 of 10 recent days.");
  });
});
