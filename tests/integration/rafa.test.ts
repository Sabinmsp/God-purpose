import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PATCH as patchGoal } from "@/app/api/goals/[id]/route";
import { POST as tell } from "@/app/api/os/home/[action]/route";
import { GET as homeRoute } from "@/app/api/os/home/route";
import { DELETE as deleteLogRoute, PATCH as patchLogRoute } from "@/app/api/os/log/[id]/route";
import { stateFor } from "@/lib/server/services/device-view";
import { runDeviceAction } from "@/lib/server/services/device-actions";
import { chooseVault, listGoals, updateGoal } from "@/lib/server/services/goals";
import { addStep, getToday, startFocus, stopFocus } from "@/lib/server/services/lifeos";
import { listMemories } from "@/lib/server/services/memory";
import type { Ctx } from "@/lib/server/services/progress";
import { setRestDay } from "@/lib/server/services/quests";
import { getHome, letGo, listLog, reportStuck, saveOutcome, setTime } from "@/lib/server/services/rafa";
import { addDays } from "@/lib/shared/time";
import { apiRequest, closeDb, ctxAt, params, resetDb, sessionCookie } from "../helpers/db";

const T0 = new Date("2026-03-10T01:00:00Z"); // 10:30 in Darwin
const later = (days: number, minutes = 0) => new Date(T0.getTime() + days * 86_400_000 + minutes * 60_000);
let base: Awaited<ReturnType<typeof resetDb>>;
let ctx: Ctx;
beforeEach(async () => {
  base = await resetDb(T0);
  ctx = ctxAt(base, T0);
});
afterAll(closeDb);

/** Chooses the first financial goal as the main one. */
async function choose() {
  const goal = (await listGoals(base.sql, base.playerId, "2026-03-10")).find((g) => g.pillar === "financial")!;
  await updateGoal(ctx, goal.id, { primary: true, reason: "A calmer life" });
  return goal;
}
const step = (title: string, c = ctx, minutes = 45) => addStep(c, { title, minutes, firstStep: "" });

describe("one main goal", () => {
  it("offers your goals until you choose, and never chooses for you", async () => {
    const h = await getHome(ctx);
    expect(h.goal).toBeNull();
    expect(h.choices.length).toBeGreaterThan(1);
    expect(h.step).not.toBeNull(); // there is still one thing to do
  });

  it("offers every active goal and every vault without one, dated ones first", async () => {
    await base.sql`insert into savings_goals (player_id, key, name, target_cents, start_date, target_date) values (${base.playerId}, 'laptop', 'Laptop Vault', 350000, '2026-03-01', '2026-04-01')`;
    const active = (await listGoals(base.sql, base.playerId, "2026-03-10")).filter((g) => g.status === "active").length;
    const { choices } = await getHome(ctx);
    expect(choices[0]).toEqual({ goalId: null, vault: "laptop", title: "Save for Laptop" });
    expect(choices.length).toBeGreaterThan(active);
  });

  it("choosing a vault makes one goal for it, with the vault's own date and recorded share", async () => {
    await base.sql`insert into savings_goals (player_id, key, name, target_cents, start_date, target_date) values (${base.playerId}, 'laptop', 'Laptop Vault', 350000, '2026-03-01', '2026-04-01')`;
    await choose();
    await chooseVault(ctx, "laptop");
    const h = await getHome(ctx);
    expect(h.goal).toMatchObject({ title: "Save for Laptop", progressPct: 0, when: { kind: "target", date: "2026-04-01", days: 22 } });
    await expect(chooseVault(ctx, "laptop")).rejects.toThrow(/not waiting/); // a second tap cannot make a second goal
    await expect(chooseVault(ctx, "tuition")).rejects.toThrow(/not waiting/); // it already has one
  });

  it("there is only ever one, and pausing it releases it", async () => {
    const [a, b] = await listGoals(base.sql, base.playerId, "2026-03-10");
    await updateGoal(ctx, a.id, { primary: true });
    await updateGoal(ctx, b.id, { primary: true });
    const primary = async () => (await listGoals(base.sql, base.playerId, "2026-03-10")).filter((g) => g.primary).map((g) => g.id);
    expect(await primary()).toEqual([b.id]);
    await updateGoal(ctx, b.id, { title: b.title }); // an unrelated edit keeps it
    expect(await primary()).toEqual([b.id]);
    await updateGoal(ctx, b.id, { status: "paused" });
    expect(await primary()).toEqual([]);
    await expect(updateGoal(ctx, b.id, { primary: true })).rejects.toThrow(/active goal/);
  });

  it("shows no money amounts, only a recorded share", async () => {
    await choose();
    const h = await getHome(ctx);
    expect(h.goal).toMatchObject({ reason: "A calmer life", progressPct: 0 });
    expect(h.goal!.title).toContain("•••");
    expect(JSON.stringify([h, (await getHome({ ...ctx })).choices])).not.toMatch(/cents|\$\s?\d/i);
  });
});

