import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PATCH as patchContext } from "@/app/api/os/context/[id]/route";
import { GET as getContextRoute, POST as postContext } from "@/app/api/os/context/route";
import { GET as deviceState } from "@/app/api/os/device-state/route";
import { POST as focusRoute } from "@/app/api/os/focus/[action]/route";
import { PUT as putPlan } from "@/app/api/os/plan/route";
import { GET as todayRoute } from "@/app/api/os/today/route";
import { exportPlayerData } from "@/lib/server/services/export";
import { runDeviceAction } from "@/lib/server/services/device-actions";
import { stateFor } from "@/lib/server/services/device-view";
import {
  addContext,
  addTask,
  answerNotYet,
  deleteContext,
  getToday,
  listContext,
  pauseFocus,
  resumeFocus,
  savePlan,
  startFocus,
  stopFocus,
  updateContext,
} from "@/lib/server/services/lifeos";
import { completeQuest } from "@/lib/server/services/quests";
import { seedPlayer } from "@/lib/server/services/seed";
import { apiRequest, closeDb, ctxAt, params, resetDb, sessionCookie } from "../helpers/db";

// Darwin is UTC+9:30, so this is 10:00 local on 15 December.
const MORNING = new Date("2026-12-15T00:30:00Z");
const later = (minutes: number, from = MORNING) => new Date(from.getTime() + minutes * 60_000);

let base: Awaited<ReturnType<typeof resetDb>>;
beforeEach(async () => {
  base = await resetDb(MORNING);
});
afterAll(closeDb);

const at = (now: Date) => ctxAt(base, now);
const open = async (now = MORNING) => (await getToday(at(now))).tasks.filter((t) => !t.autoOnly && !t.done);

async function otherPlayer() {
  const [p] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Ana') returning id`;
  await base.sql.begin((tx) => seedPlayer(tx, p.id, "2026-12-15"));
  return { sql: base.sql, playerId: p.id };
}

describe("today", () => {
  it("starts the morning at 0, provisional, with activity unknown rather than failed", async () => {
    const t = await getToday(at(MORNING));
    expect(t.date).toBe("2026-12-15");
    expect(t.tasks.length).toBeGreaterThan(0);
    expect(t.score).toMatchObject({ score: 0, provisional: true, coverage: 90 });
    expect(t.score.parts.find((p) => p.key === "balance")?.earned).toBeNull();
    expect(t.path.steps.length).toBeGreaterThan(0);
  });

  it("counts a completed quest once", async () => {
    const [task] = await open();
    await completeQuest(at(later(5)), task.id);
    const first = await getToday(at(later(6)));
    expect(first.score.score).toBeGreaterThan(0);
    await completeQuest(at(later(7)), task.id).catch(() => {});
    expect((await getToday(at(later(8)))).score.score).toBe(first.score.score);
  });
});

describe("plan", () => {
  it("saves what you committed to and keeps an audit trail", async () => {
    const [a, b] = await open();
    const items = [
      { dailyQuestId: a.id, importance: 3, minutes: 40 },
      { dailyQuestId: b.id, importance: 1, minutes: 10 },
    ];
    await savePlan(at(MORNING), { focusTargetMinutes: 60, bedtimeMinute: 1320, items });
    await savePlan(at(later(1)), { focusTargetMinutes: 30, bedtimeMinute: 1320, items: items.slice(0, 1) });

    const t = await getToday(at(later(2)));
    expect(t.plan).toEqual({ saved: true, focusTargetMinutes: 30, bedtimeMinute: 1320 });
    expect(t.tasks.filter((x) => x.planned).map((x) => x.id)).toEqual([a.id]);
    const [{ n }] = await base.sql<{ n: number }[]>`select count(*)::int as n from plan_revisions`;
    expect(n).toBe(2);
  });

  it("refuses duplicates and tasks that are not yours", async () => {
    const [mine] = await open();
    const ana = await otherPlayer();
    const theirs = (await getToday({ ...ana, now: MORNING })).tasks[0];
    const item = (id: string) => ({ dailyQuestId: id, importance: 2, minutes: 15 });
    const plan = (ids: string[]) => savePlan(at(MORNING), { focusTargetMinutes: 50, bedtimeMinute: 1350, items: ids.map(item) });
    await expect(plan([mine.id, mine.id])).rejects.toMatchObject({ status: 400 });
    await expect(plan([theirs.id])).rejects.toMatchObject({ status: 400 });
    await expect(startFocus(at(MORNING), theirs.id, 25)).rejects.toMatchObject({ status: 404 });
  });
});

