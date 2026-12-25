import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as tickRoute } from "@/app/api/os/tick/route";
import { exportPlayerData } from "@/lib/server/services/export";
import {
  addRule,
  deleteActivityData,
  getSettings,
  listRules,
  readRows,
  respondToIntervention,
  syncActivity,
  tickActivity,
  updateSettings,
} from "@/lib/server/services/activity";
import { ActivityUnavailable, type Fetched } from "@/lib/server/lifeos/activitywatch";
import { addContext, getToday, startFocus } from "@/lib/server/services/lifeos";
import { seedPlayer } from "@/lib/server/services/seed";
import { stateFor } from "@/lib/server/services/device-view";
import { FACTOR_IDS } from "@/lib/shared/lifeos/purpose";
import { goalsOf } from "@/lib/shared/lifeos/vision";
import type { Interval } from "@/lib/shared/lifeos/activity";
import { wakeAgents } from "@/lib/server/services/harness";
import { apiRequest, closeDb, ctxAt, resetDb, sessionCookie } from "../helpers/db";

const MIN = 60_000;
const NOON = new Date("2026-12-15T02:30:00Z"); // 12:00 in Darwin
const at = (minutes: number, from = NOON) => new Date(from.getTime() + minutes * MIN);

let base: Awaited<ReturnType<typeof resetDb>>;
beforeEach(async () => {
  base = await resetDb(NOON);
});
afterAll(closeDb);

const ctx = (now: Date) => ctxAt(base, now);
const win = (from: Date, startMin: number, endMin: number, app: string, title = "", domain: string | null = null): Interval => ({
  start: from.getTime() + startMin * MIN,
  end: from.getTime() + endMin * MIN,
  app,
  title,
  domain,
});
const feed = (intervals: Interval[]) => async (): Promise<Fetched> => ({ windows: intervals, afk: [], sources: { window: true, afk: true, web: false } });
const enable = () => updateSettings(ctx(NOON), { trackingEnabled: true });

describe("syncing", () => {
  it("does nothing until you switch tracking on", async () => {
    const r = await syncActivity(ctx(NOON), { fetcher: feed([win(NOON, -40, -1, "Code")]) });
    expect(r.status).toBe("paused");
    expect(await readRows(base.sql, base.playerId, at(-60), at(5))).toEqual([]);
  });

  it("stores minutes, never titles, and gives the same result when run twice", async () => {
    await enable();
    const intervals = [win(NOON, -40, -10, "Code", "SECRET-TITLE-123"), win(NOON, -10, -1, "Google Chrome", "SECRET-TITLE-456", "reddit.com")];
    expect((await syncActivity(ctx(NOON), { fetcher: feed(intervals), force: true })).status).toBe("ok");
    const first = await readRows(base.sql, base.playerId, at(-60), at(5));
    await syncActivity(ctx(at(1)), { fetcher: feed(intervals), force: true });
    expect(await readRows(base.sql, base.playerId, at(-60), at(5))).toEqual(first);

    const dump = JSON.stringify(await base.sql`select * from activity_minutes union all select * from activity_minutes limit 1`) + JSON.stringify(first);
    expect(dump).not.toContain("SECRET-TITLE");
    expect(first.some((r) => r.label === "reddit.com" && r.category === "distraction")).toBe(true);
    expect(first.some((r) => r.label === "Code" && r.category === "building")).toBe(true);
  });

  it("reports ActivityWatch being off without breaking today or inventing data", async () => {
    await enable();
    const down = async (): Promise<Fetched> => {
      throw new ActivityUnavailable("ActivityWatch isn't running on this Mac");
    };
    const r = await syncActivity(ctx(NOON), { fetcher: down, force: true });
    expect(r).toMatchObject({ status: "unavailable" });
    const t = await getToday(ctx(NOON));
    expect(t.activity).toMatchObject({ enabled: true, fresh: false, trackedMinutes: 0 });
    expect(t.activity.error).toContain("isn't running");
    expect(t.score.provisional).toBe(true);
    expect(t.score.parts.find((p) => p.key === "balance")?.earned).toBeNull();
  });

  it("assigns minutes to the right Darwin day around midnight, and catches up after a gap", async () => {
    await enable();
    const late = new Date("2026-12-15T14:25:00Z"); // 23:55 in Darwin
    await syncActivity(ctx(new Date("2026-12-15T14:28:00Z")), { fetcher: feed([win(late, 0, 3, "Code")]), force: true });
    // The laptop was busy through midnight; the next sync happens at 00:10.
    await syncActivity(ctx(new Date("2026-12-15T14:40:00Z")), { fetcher: feed([win(late, 0, 10, "Code")]), force: true });
    const days = await base.sql<{ d: string; n: number }[]>`select local_date::text as d, count(*)::int as n from activity_minutes group by 1 order by 1`;
    expect(days).toEqual([{ d: "2026-12-15", n: 5 }, { d: "2026-12-16", n: 5 }]);
  });
});

