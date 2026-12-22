import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as postReward } from "@/app/api/rewards/route";
import { DELETE as delReward, PATCH as patchReward } from "@/app/api/rewards/[id]/route";
import { POST as postClaim } from "@/app/api/rewards/[id]/claim/route";
import { buildAiContext } from "@/lib/server/ai/context";
import { exportPlayerData } from "@/lib/server/services/export";
import { pillarXp } from "@/lib/server/services/progress";
import { completeQuest } from "@/lib/server/services/quests";
import { createReward } from "@/lib/server/services/rewards";
import { buildState } from "@/lib/server/services/state";
import { addDays, localDate } from "@/lib/shared/time";
import { apiRequest, closeDb, ctxAt, params, resetDb, sessionCookie } from "../helpers/db";

let base: Awaited<ReturnType<typeof resetDb>>;
let cookie: string;
const NOW = new Date();
const day = (n: number) => addDays(localDate(NOW), n);

beforeEach(async () => {
  base = await resetDb();
  cookie = await sessionCookie(base);
});
afterAll(closeDb);

const ladder = [
  { days: 3, label: "A coffee" },
  { days: 10, label: "A day off" },
];
const create = (body: unknown, c = cookie) => postReward(apiRequest("/api/rewards", { cookie: c, body }));
const claim = (id: string, days: number, c = cookie) => postClaim(apiRequest(`/api/rewards/${id}/claim`, { cookie: c, body: { days } }), params({ id }));
const patch = (id: string, body: unknown, c = cookie) => patchReward(apiRequest(`/api/rewards/${id}`, { cookie: c, method: "PATCH", body }), params({ id }));
const remove = (id: string, c = cookie) => delReward(apiRequest(`/api/rewards/${id}`, { cookie: c, method: "DELETE" }), params({ id }));
const state = () => buildState(ctxAt(base, NOW));

/** A recorded win on an earlier day (the board for today is made by the app itself). */
async function winOn(date: string) {
  await base.sql`
    insert into daily_quests (player_id, local_date, quest_def_id, pillar, title, xp, status, xp_awarded, completed_at)
    select player_id, ${date}, id, pillar, title, xp, 'done', xp, now() from quest_definitions
    where player_id = ${base.playerId} and pillar = 'mental' and not auto_only limit 1
  `;
}
async function winToday() {
  const s = await state();
  await completeQuest(ctxAt(base, NOW), s.today.quests.find((q) => q.pillar === "mental" && q.status === "open" && !q.autoOnly)!.id);
}

