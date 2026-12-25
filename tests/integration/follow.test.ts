import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as createTokenRoute } from "@/app/api/os/device-tokens/route";
import { POST as deviceAction } from "@/app/api/os/device-action/route";
import { GET as deviceStateRoute } from "@/app/api/os/device-state/route";
import { GET as listEarn, POST as addEarn } from "@/app/api/os/earn/route";
import { PATCH as patchEarn } from "@/app/api/os/earn/[id]/route";
import { PATCH as patchPromise, POST as makePromiseRoute } from "@/app/api/os/promise/route";
import { POST as stuckRoute } from "@/app/api/os/stuck/route";
import { GET as todayRoute } from "@/app/api/os/today/route";
import type { DeviceStateV1 } from "@/lib/shared/lifeos/device";
import { FIND_CLIENT, smallerStep } from "@/lib/shared/lifeos/follow";
import type { LifeToday } from "@/lib/shared/lifeos/types";
import { apiRequest, closeDb, params, resetDb, sessionCookie } from "../helpers/db";

/**
 * The whole follow-through flow, website and board together, through the same endpoints the browser and the ESP32 call.
 * The clock is moved like a real day (every route reads "now" from it): nothing here touches your real data.
 */
const DAY1 = "2027-01-11";
const DAY2 = "2027-01-12";
const DAY3 = "2027-01-13";
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+09:30`); // Darwin time
const clock = (d: Date) => vi.setSystemTime(d);
const CLIENT = "Joe's Plumbing";

type Route = (req: NextRequest, route: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Board = DeviceStateV1 & { result?: string };

let base: Awaited<ReturnType<typeof resetDb>>;
let cookie: string;
let token: string;
let readOnly: string;
/** Every answer the board received, as sent: checked for anything private. */
let wire: string[] = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: at(DAY1, "14:00") });
  base = await resetDb(new Date());
  cookie = await sessionCookie(base, new Date());
  const mint = async (canControl: boolean) =>
    (await (await createTokenRoute(apiRequest("/api/os/device-tokens", { body: { label: "Desk board", canControl }, cookie }), params({}))).json()).token as string;
  token = await mint(true);
  readOnly = await mint(false);
  wire = [];
});
afterEach(() => vi.useRealTimers());
afterAll(closeDb);

/** The website, with your login, like the browser. */
async function site(route: Route, path: string, opts: { body?: unknown; method?: string; id?: string } = {}) {
  const res = await route(apiRequest(path, { body: opts.body, method: opts.method, cookie }), params(opts.id ? { id: opts.id } : {}));
  return { status: res.status, body: await res.json() };
}

/** The board: exactly what the ESP32 sends, with its device token. */
const board = {
  async state(): Promise<Board> {
    const res = await deviceStateRoute(new NextRequest("http://localhost:3000/api/os/device-state", { headers: { authorization: `Bearer ${token}`, host: "localhost:3000" } }));
    expect(res.status).toBe(200);
    const text = await res.text();
    wire.push(text);
    return JSON.parse(text);
  },
  async press(body: { action: string; taskId?: string }, with_ = token): Promise<Board & { status: number }> {
    const res = await deviceAction(
      new NextRequest("http://localhost:3000/api/os/device-action", {
        method: "POST",
        headers: { authorization: `Bearer ${with_}`, host: "localhost:3000", "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    const text = await res.text();
    wire.push(text);
    return { ...JSON.parse(text), status: res.status };
  },
};

const todayOnSite = async () => (await site(todayRoute, "/api/os/today")).body.today as LifeToday;

async function promiseDemo(extra: Record<string, unknown> = {}) {
  const added = await site(addEarn, "/api/os/earn", { body: { title: `${CLIENT}: AI quote tool`, stage: "interested" } });
  const made = await site(makePromiseRoute, "/api/os/promise", {
    body: { title: added.body.today.earn.action, why: "Earn towards the MacBook", doneWhen: "A demo the client can click through", minutes: 120, opportunityId: added.body.items[0].id, ...extra },
  });
  expect(made.status).toBe(200);
  return { opportunityId: added.body.items[0].id as string, today: made.body.today as LifeToday };
}

describe("the scenario: two hours, a client demo, stuck, one feature, the next morning", () => {
  it("the website and the board follow through together, and Rafa remembers the next morning", async () => {
    // 14:00. Two hours free, earning towards the MacBook, an AI tool for a potential client who is interested.
    const added = await site(addEarn, "/api/os/earn", { body: { title: `${CLIENT}: AI quote tool`, stage: "interested" } });
    expect(added.status).toBe(200);
    const opp = added.body.items[0];
    // Rafa recommends: "Build client demo."
    expect(added.body.today.earn).toMatchObject({ action: "Build client demo", opportunityId: opp.id });

    // One tap on the website: promise it for today, two hours.
    const made = await site(makePromiseRoute, "/api/os/promise", {
      body: { title: "Build client demo", why: "Earn towards the MacBook", doneWhen: "A demo the client can click through", minutes: 120, opportunityId: opp.id },
    });
    expect(made.status).toBe(200);
    const promiseTask = made.body.today.follow.promise.taskId as string;
    expect(promiseTask).toMatch(/^[0-9a-f-]{36}$/);

    // The board shows it as the one next action, with its first small step.
    let s = await board.state();
    expect(s.next).toMatchObject({ id: promiseTask, title: "Build client demo", min: 120, why: "Start: Build one working feature" });
    expect(s.tasks.map((x) => x.id)).toContain(promiseTask);

    // I start a focus session: right tap.
    s = await board.press({ action: "toggle", taskId: promiseTask });
    expect(s.result).toBe("started");
    expect(s.focus).toMatchObject({ status: "running", plannedSeconds: 7200 });

    // 14:25. I become stuck: the menu's "I'm stuck".
    clock(at(DAY1, "14:25"));
    s = await board.press({ action: "stuck", taskId: promiseTask });
    expect(s.result).toBe("smaller step: 5 min");
    // Rafa suggests "Build one working feature", with a five-minute timer. The 25 minutes on the demo still count.
    expect(s.task?.title).toBe("Build one working feature");
    expect(s.focus).toMatchObject({ status: "running", plannedSeconds: 300 });
    expect(s.focusMinutes).toBe(25);
    // Rafa's stuck log has it too, on the demo task (the big one), not on the new step.
    const log = await base.sql<{ obstacle: string; daily_quest_id: string }[]>`select obstacle, daily_quest_id from action_log where kind = 'stuck'`;
    expect(log).toEqual([{ obstacle: "too_big", daily_quest_id: promiseTask }]);

    // 14:30. The five minutes are up: the board asks "Done?" about the small step.
    clock(at(DAY1, "14:30"));
    s = await board.state();
    expect(s.focus).toBeNull();
    expect(s.ask).toMatchObject({ title: "Build one working feature", min: 5 });

    // I completed the feature: right button, yes.
    s = await board.press({ action: "complete", taskId: s.ask!.id });
    expect(s.result).toBe("done");

    // Rafa records the progress and recommends the next unfinished step. The demo itself is NOT done.
    expect(s.next).toMatchObject({ id: promiseTask, title: "Build client demo", why: "Next: Make it work end to end" });
    expect(s.tasks.find((x) => x.id === promiseTask)?.done).toBe(false);
    const evening = await todayOnSite();
    expect(evening.follow).toMatchObject({ done: ["Build one working feature"], next: "Make it work end to end", openStep: null });
    expect(evening.follow?.promise).toMatchObject({ title: "Build client demo", carried: 0 });

    // The next morning, 08:00, a fresh fetch (as after a board restart): Rafa remembers where I stopped.
    clock(at(DAY2, "08:00"));
    s = await board.state();
    expect(s.date).toBe(DAY2);
    expect(s.brief).toEqual(["You promised: Build client demo", "Done: Build one working feature", "Next: Make it work end to end"]);
    expect(s.next).toMatchObject({ title: "Build client demo", min: 120, why: "Next: Make it work end to end" });
    expect(s.next!.id).not.toBe(promiseTask); // today's own task for the same promise
    expect((await todayOnSite()).follow?.promise).toMatchObject({ carried: 1, madeBefore: true });

    // Nothing private reached the board: no client name, no note, no amount.
    const sent = wire.join("\n");
    expect(sent).not.toContain("Joe");
    expect(sent).not.toContain("Earn towards");
    expect(sent).not.toContain("click through");
    expect(sent).not.toMatch(/A?\$\s?\d/);
  });
});

describe("follow-through rules", () => {
  it("finishing the promise's own task closes it, and the income action stays", async () => {
    const { today } = await promiseDemo();
    const s = await board.press({ action: "complete", taskId: today.follow!.promise!.taskId! });
    expect(s.result).toBe("done");
    const t = await todayOnSite();
    expect(t.follow?.promise).toBeNull();
    expect(t.earn?.action).toBe("Build client demo");
    const [p] = await base.sql<{ status: string }[]>`select status from promises`;
    expect(p.status).toBe("done");
  });

  it("one promise at a time", async () => {
    await promiseDemo();
    const again = await site(makePromiseRoute, "/api/os/promise", { body: { title: "Something else", minutes: 30 } });
    expect(again.status).toBe(409);
  });

  it("a promise made in the evening for tomorrow is on tomorrow's board, not tonight's", async () => {
    clock(at(DAY1, "21:00"));
    const made = await site(makePromiseRoute, "/api/os/promise", { body: { title: "Write the proposal", minutes: 60, when: "tomorrow" } });
    expect(made.body.today.follow.promise).toMatchObject({ forDate: DAY2, taskId: null });
    expect((made.body.today as LifeToday).tasks.some((x) => x.title === "Write the proposal")).toBe(false);
    clock(at(DAY2, "07:30"));
    const s = await board.state();
    expect(s.next).toMatchObject({ title: "Write the proposal", min: 60, why: "Start: Write the opening paragraph" });
    expect(s.brief?.[0]).toBe("You promised: Write the proposal");
  });

  it("after two days it asks what is in the way, and the answer makes it shorter or lets it go", async () => {
    await promiseDemo();
    clock(at(DAY3, "09:00"));
    let t = await todayOnSite();
    expect(t.follow?.promise?.carried).toBe(2);
    const shorter = await site(patchPromise, "/api/os/promise", { method: "PATCH", body: { reason: "no_time" } });
    expect(shorter.body.say).toMatch(/30 minutes/);
    const s = await board.state();
    expect(s.next).toMatchObject({ title: "Build client demo", min: 30 });

    const gone = await site(patchPromise, "/api/os/promise", { method: "PATCH", body: { reason: "not_important" } });
    expect(gone.status).toBe(200);
    t = gone.body.today;
    expect(t.follow?.promise).toBeNull();
    expect(t.tasks.find((x) => x.title === "Build client demo")?.skipped).toBe(true); // it never counts against you
    const [p] = await base.sql<{ status: string; reason: string }[]>`select status, reason from promises`;
    expect(p).toEqual({ status: "dropped", reason: "not_important" });
  });

  it("a stage is never money: 'Paid' records no payment and the income action moves on", async () => {
    const { opportunityId } = await promiseDemo();
    const before = await base.sql`select id from savings_ledger`;
    const paid = await site(patchEarn, `/api/os/earn/${opportunityId}`, { method: "PATCH", id: opportunityId, body: { stage: "paid" } });
    expect(paid.status).toBe(200);
    expect((await base.sql`select id from savings_ledger`).length).toBe(before.length);
    expect(paid.body.today.earn).toMatchObject({ action: FIND_CLIENT.action, opportunityId: null });
  });

  it("the client's name stays on the Earn card: not in today's record (which the agents read), not on the board", async () => {
    await promiseDemo();
    const list = await site(listEarn, "/api/os/earn");
    expect(JSON.stringify(list.body.items)).toContain(CLIENT);
    expect(JSON.stringify(await todayOnSite())).not.toContain("Joe");
    expect(JSON.stringify(await board.state())).not.toContain("Joe");
  });

  it("I'm stuck works on any task from the website, and finishing the step never finishes the task", async () => {
    const t = await todayOnSite();
    const parent = t.tasks.find((x) => !x.done && !x.autoOnly && x.minutes > 5)!;
    const r = await site(stuckRoute, "/api/os/stuck", { body: { taskId: parent.id } });
    expect(r.status).toBe(200);
    expect(r.body.step.title).toBe(smallerStep(parent.title));
    expect(r.body.today.focus).toMatchObject({ dailyQuestId: r.body.step.id, plannedSeconds: 300 });
    const done = await board.press({ action: "complete", taskId: r.body.step.id });
    expect(done.result).toBe("done");
    expect(done.tasks.find((x) => x.id === parent.id)?.done).toBe(false);
  });

  it("stuck again on a small step adds nothing new: five more minutes on it", async () => {
    const { today } = await promiseDemo();
    const first = await board.press({ action: "stuck", taskId: today.follow!.promise!.taskId! });
    const again = await board.press({ action: "stuck", taskId: first.task!.id });
    expect(again.result).toBe("smaller step: 5 min");
    expect(again.task!.id).toBe(first.task!.id);
    expect((await base.sql`select 1 from follow_tasks where kind = 'step'`).length).toBe(1);
  });

  it("with nothing open to make smaller it says so and changes nothing; a read-only board cannot press it", async () => {
    const t = await todayOnSite();
    const manual = t.tasks.find((x) => !x.done && !x.autoOnly)!;
    await board.press({ action: "complete", taskId: manual.id });
    const s = await board.press({ action: "stuck", taskId: manual.id });
    expect(s.result).toBe("pick an open task");
    expect(s.focus).toBeNull();
    expect((await board.press({ action: "stuck" }, readOnly)).status).toBe(403);
    expect((await base.sql`select 1 from follow_tasks`).length).toBe(0);
  });
});