describe("digital balance in the score", () => {
  const sync = (now: Date, intervals: Interval[]) => syncActivity(ctx(now), { fetcher: feed(intervals), force: true });

  it("becomes measured after enough tracked time and drops with distraction over budget", async () => {
    await enable();
    await sync(NOON, [win(NOON, -90, -30, "Code")]);
    let t = await getToday(ctx(NOON));
    expect(t.score.parts.find((p) => p.key === "balance")?.earned).toBe(10);
    expect(t.score.coverage).toBe(100);

    await updateSettings(ctx(NOON), { distractionBudgetMinutes: 20 });
    await sync(NOON, [win(NOON, -90, -30, "Code"), win(NOON, -30, -1, "Chrome", "", "reddit.com")]);
    t = await getToday(ctx(NOON));
    expect(t.activity.distractionMinutes).toBeGreaterThan(20);
    expect(t.score.parts.find((p) => p.key === "balance")?.earned as number).toBeLessThan(10);
  });

  it("is not measured from a thin or stale picture", async () => {
    await enable();
    await sync(NOON, [win(NOON, -10, -1, "Code")]);
    expect((await getToday(ctx(NOON))).score.parts.find((p) => p.key === "balance")?.earned).toBeNull();
    await sync(NOON, [win(NOON, -90, -30, "Code")]);
    expect((await getToday(ctx(at(45)))).score.parts.find((p) => p.key === "balance")?.earned).toBeNull();
  });

  it("applies your own score weights", async () => {
    await updateSettings(ctx(NOON), { scoreWeights: { tasks: 0, wins: 0, focus: 100, balance: 0 } });
    const t = await getToday(ctx(NOON));
    expect(t.score.parts.map((p) => p.weight)).toEqual([0, 0, 100, 0]);
  });
});