describe("real reward", () => {
  it("needs a session, a same-origin body and a sensible ladder", async () => {
    expect((await postReward(apiRequest("/api/rewards", { body: { title: "Laptop", steps: ladder } }))).status).toBe(401);
    expect((await postReward(apiRequest("/api/rewards", { cookie, body: { title: "Laptop", steps: ladder }, origin: "https://evil.example" }))).status).toBe(403);
    for (const body of [
      { title: "L", steps: ladder },
      { title: "Laptop", steps: [] },
      { title: "Laptop", steps: [{ days: 3, label: "a" }, { days: 3, label: "b" }] },
      { title: "Laptop", steps: [{ days: 0, label: "a" }] },
      { title: "Laptop", steps: [{ days: 3, label: "" }] },
    ]) {
      expect((await create(body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("sets a reward that starts today with nothing earned", async () => {
    expect((await state()).reward).toBeNull();
    const res = await (await create({ title: "Laptop", steps: [...ladder].reverse() })).json();
    expect(res.state.reward).toMatchObject({ title: "Laptop", startDate: localDate(NOW), streak: { current: 0, best: 0, atRisk: false }, next: { days: 3, label: "A coffee", toGo: 3 } });
    expect(res.state.reward.steps.map((s: { days: number; status: string }) => [s.days, s.status])).toEqual([
      [3, "locked"],
      [10, "locked"],
    ]);
  });

  it("counts the run from recorded wins only, forgiving one quiet day", async () => {
    await createReward(ctxAt(base, new Date(NOW.getTime() - 3 * 86_400_000)), { title: "Laptop", steps: ladder });
    await winOn(day(-3));
    await winOn(day(-2));
    // day(-1) is quiet: forgiven.
    expect((await state()).reward).toMatchObject({ streak: { current: 2, best: 2, atRisk: true } });
    await winToday();
    const r = (await state()).reward!;
    expect(r.streak).toEqual({ current: 3, best: 3, atRisk: false });
    expect(r.steps.find((s) => s.days === 3)?.status).toBe("earned");
    expect(r.next).toEqual({ days: 10, label: "A day off", toGo: 7 });
  });

  it("restarts after two quiet days in a row, but treats already earned stay earned", async () => {
    await createReward(ctxAt(base, new Date(NOW.getTime() - 5 * 86_400_000)), { title: "Laptop", steps: [{ days: 2, label: "A coffee" }, { days: 4, label: "More" }] });
    await winOn(day(-5));
    await winOn(day(-4));
    // day(-3) and day(-2) quiet: the run ends.
    await winOn(day(-1));
    const r = (await state()).reward!;
    expect(r.streak).toMatchObject({ current: 1, best: 2 });
    expect(r.steps.map((s) => s.status)).toEqual(["earned", "locked"]);
  });

  it("lets a treat be taken once it is earned, awards nothing, and refuses the rest", async () => {
    await createReward(ctxAt(base, new Date(NOW.getTime() - 3 * 86_400_000)), { title: "Laptop", steps: ladder });
    await winOn(day(-3));
    await winOn(day(-2));
    await winToday();
    const { id } = (await state()).reward!;
    const xp = await pillarXp(base.sql, base.playerId);

    expect((await claim(id, 10)).status).toBe(409);
    expect((await claim(id, 7)).status).toBe(404);
    const ok = await (await claim(id, 3)).json();
    expect(ok.events).toEqual([]);
    expect(ok.state.reward.steps[0]).toMatchObject({ days: 3, status: "claimed" });
    expect(ok.state.reward.steps[0].claimedAt).toEqual(expect.any(String));
    expect((await claim(id, 3)).status).toBe(409);
    expect(await pillarXp(base.sql, base.playerId)).toEqual(xp);
  });

  it("edits the title and ladder, keeping steps that were already taken", async () => {
    await createReward(ctxAt(base, new Date(NOW.getTime() - 3 * 86_400_000)), { title: "Laptop", steps: ladder });
    await winOn(day(-3));
    await winOn(day(-2));
    await winToday();
    const { id } = (await state()).reward!;
    await claim(id, 3);

    const res = await (await patch(id, { title: "New laptop", steps: [{ days: 3, label: "Ignored rename" }, { days: 7, label: "A walk somewhere nice" }] })).json();
    expect(res.state.reward.title).toBe("New laptop");
    expect(res.state.reward.steps.map((s: { days: number; label: string; status: string }) => [s.days, s.label, s.status])).toEqual([
      [3, "A coffee", "claimed"],
      [7, "A walk somewhere nice", "locked"],
    ]);
    expect((await patch(id, { steps: [{ days: 3, label: "a" }, { days: 3, label: "b" }] })).status).toBe(400);
  });

  it("replaces the old reward when a new one is set, and removing keeps the records", async () => {
    const first = await (await create({ title: "Laptop", steps: ladder })).json();
    const second = await (await create({ title: "Headphones", steps: [{ days: 5, label: "Headphones" }] })).json();
    expect(second.state.reward.title).toBe("Headphones");
    expect(second.state.reward.id).not.toBe(first.state.reward.id);
    expect((await base.sql`select id from rewards where player_id = ${base.playerId}`).length).toBe(2);
    expect((await base.sql`select id from rewards where player_id = ${base.playerId} and archived_at is null`).length).toBe(1);

    const gone = await (await remove(second.state.reward.id)).json();
    expect(gone.state.reward).toBeNull();
    expect((await remove(second.state.reward.id)).status).toBe(404);
    expect((await base.sql`select id from reward_steps where player_id = ${base.playerId}`).length).toBeGreaterThan(0);
  });

  it("keeps each player's reward private", async () => {
    const mine = await (await create({ title: "Laptop", steps: [{ days: 1, label: "Coffee" }] })).json();
    const id = mine.state.reward.id;
    const [other] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Other') returning id`;
    const otherCookie = await sessionCookie({ sql: base.sql, playerId: other.id });
    expect((await claim(id, 1, otherCookie)).status).toBe(404);
    expect((await patch(id, { title: "Hacked" }, otherCookie)).status).toBe(404);
    expect((await remove(id, otherCookie)).status).toBe(404);
    expect((await state()).reward?.title).toBe("Laptop");
  });

  it("is shared with the AI companion and included in the export", async () => {
    expect(buildAiContext(await state(), { memories: [] })).not.toContain("Reward the player");
    await create({ title: "Laptop", steps: ladder });
    expect(buildAiContext(await state(), { memories: [] })).toContain('Reward the player is working toward: "Laptop"');
    const dump = await exportPlayerData(base.sql, base.playerId);
    expect((dump.data.rewards as unknown[]).length).toBe(1);
    expect((dump.data.reward_steps as unknown[]).length).toBe(2);
  });
});
