import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as answer } from "@/app/api/cards/[id]/answer/route";
import { DELETE as delNote, PUT as putNote } from "@/app/api/notes/[id]/route";
import { GET as listAll, POST as postNote } from "@/app/api/notes/route";
import { POST as postCards } from "@/app/api/cards/route";
import { pillarXp } from "@/lib/server/services/progress";
import { addDays, localDate } from "@/lib/shared/time";
import { apiRequest, closeDb, params, resetDb, sessionCookie } from "../helpers/db";

let base: Awaited<ReturnType<typeof resetDb>>;
let cookie: string;

beforeEach(async () => {
  base = await resetDb();
  cookie = await sessionCookie(base);
});
afterAll(closeDb);

const get = async () => (await listAll(apiRequest("/api/notes", { cookie }))).json();
const addNote = (body: unknown, c = cookie) => postNote(apiRequest("/api/notes", { cookie: c, body }));
const addCards = (body: unknown) => postCards(apiRequest("/api/cards", { cookie, body }));

describe("notes and flashcards", () => {
  it("requires a session and a same-origin body", async () => {
    expect((await listAll(apiRequest("/api/notes"))).status).toBe(401);
    expect((await postNote(apiRequest("/api/notes", { cookie, body: { title: "x" }, origin: "https://evil.example" }))).status).toBe(403);
    expect((await addNote({ title: "", body: "" })).status).toBe(400);
    expect((await addNote({ title: "ok", tags: Array.from({ length: 9 }, (_, i) => `t${i}`) })).status).toBe(400);
  });

  it("creates, edits and deletes a note, cleaning up tags", async () => {
    const created = await (await addNote({ title: "Stoicism", body: "Focus on what you control", tags: ["#Philosophy", "philosophy", "Mind"] })).json();
    expect(created.notes).toHaveLength(1);
    expect(created.notes[0].tags).toEqual(["philosophy", "mind"]);
    const id = created.notes[0].id;
    const edited = await (await putNote(apiRequest(`/api/notes/${id}`, { cookie, method: "PUT", body: { title: "Stoicism", body: "Updated", tags: [] } }), params({ id }))).json();
    expect(edited.notes[0]).toMatchObject({ body: "Updated", tags: [] });
    const gone = await (await delNote(apiRequest(`/api/notes/${id}`, { cookie, method: "DELETE" }), params({ id }))).json();
    expect(gone.notes).toHaveLength(0);
  });

  it("keeps each player's notes private", async () => {
    const created = await (await addNote({ title: "Mine", body: "secret" })).json();
    const id = created.notes[0].id;
    const [other] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Other') returning id`;
    const otherCookie = await sessionCookie({ sql: base.sql, playerId: other.id });
    expect((await (await listAll(apiRequest("/api/notes", { cookie: otherCookie }))).json()).notes).toHaveLength(0);
    expect((await delNote(apiRequest(`/api/notes/${id}`, { cookie: otherCookie, method: "DELETE" }), params({ id }))).status).toBe(404);
    expect((await get()).notes).toHaveLength(1);
  });

  it("adds cards due today, skips duplicates, and keeps cards when their note is deleted", async () => {
    const note = (await (await addNote({ title: "Money", body: "x" })).json()).notes[0];
    const first = await (await addCards({ noteId: note.id, cards: [{ front: "APR", back: "Annual rate" }, { front: "ETF", back: "Fund" }] })).json();
    expect(first.cards).toHaveLength(2);
    expect(first.cards.every((c: { dueOn: string; box: number }) => c.dueOn === localDate() && c.box === 0)).toBe(true);
    expect((await (await addCards({ cards: [{ front: "apr", back: "again" }] })).json()).cards).toHaveLength(2);
    await delNote(apiRequest(`/api/notes/${note.id}`, { cookie, method: "DELETE" }), params({ id: note.id }));
    const after = await get();
    expect(after.cards).toHaveLength(2);
    expect(after.cards[0].noteId).toBeNull();
  });

  it("schedules reviews by Leitner box and never awards XP", async () => {
    const xpBefore = await pillarXp(base.sql, base.playerId);
    const card = (await (await addCards({ cards: [{ front: "Q", back: "A" }] })).json()).cards[0];
    const reply = (correct: boolean) => answer(apiRequest(`/api/cards/${card.id}/answer`, { cookie, body: { correct } }), params({ id: card.id }));
    let c = (await (await reply(true)).json()).cards[0];
    expect(c).toMatchObject({ box: 1, right: 1, wrong: 0, dueOn: addDays(localDate(), 2) });
    c = (await (await reply(true)).json()).cards[0];
    expect(c.box).toBe(2);
    c = (await (await reply(false)).json()).cards[0];
    expect(c).toMatchObject({ box: 0, right: 2, wrong: 1, dueOn: addDays(localDate(), 1) });
    expect(await pillarXp(base.sql, base.playerId)).toEqual(xpBefore);
    expect((await answer(apiRequest("/api/cards/not-a-uuid/answer", { cookie, body: { correct: true } }), params({ id: "not-a-uuid" }))).status).toBe(404);
  });
});