describe("one task until it is finished", () => {
  it("your step is the task on the web and on the board, with the same length", async () => {
    await choose();
    await step("Build one working demo");
    const h = await getHome(ctx);
    expect(h.step).toMatchObject({ title: "Build one working demo", minutes: 45, own: true, goal: true, words: true });
    const board = await stateFor(ctx);
    expect(board.next).toMatchObject({ id: h.step!.id, min: 45 });
    expect(JSON.stringify(board).length).toBeLessThan(3000);
  });

  it("comes back each day, is noticed after three days, and starts small on the web and the board alike", async () => {
    await choose();
    await step("Build one working demo");
    await getHome(ctxAt(base, later(1)));
    await getHome(ctxAt(base, later(2)));
    const c3 = ctxAt(base, later(3));
    const h = await getHome(c3);
    expect(h.step).toMatchObject({ title: "Build one working demo", misses: 3, minutes: 15 });
    expect(h.rafa).toMatchObject({ mood: "concerned", line: "You've planned this 3 times. Let's do the first part for 15 minutes." });
    expect(await runDeviceAction(c3, { action: "toggle", taskId: h.step!.id })).toBe("started");
    expect((await getToday(c3)).focus!.plannedSeconds).toBe(15 * 60);
  });

  it("days you rested are not counted against you", async () => {
    await choose();
    await step("Build one working demo");
    for (const d of [1, 2]) {
      const c = ctxAt(base, later(d));
      await getHome(c);
      await setRestDay(c, "all", true, "");
    }
    expect((await getHome(ctxAt(base, later(3)))).step!.misses).toBe(1);
  });

  it("stops coming back once finished, or once you let it go", async () => {
    await choose();
    await step("First thing");
    await saveOutcome(ctx, { dailyQuestId: (await getHome(ctx)).step!.id, sessionId: null, finished: true, note: "It runs", link: "" });
    await step("Second thing");
    await letGo(ctx, (await getHome(ctx)).step!.id);
    const titles = (await getToday(ctxAt(base, later(1)))).tasks.map((t) => t.title);
    expect(titles).not.toContain("First thing");
    expect(titles).not.toContain("Second thing");
    expect(titles.length).toBeGreaterThan(0); // the repeating missions are untouched
  });

  it("a repeating mission cannot be let go from here", async () => {
    const id = (await getHome(ctx)).step!.id;
    await expect(letGo(ctx, id)).rejects.toThrow(/Repeating missions/);
  });
});

describe("what did you actually finish?", () => {
  const work = async (minutes: number) => {
    const id = (await getHome(ctx)).step!.id;
    await startFocus(ctx, id, 45);
    await stopFocus(ctxAt(base, later(0, minutes)));
    return ctxAt(base, later(0, minutes));
  };

  it("a finished timer is not a finished task: it asks, and 'not yet' keeps the task open", async () => {
    await choose();
    await step("Build one working demo");
    const c = await work(20);
    const h = await getHome(c);
    expect(h.question).toMatchObject({ title: "Build one working demo", minutes: 20, words: true });
    expect(h.rafa.line).toBe("What did you actually finish?");
    await saveOutcome(c, { dailyQuestId: h.question!.taskId, sessionId: h.question!.sessionId, finished: false, note: "", link: "" });
    const after = await getHome(c);
    expect(after.question).toBeNull();
    expect(after.step!.title).toBe("Build one working demo");
    expect(await listLog(base.sql, base.playerId)).toMatchObject([{ kind: "unfinished", title: "Build one working demo" }]);
  });

  it("finished needs a few words, ticks the task once, and never touches your savings", async () => {
    const goal = await choose();
    await step("Build one working demo");
    const c = await work(20);
    const q = (await getHome(c)).question!;
    const answer = { dailyQuestId: q.taskId, sessionId: q.sessionId, finished: true, link: "https://example.com/demo" };
    await expect(saveOutcome(c, { ...answer, note: "" })).rejects.toThrow(/few words/);
    expect(await listLog(base.sql, base.playerId)).toHaveLength(0);
    await saveOutcome(c, { ...answer, note: "A demo that answers one enquiry" });
    await expect(saveOutcome(c, { ...answer, note: "Again" })).rejects.toThrow(/already complete/);
    const log = await listLog(base.sql, base.playerId);
    expect(log).toMatchObject([{ kind: "finished", note: "A demo that answers one enquiry", goalId: goal.id }]);
    const h = await getHome(c);
    expect(h.rafa.mood).toBe("celebrating");
    expect(h.goal!.progressPct).toBe(0);
    const [{ n }] = await base.sql`select count(*)::int as n from savings_ledger where player_id = ${base.playerId}`;
    expect(n).toBe(0);
  });

  it("finishing while the timer runs stops it and keeps the minutes", async () => {
    await choose();
    await step("Build one working demo");
    const id = (await getHome(ctx)).step!.id;
    await startFocus(ctx, id, 45);
    const c = ctxAt(base, later(0, 10));
    await saveOutcome(c, { dailyQuestId: id, sessionId: null, finished: true, note: "Done early", link: "" });
    expect(await getToday(c)).toMatchObject({ focus: null, focusMinutes: 10 });
  });

  it("a mis-tap of a few seconds is not a session", async () => {
    await startFocus(ctx, (await getHome(ctx)).step!.id, 25);
    const c = ctxAt(base, new Date(T0.getTime() + 20_000));
    await stopFocus(c);
    expect((await getHome(c)).question).toBeNull();
  });
});