describe("your own tasks", () => {
  it("adds a one-off that counts today, can be completed, and is gone tomorrow", async () => {
    const before = await open();
    await savePlan(at(MORNING), {
      focusTargetMinutes: 50,
      bedtimeMinute: 1350,
      items: [{ dailyQuestId: before[0].id, importance: 2, minutes: 15 }],
    });
    await addTask(at(later(1)), { pillar: "mental", title: "Finish assignment 45 min", everyDay: false });
    const added = (await getToday(at(later(2)))).tasks.find((x) => x.title === "Finish assignment 45 min")!;
    expect(added).toMatchObject({ planned: true, minutes: 45, done: false });
    await completeQuest(at(later(3)), added.id);
    expect((await getToday(at(later(4)))).score.score).toBeGreaterThan(0);

    const tomorrow = await getToday(at(later(24 * 60)));
    expect(tomorrow.tasks.map((x) => x.title)).not.toContain("Finish assignment 45 min");
  });

  it("repeats a daily one, and one-offs never use up the quest limit", async () => {
    for (let i = 0; i < 20; i++) await addTask(at(MORNING), { pillar: "financial", title: `One off ${i}`, everyDay: false });
    await addTask(at(MORNING), { pillar: "financial", title: "Check budget", everyDay: true });
    const tomorrow = await getToday(at(later(24 * 60)));
    expect(tomorrow.tasks.map((x) => x.title)).toContain("Check budget");
    expect(tomorrow.tasks.some((x) => x.title.startsWith("One off"))).toBe(false);
  });
});

describe("focus timer", () => {
  it("lives on the server, so a reload or a closed laptop changes nothing", async () => {
    await startFocus(at(MORNING), null, 25);
    await expect(startFocus(at(later(1)), null, 25)).rejects.toMatchObject({ status: 409 });
    expect((await getToday(at(later(10)))).focus).toMatchObject({ status: "running", remainingSeconds: 15 * 60 });

    await pauseFocus(at(later(10)));
    expect((await getToday(at(later(30)))).focus).toMatchObject({ status: "paused", remainingSeconds: 15 * 60 });
    await resumeFocus(at(later(30)));

    const done = await getToday(at(later(120)));
    expect(done.focus).toBeNull();
    expect(done.focusMinutes).toBe(25);
    expect(done.focusSessions).toBe(1);
    expect((await getToday(at(later(121)))).focusSessions).toBe(1);
  });

  it("keeps the minutes from a stopped session without calling it completed", async () => {
    await startFocus(at(MORNING), null, 25);
    await stopFocus(at(later(12)));
    const t = await getToday(at(later(13)));
    expect(t).toMatchObject({ focusMinutes: 12, focusSessions: 0, focus: null });
    await expect(stopFocus(at(later(14)))).rejects.toMatchObject({ status: 409 });
  });

  it("starts a new day at Darwin midnight", async () => {
    const lateNight = new Date("2026-12-15T14:20:00Z"); // 23:50 in Darwin
    await startFocus(at(lateNight), null, 25);
    const next = await getToday(at(later(15, lateNight))); // 00:05
    expect(next.date).toBe("2026-12-16");
    expect(next.focusMinutes).toBe(0);
    expect(next.tasks.every((t) => !t.done)).toBe(true);
    const after = await getToday(at(later(30, lateNight)));
    expect(after.focus).toBeNull();
    expect(after.focusMinutes).toBe(0);
  });
});