describe("focus recovery", () => {
  const distracted = (now: Date, minutes = 6) => [win(now, -60, -minutes - 1, "Code"), win(now, -minutes, 0, "Chrome", "", "reddit.com")];

  async function focusing() {
    await enable();
    await startFocus(ctx(at(-30)), null, 25 + 30);
  }

  it("nudges once, then respects the cooldown, and a planned break stops it counting", async () => {
    await focusing();
    const now = at(0);
    const first = await tickActivity(ctx(now), { fetcher: feed(distracted(now)), force: true });
    expect(first.facts.pending?.message).toContain("reddit.com");
    const again = await tickActivity(ctx(at(1)), { fetcher: feed(distracted(at(1))), force: true });
    expect(again.facts.pending?.id).toBe(first.facts.pending?.id);
    const [{ n }] = await base.sql<{ n: number }[]>`select count(*)::int as n from intervention_events`;
    expect(n).toBe(1);

    await respondToIntervention(ctx(at(2)), first.facts.pending!.id, "break");
    const during = await tickActivity(ctx(at(3)), { fetcher: feed(distracted(at(3))), force: true });
    expect(during.facts.pending).toBeNull();
    expect(during.facts.summary.plannedBreakMinutes).toBeGreaterThan(0);
    await expect(respondToIntervention(ctx(at(3)), first.facts.pending!.id, "dismiss")).rejects.toMatchObject({ status: 404 });
  });

  it("shows a grumpy poodle while distracted and clears the nudge when you go back to work", async () => {
    await focusing();
    const now = at(0);
    const t1 = await tickActivity(ctx(now), { fetcher: feed(distracted(now)), force: true });
    expect(t1.facts.recovery.distractedNow).toBe(true);
    expect((await getToday(ctx(now))).pet.state).toBe("grumpy");

    const later = at(2);
    const t2 = await tickActivity(ctx(later), { fetcher: feed([...distracted(now), win(now, 0, 2, "Code")]), force: true });
    expect(t2.facts.recovery.distractedNow).toBe(false);
    expect(t2.facts.pending).toBeNull();
    expect((await getToday(ctx(later))).pet.state).toBe("happy"); // you came back: the poodle is happy for a few minutes
    const [s] = await base.sql<{ status: string }[]>`select status from intervention_events`;
    expect(s.status).toBe("recovered");
  });

  it("does not nudge without a running focus session", async () => {
    await enable();
    const r = await tickActivity(ctx(NOON), { fetcher: feed(distracted(NOON)), force: true });
    expect(r.facts.pending).toBeNull();
    expect(r.facts.recovery.reason).toBe("no focus session");
  });
});

