import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as postWorkout } from "@/app/api/body/workouts/route";
import { POST as postJournal } from "@/app/api/journal/route";
import { GET as getStoryRoute } from "@/app/api/story/route";
import { completeQuest } from "@/lib/server/services/quests";
import { seedPlayer } from "@/lib/server/services/seed";
import { buildState } from "@/lib/server/services/state";
import { getStory } from "@/lib/server/services/story";
import { pillarXp } from "@/lib/server/services/progress";
import type { Story } from "@/lib/shared/story";
import { addDays, localDate } from "@/lib/shared/time";
import { apiRequest, closeDb, ctxAt, resetDb, rid, sessionCookie } from "../helpers/db";

let base: Awaited<ReturnType<typeof resetDb>>;
let cookie: string;
const ctx = () => ctxAt(base, new Date());

beforeEach(async () => {
  base = await resetDb();
  cookie = await sessionCookie(base);
});
afterAll(closeDb);

const story = async (query = "", c = cookie) => {
  const res = await getStoryRoute(apiRequest(`/api/story${query}`, { cookie: c }));
  return { status: res.status, body: (await res.json()) as { ok: boolean; story: Story; error?: string } };
};

describe("your story", () => {
  it("is empty before anything is recorded, with nowhere older to go", async () => {
    const { status, body } = await story();
    expect(status).toBe(200);
    expect(body.story.days).toEqual([]);
    expect(body.story.to).toBe(localDate());
    expect(body.story.next).toBeNull();
  });

  it("shows the real quests, workouts and notes of the day", async () => {
    const state = await buildState(ctx());
    const q = state.today.quests.find((x) => x.pillar === "mental" && !x.autoOnly)!;
    await completeQuest(ctx(), q.id);
    await postWorkout(
      apiRequest("/api/body/workouts", {
        cookie,
        body: { requestId: rid(), title: "Push day", kind: "strength", durationMin: 45, sets: [{ exercise: "Bench press", weightKg: 60, reps: 8, sets: 3 }] },
      }),
    );
    await postJournal(apiRequest("/api/journal", { cookie, body: { kind: "learning", body: "How   attention\nworks" } }));

    const { body } = await story();
    expect(body.story.days).toHaveLength(1);
    const day = body.story.days[0];
    expect(day.date).toBe(localDate());
    expect(day.pillars).toContain("mental");
    expect(day.xp).toBeGreaterThan(0);
    const titles = day.items.map((i) => i.title);
    expect(titles).toContain(q.title);
    expect(titles).toContain("Push day");
    const workout = day.items.find((i) => i.kind === "workout")!;
    expect(workout.detail).toContain("Bench press 3×8 @ 60 kg");
    const note = day.items.find((i) => i.kind === "journal")!;
    expect(note).toMatchObject({ pillar: "mental", title: "Learning note", detail: "How attention works" });
  });

  it("pages back through older days and reaches the start of the record", async () => {
    const today = localDate();
    await base.sql`insert into journal_entries (player_id, local_date, kind, body) values (${base.playerId}, ${addDays(today, -20)}, 'gratitude', 'Old note')`;
    const first = (await story("?days=7")).body.story;
    expect(first.from).toBe(addDays(today, -6));
    expect(first.days).toEqual([]);
    expect(first.next).toBe(addDays(today, -7));
    const second = (await story(`?days=14&before=${first.next}`)).body.story;
    expect(second.days.map((d) => d.date)).toEqual([addDays(today, -20)]);
    expect(second.next).toBeNull();
  });

  it("never reads the future and rejects bad queries", async () => {
    const future = addDays(localDate(), 5);
    expect((await story(`?before=${future}`)).body.story.to).toBe(localDate());
    expect((await story("?days=500")).status).toBe(400);
    expect((await story("?before=2026-13-40")).status).toBe(400);
    expect((await getStoryRoute(apiRequest("/api/story"))).status).toBe(401);
  });

  it("is read-only and private to each player", async () => {
    await postJournal(apiRequest("/api/journal", { cookie, body: { kind: "gratitude", body: "My secret" } }));
    const before = await pillarXp(base.sql, base.playerId);
    await story();
    expect(await pillarXp(base.sql, base.playerId)).toEqual(before);

    const [other] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Mallory') returning id`;
    await base.sql.begin((tx) => seedPlayer(tx, other.id, localDate()));
    const theirs = await getStory({ sql: base.sql, playerId: other.id, now: new Date() });
    expect(theirs.days).toEqual([]);
    const otherCookie = await sessionCookie({ sql: base.sql, playerId: other.id });
    expect(JSON.stringify((await story("", otherCookie)).body)).not.toContain("My secret");
  });
});