describe("time and being stuck", () => {
  it("the time you have counts from when you say it, and only that day", async () => {
    await startFocus(ctx, null, 60);
    const c = ctxAt(base, later(0, 60));
    await setTime(c, 120);
    expect(await getHome(c)).toMatchObject({ time: { total: 120, left: 120 }, usualMinutes: 120 });
    expect(await getHome(ctxAt(base, later(1)))).toMatchObject({ time: null, usualMinutes: 120 });
    await setTime(c, null);
    expect(await getHome(c)).toMatchObject({ time: null, usualMinutes: 120 });
  });

  it("the same obstacle on three days becomes a suggestion to remember, never a memory by itself", async () => {
    for (const d of [0, 1, 2]) {
      const c = ctxAt(base, later(d));
      expect((await listMemories(base.sql, base.playerId)).length).toBe(0);
      const advice = await reportStuck(c, "too_big", (await getHome(c)).step!.id, "");
      expect(advice.action).toMatchObject({ kind: "start", minutes: 15 });
      await reportStuck(c, "too_big", null, ""); // twice in one day is still one day
    }
    expect(await listMemories(base.sql, base.playerId)).toMatchObject([{ status: "candidate", source: "pattern", evidence: ["2026-03-10", "2026-03-11", "2026-03-12"] }]);
  });
});

describe("the routes", () => {
  const post = (cookie: string, action: string, body: unknown) => tell(apiRequest(`/api/os/home/${action}`, { body, cookie }), params({ action }));

  it("need a login and a same-origin request, and check what they are sent", async () => {
    expect((await homeRoute(apiRequest("/api/os/home"), params({}))).status).toBe(401);
    const cookie = await sessionCookie(base, new Date());
    const evil = apiRequest("/api/os/home/rest", { body: { on: true }, cookie, origin: "https://evil.example" });
    expect((await tell(evil, params({ action: "rest" }))).status).toBe(403);
    expect((await post(cookie, "nope", {})).status).toBe(404);
    expect((await post(cookie, "time", { minutes: 1 })).status).toBe(400);
    expect((await post(cookie, "step", { title: "x", minutes: 25 })).status).toBe(400);
    expect((await post(cookie, "stuck", { obstacle: "lazy" })).status).toBe(400);
  });

  it("a day through the routes: step, stuck, break, rest", async () => {
    const cookie = await sessionCookie(base, new Date());
    const goal = await choose();
    expect((await patchGoal(apiRequest(`/api/goals/${goal.id}`, { method: "PATCH", body: { reviewDate: addDays("2026-03-10", 7), doneWhen: "Three people have seen it" }, cookie }), params({ id: goal.id }))).status).toBe(200);
    const made = await (await post(cookie, "step", { title: "Build one working demo", minutes: 25, firstStep: "Write one customer problem" })).json();
    expect(made.home.step).toMatchObject({ firstStep: "Write one customer problem" });
    expect(made.home.goal.when.kind).toBe("review");
    const stuck = await (await post(cookie, "stuck", { obstacle: "start", dailyQuestId: made.home.step.id })).json();
    expect(stuck.advice.line).toBe("Do only this: Write one customer problem");
    expect((await (await post(cookie, "break", { minutes: 10 })).json()).home.rafa.mood).toBe("resting");
    expect((await (await post(cookie, "rest", { on: true })).json()).home.rafa).toMatchObject({ rest: true });
  });

  it("your records can be corrected and deleted by you, and by nobody else", async () => {
    await reportStuck(ctx, "other", null, "Noisy room");
    const [entry] = await listLog(base.sql, base.playerId);
    const [ana] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Ana') returning id`;
    const url = `/api/os/log/${entry.id}`;
    const strangers = await sessionCookie({ sql: base.sql, playerId: ana.id }, new Date());
    expect((await deleteLogRoute(apiRequest(url, { method: "DELETE", cookie: strangers }), params({ id: entry.id }))).status).toBe(404);
    const cookie = await sessionCookie(base, new Date());
    const fixed = await (await patchLogRoute(apiRequest(url, { method: "PATCH", body: { note: "Noisy café" }, cookie }), params({ id: entry.id }))).json();
    expect(fixed.log[0].note).toBe("Noisy café");
    expect((await (await deleteLogRoute(apiRequest(url, { method: "DELETE", cookie }), params({ id: entry.id }))).json()).log).toEqual([]);
  });

  it("nobody can answer for another player's task or session", async () => {
    const [ana] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Ana') returning id`;
    const id = (await getHome(ctx)).step!.id;
    const anas = ctxAt({ sql: base.sql, playerId: ana.id }, T0);
    await expect(saveOutcome(anas, { dailyQuestId: id, sessionId: null, finished: true, note: "Mine now", link: "" })).rejects.toThrow(/not on today/);
    await expect(reportStuck(anas, "start", id, "")).rejects.toThrow(/not on today/);
  });
});