describe("Remember Your Why", () => {
  const distracted = (now: Date, minutes = 6) => [win(now, -60, -minutes - 1, "Code"), win(now, -minutes, 0, "Chrome", "", "reddit.com")];
  async function focusing() {
    await enable();
    await startFocus(ctx(at(-30)), null, 25 + 30);
  }
  const sec = (d: Date, s: number) => new Date(d.getTime() + s * 1000);

  it("says why it matters and one next step, and never shows a site or an amount", async () => {
    await addContext(ctx(NOON), "long_term_goal", "Replace my evening restaurant job with $500 a week from technology work");
    await focusing();
    const now = at(0);
    const r = await tickActivity(ctx(now), { fetcher: feed(distracted(now)), force: true });
    expect(r.facts.pending).not.toBeNull();
    const t = await getToday(ctx(now));
    const nudge = t.intervention!;
    // Your seeded goals already state purposes (tuition, engineering, health): the most urgent one is chosen.
    expect(nudge.reminder).toMatchObject({ factor: "education", phase: "remember", alignment: "not_linked" });
    expect(nudge.message).toMatch(/university fees/);
    expect(nudge.message).toMatch(/Spend the next \d+ minutes/);
    expect(nudge.message).not.toMatch(/reddit|\$|\b500\b|13,?000|restaurant/);
    expect(nudge.reminder!.say.length).toBeLessThanOrEqual(34);
    expect(t.pet.state).toBe("grumpy");
    // The stored row keeps the plain, factual message (the audit trail); the view is composed from your purposes.
    const [row] = await base.sql<{ message: string }[]>`select message from intervention_events`;
    expect(row.message).toContain("reddit.com");
  });

  it("the world shows the purposes you really have (two small numbers), and the reminder's purpose while one is open", async () => {
    const calm = await stateFor(ctx(NOON));
    // The seeded goals already state purposes (tuition, engineering, health, mindfulness): they appear, the others do not yet.
    expect(calm.vision?.focus).toBeNull();
    const have = goalsOf(calm.vision!.goals);
    expect(have).toEqual(expect.arrayContaining(["education", "career", "health"]));
    expect(have).not.toContain("macbook");
    await addContext(ctx(NOON), "long_term_goal", "Save towards a MacBook upgrade");
    expect(goalsOf((await stateFor(ctx(NOON))).vision!.goals)).toContain("macbook");
    expect(JSON.stringify((await stateFor(ctx(NOON))).vision)).not.toMatch(/MacBook|tuition|university/i);

    await focusing();
    const now = at(0);
    await tickActivity(ctx(now), { fetcher: feed(distracted(now)), force: true });
    const open = await stateFor(ctx(now));
    expect(FACTOR_IDS[open.vision!.focus!]).toBe("education");
    expect(open.agents[0].say).toBe((await getToday(ctx(now))).intervention!.reminder!.say); // the card shows the same line the board speaks
    expect(JSON.stringify(open).length).toBeLessThan(2000);
  });

  it("is briefly grumpy, then encouraging, then happy once you return", async () => {
    await addContext(ctx(NOON), "long_term_goal", "Become an exceptional AI engineer");
    await focusing();
    const now = at(0);
    await tickActivity(ctx(now), { fetcher: feed(distracted(now)), force: true });
    expect((await getToday(ctx(sec(now, 30)))).pet.state).toBe("grumpy");

    const later = sec(now, 100);
    await tickActivity(ctx(later), { fetcher: feed(distracted(later)), force: true });
    const mid = await getToday(ctx(later));
    expect(mid.intervention?.reminder?.phase).toBe("next");
    expect(mid.intervention?.reminder?.say).toMatch(/^Next: /);
    expect(mid.pet.state).toBe("focused"); // still distracted, but the dog now encourages

    const back = at(3);
    await tickActivity(ctx(back), { fetcher: feed([...distracted(now), win(now, 0, 3, "Code")]), force: true });
    const happy = await getToday(ctx(sec(back, 20)));
    expect(happy.pet.state).toBe("happy");
    expect(happy.encouragement?.kind).toBe("returned");
    expect(happy.intervention).toBeNull();
    const calm = await getToday(ctx(sec(back, 200)));
    expect(calm.pet.state).toBe("focused");
  });

  it("changes the wording with each reminder of the day", async () => {
    await addContext(ctx(NOON), "long_term_goal", "Become an exceptional AI engineer");
    await addContext(ctx(NOON), "long_term_goal", "Secure my university fees");
    await focusing();
    const messages: string[] = [];
    let now = at(0);
    for (let i = 0; i < 2; i++) {
      await tickActivity(ctx(now), { fetcher: feed(distracted(now)), force: true });
      messages.push((await getToday(ctx(now))).intervention!.message);
      await respondToIntervention(ctx(sec(now, 5)), (await getToday(ctx(now))).intervention!.id, "dismiss");
      now = at(20 * (i + 1)); // past the 15 minute cooldown
    }
    expect(new Set(messages).size).toBe(2);
  });

  it("falls back to the plain nudge when there is no purpose, and ignores imported, unconfirmed context", async () => {
    await base.sql`update goals set status = 'archived' where player_id = ${base.playerId}`;
    await addContext(ctx(NOON), "long_term_goal", "Become an exceptional AI engineer", "import"); // not confirmed
    await focusing();
    const now = at(0);
    await tickActivity(ctx(now), { fetcher: feed(distracted(now)), force: true });
    const t = await getToday(ctx(now));
    expect(t.intervention?.reminder).toBeUndefined();
    expect(t.intervention?.message).toContain("reddit.com");
  });

  it("puts the reminder on Iris's line and nothing else about you on the device", async () => {
    const { deviceState } = await import("@/lib/shared/lifeos/device");
    await addContext(ctx(NOON), "long_term_goal", "Replace my evening restaurant job with $500 a week from technology work");
    await focusing();
    const now = at(0);
    await tickActivity(ctx(now), { fetcher: feed(distracted(now)), force: true });
    const today = await getToday(ctx(now));
    const state = deviceState(today, now);
    expect(state.agents[0].say).toBe(today.intervention!.reminder!.say);
    expect(state.agents[0].say.length).toBeLessThanOrEqual(34);
    expect(JSON.stringify(state)).not.toMatch(/restaurant|evening job|\$|\b500\b|13,?000/);
    expect(JSON.stringify(state).length).toBeLessThan(2000);
  });

  it("snooze stops reminders and a planned break is never a distraction", async () => {
    const { snooze } = await import("@/lib/server/services/activity");
    await addContext(ctx(NOON), "long_term_goal", "Become an exceptional AI engineer");
    await focusing();
    await snooze(ctx(at(-1)), 30);
    const now = at(0);
    const r = await tickActivity(ctx(now), { fetcher: feed(distracted(now)), force: true });
    expect(r.facts.pending).toBeNull();
    expect(r.facts.recovery.reason).toBe("snoozed");
  });
});