describe("personal context", () => {
  it("can be added, confirmed, edited, exported and deleted", async () => {
    await addContext(at(MORNING), "value", "Use technology with intention", "import");
    expect(await addContext(at(MORNING), "value", "Use technology with intention", "import")).toBe(false);
    let [item] = await listContext(base.sql, base.playerId);
    expect(item).toMatchObject({ source: "import", verified: false });

    await updateContext(at(later(1)), item.id, { verified: true });
    await updateContext(at(later(2)), item.id, { body: "Be intentional with screens" });
    [item] = await listContext(base.sql, base.playerId);
    expect(item).toMatchObject({ source: "user", verified: true, body: "Be intentional with screens" });

    const backup = await exportPlayerData(base.sql, base.playerId);
    expect(backup.data.context_items).toHaveLength(1);
    await deleteContext(at(later(3)), item.id);
    expect(await listContext(base.sql, base.playerId)).toEqual([]);
  });

  it("is private to its owner", async () => {
    await addContext(at(MORNING), "identity", "Private note");
    const [item] = await listContext(base.sql, base.playerId);
    const ana = await otherPlayer();
    expect(await listContext(ana.sql, ana.playerId)).toEqual([]);
    await expect(updateContext({ ...ana, now: MORNING }, item.id, { body: "x" })).rejects.toMatchObject({ status: 404 });
    await expect(deleteContext({ ...ana, now: MORNING }, item.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("API", () => {
  it("needs a session and blocks cross-site writes", async () => {
    expect((await todayRoute(apiRequest("/api/os/today"))).status).toBe(401);
    expect((await deviceState(apiRequest("/api/os/device-state"))).status).toBe(401);
    const cookie = await sessionCookie(base, new Date());
    const evil = apiRequest("/api/os/plan", { method: "PUT", body: {}, cookie, origin: "https://evil.example" });
    expect((await putPlan(evil)).status).toBe(403);
  });

  it("validates input", async () => {
    const cookie = await sessionCookie(base, new Date());
    const start = (action: string, body: unknown) =>
      focusRoute(apiRequest(`/api/os/focus/${action}`, { body, cookie }), params({ action }));
    expect((await start("start", { minutes: 0 })).status).toBe(400);
    expect((await start("explode", {})).status).toBe(404);
    expect((await postContext(apiRequest("/api/os/context", { body: { kind: "secret", body: "x" }, cookie }))).status).toBe(400);
    const patch = apiRequest("/api/os/context/nope", { method: "PATCH", body: { verified: true }, cookie });
    expect((await patchContext(patch, params({ id: "nope" }))).status).toBe(404);
    expect((await getContextRoute(apiRequest("/api/os/context", { cookie }))).status).toBe(200);
  });

  it("gives the device a small answer with no personal context in it", async () => {
    const cookie = await sessionCookie(base, new Date());
    await postContext(apiRequest("/api/os/context", { body: { kind: "identity", body: "SECRET-MARKER" }, cookie }));
    const res = await deviceState(apiRequest("/api/os/device-state", { cookie }));
    const text = await res.text();
    expect(text).not.toContain("SECRET-MARKER");
    expect(text.length).toBeLessThan(2000); // up to eight tasks and the four agents' lines included; the hard budget is 3000 (DEVICE_CONTRACT.md)
    expect(JSON.parse(text)).toMatchObject({ version: 1, provisional: true, focus: null });
    expect(JSON.parse(text).wins).toHaveLength(4);
  });
});

describe("the Done? question after a timer", () => {
  const named = async (title: RegExp, now = MORNING) => (await getToday(at(now))).tasks.find((t) => title.test(t.title))!;
  const ask = async (minutes: number) => (await getToday(at(later(minutes)))).ask;

  it("is asked when the timer ends, ticks nothing by itself, and waits for an answer", async () => {
    const code = await named(/^Code/);
    await startFocus(at(MORNING), code.id, 60);
    expect(await ask(59)).toBeNull();
    expect(await ask(60)).toEqual({ taskId: code.id, title: "Code for 60 minutes", minutes: 60 });
    expect((await named(/^Code/, later(180))).done).toBe(false);
    expect((await ask(180))?.taskId).toBe(code.id);
  });

  it("yes is the normal way to finish a task, and ends the question", async () => {
    const code = await named(/^Code/);
    await startFocus(at(MORNING), code.id, 60);
    const ctx = at(later(61));
    const before = await stateFor(ctx);
    expect(before.ask).toEqual({ id: code.id, title: "Code", min: 60 });
    expect(JSON.stringify(before).length).toBeLessThan(2000);
    expect(await runDeviceAction(ctx, { action: "complete", taskId: before.ask!.id })).toBe("done");
    const after = await stateFor(at(later(62)));
    expect(after).not.toHaveProperty("ask");
    expect(after.wins[0]).toBe(true);
    expect(after.world.xp).toBeGreaterThan(before.world.xp); // the board celebrates on this
  });

  it("not yet keeps the task open and stays quiet until you give it more time", async () => {
    const code = await named(/^Code/);
    await startFocus(at(MORNING), code.id, 60);
    expect(await runDeviceAction(at(later(61)), { action: "not_yet", taskId: code.id })).toBe("kept open");
    expect(await ask(62)).toBeNull();
    expect((await named(/^Code/, later(62))).done).toBe(false);
    await startFocus(at(later(70)), code.id, 25);
    expect(await ask(95)).toMatchObject({ taskId: code.id, minutes: 85 });
  });

  it("two shorter timers add up", async () => {
    const code = await named(/^Code/);
    await startFocus(at(MORNING), code.id, 60);
    await stopFocus(at(later(30)));
    expect(await ask(31)).toBeNull();
    await startFocus(at(later(40)), code.id, 30);
    expect(await ask(70)).toMatchObject({ taskId: code.id, minutes: 60 });
  });

  it("never interrupts a timer, then asks about the newest task first", async () => {
    const code = await named(/^Code/), read = await named(/^Read/);
    await startFocus(at(MORNING), code.id, 60);
    await startFocus(at(later(61)), read.id, 20);
    expect(await ask(70)).toBeNull();
    await pauseFocus(at(later(71)));
    expect(await ask(72)).toBeNull();
    await resumeFocus(at(later(73)));
    expect((await ask(90))?.taskId).toBe(read.id);
    await completeQuest(at(later(91)), read.id);
    expect((await ask(92))?.taskId).toBe(code.id);
  });

  it("is never about another day, or about somebody else's timers", async () => {
    const code = await named(/^Code/);
    await startFocus(at(MORNING), code.id, 60);
    expect(await ask(24 * 60)).toBeNull();
    const ana = await otherPlayer();
    await answerNotYet({ ...at(later(61)), playerId: ana.playerId }, code.id);
    expect((await ask(62))?.taskId).toBe(code.id);
    expect((await getToday({ ...at(later(62)), playerId: ana.playerId })).ask).toBeNull();
  });

  it("the web page can answer not yet, and refuses anything that is not a task", async () => {
    const code = await named(/^Code/);
    await startFocus(at(MORNING), code.id, 60);
    await getToday(at(later(61)));
    const cookie = await sessionCookie(base, new Date());
    const send = (body: unknown) => focusRoute(apiRequest("/api/os/focus/not_yet", { body, cookie }), params({ action: "not_yet" }));
    expect((await send({})).status).toBe(400);
    expect((await send({ dailyQuestId: code.id })).status).toBe(200);
  });
});