describe("controls and privacy", () => {
  it("lets you correct a classification, and keeps rules and data private to you", async () => {
    await addRule(ctx(NOON), { matchType: "site", value: "Reddit.com", category: "learning" });
    expect(await listRules(base.sql, base.playerId)).toMatchObject([{ value: "reddit.com", category: "learning" }]);
    await enable();
    await syncActivity(ctx(NOON), { fetcher: feed([win(NOON, -40, -1, "Chrome", "", "reddit.com")]), force: true });
    expect((await readRows(base.sql, base.playerId, at(-60), at(5)))[0].category).toBe("learning");

    const [p] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Ana') returning id`;
    await base.sql.begin((tx) => seedPlayer(tx, p.id, "2026-12-15"));
    expect(await listRules(base.sql, p.id)).toEqual([]);
    expect(await readRows(base.sql, p.id, at(-60), at(5))).toEqual([]);
    expect((await getSettings(base.sql, p.id)).trackingEnabled).toBe(false);
  });

  it("deletes everything on request, and includes it in the export", async () => {
    await enable();
    await syncActivity(ctx(NOON), { fetcher: feed([win(NOON, -40, -1, "Code")]), force: true });
    const backup = await exportPlayerData(base.sql, base.playerId);
    expect((backup.data.activity_minutes as unknown[]).length).toBeGreaterThan(0);
    await deleteActivityData(ctx(NOON), "all");
    expect(await readRows(base.sql, base.playerId, at(-60), at(5))).toEqual([]);
    const [{ n }] = await base.sql<{ n: number }[]>`select count(*)::int as n from activity_state`;
    expect(n).toBe(0);
  });

  it("needs a session for the tick route", async () => {
    expect((await tickRoute(apiRequest("/api/os/tick", { method: "POST", body: {} }))).status).toBe(401);
    const cookie = await sessionCookie(base, new Date());
    expect((await tickRoute(apiRequest("/api/os/tick", { method: "POST", body: {}, cookie }))).status).toBe(200);
  });
});

describe("the board asking for updates (no dashboard open)", () => {
  const distracted = feed([win(NOON, -30, 0, "Google Chrome", "", "reddit.com")]);
  const rows = () => readRows(base.sql, base.playerId, at(-60), at(5));

  it("reads new activity once tracking is on", async () => {
    await enable();
    await wakeAgents(ctx(NOON), { fetcher: distracted, force: true });
    expect((await rows()).some((r) => r.category === "distraction")).toBe(true);
  });

  it("stores nothing while tracking is off", async () => {
    await wakeAgents(ctx(NOON), { fetcher: distracted, force: true });
    expect(await rows()).toEqual([]);
  });
});

describe("the whole chain with Safari, which gives only a page title", () => {
  it("YouTube during a focus session reaches the board as a reminder", async () => {
    await enable();
    await startFocus(ctx(at(-30)), null, 55);
    const now = at(0);
    await tickActivity(ctx(now), { fetcher: feed([win(now, -60, -7, "Code"), win(now, -6, 0, "Safari", "(2) Funny cats - YouTube")]), force: true });
    const t = await getToday(ctx(now));
    expect(t.intervention).not.toBeNull();
    expect(t.pet.state).toBe("grumpy");
    const state = await stateFor(ctx(now));
    expect(state.agents[0].say).toBe(t.intervention!.reminder!.say);
    expect(state.vision?.focus).not.toBeNull();
  });
});
