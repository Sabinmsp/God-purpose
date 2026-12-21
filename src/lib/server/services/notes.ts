import "server-only";
import { MAX_CARDS, MAX_NOTES, nextReview, type CardView, type NoteView } from "@/lib/shared/notes";
import { badRequest, notFound } from "../errors";
import type { Q } from "../db";
import { today, type Ctx } from "./progress";

interface NoteRow {
  id: string;
  title: string;
  body: string;
  tags: string[];
  updated_at: Date;
}
interface CardRow {
  id: string;
  note_id: string | null;
  front: string;
  back: string;
  box: number;
  due_on: string;
  times_right: number;
  times_wrong: number;
}

const noteView = (r: NoteRow): NoteView => ({ id: r.id, title: r.title, body: r.body, tags: r.tags, updatedAt: new Date(r.updated_at).toISOString() });
const cardView = (r: CardRow): CardView => ({
  id: r.id,
  noteId: r.note_id,
  front: r.front,
  back: r.back,
  box: r.box,
  dueOn: String(r.due_on).slice(0, 10),
  right: r.times_right,
  wrong: r.times_wrong,
});

/** Tags are stored lowercase and unique so filtering is predictable. */
const cleanTags = (tags: string[]) => [...new Set(tags.map((t) => t.toLowerCase().replace(/^#/, "")).filter(Boolean))];

export async function listNotes(q: Q, playerId: string): Promise<NoteView[]> {
  const rows = await q<NoteRow[]>`
    select id, title, body, tags, updated_at from notes where player_id = ${playerId} order by updated_at desc
  `;
  return rows.map(noteView);
}

export async function listCards(q: Q, playerId: string): Promise<CardView[]> {
  const rows = await q<CardRow[]>`
    select id, note_id, front, back, box, due_on::text as due_on, times_right, times_wrong
    from flashcards where player_id = ${playerId} order by due_on, created_at
  `;
  return rows.map(cardView);
}

export async function createNote(ctx: Ctx, input: { title: string; body: string; tags: string[] }) {
  const [{ n }] = await ctx.sql<{ n: number }[]>`select count(*)::int as n from notes where player_id = ${ctx.playerId}`;
  if (n >= MAX_NOTES) throw badRequest(`You can keep up to ${MAX_NOTES} notes. Delete one to add another.`, "LIMIT");
  await ctx.sql`
    insert into notes (player_id, title, body, tags, created_at, updated_at)
    values (${ctx.playerId}, ${input.title}, ${input.body}, ${cleanTags(input.tags)}, ${ctx.now}, ${ctx.now})
  `;
}

export async function updateNote(ctx: Ctx, id: string, input: { title: string; body: string; tags: string[] }) {
  const rows = await ctx.sql`
    update notes set title = ${input.title}, body = ${input.body}, tags = ${cleanTags(input.tags)}, updated_at = ${ctx.now}
    where id = ${id} and player_id = ${ctx.playerId} returning id
  `;
  if (!rows.length) throw notFound("Note not found");
}

/** Deleting a note keeps its flashcards (they just lose the link). */
export async function deleteNote(ctx: Ctx, id: string) {
  const rows = await ctx.sql`delete from notes where id = ${id} and player_id = ${ctx.playerId} returning id`;
  if (!rows.length) throw notFound("Note not found");
}

export async function createCards(ctx: Ctx, input: { noteId?: string | null; cards: { front: string; back: string }[] }) {
  const [{ n }] = await ctx.sql<{ n: number }[]>`select count(*)::int as n from flashcards where player_id = ${ctx.playerId}`;
  if (n + input.cards.length > MAX_CARDS) throw badRequest(`You can keep up to ${MAX_CARDS} flashcards.`, "LIMIT");
  let noteId: string | null = null;
  if (input.noteId) {
    const [own] = await ctx.sql`select id from notes where id = ${input.noteId} and player_id = ${ctx.playerId}`;
    if (!own) throw notFound("Note not found");
    noteId = input.noteId;
  }
  const date = today(ctx);
  await ctx.sql.begin(async (tx) => {
    // Re-adding cards from the same note never duplicates a card with the same front.
    for (const c of input.cards) {
      await tx`
        insert into flashcards (player_id, note_id, front, back, due_on, created_at)
        select ${ctx.playerId}, ${noteId}, ${c.front}, ${c.back}, ${date}, ${ctx.now}
        where not exists (select 1 from flashcards where player_id = ${ctx.playerId} and lower(front) = lower(${c.front}))
      `;
    }
  });
}

export async function deleteCard(ctx: Ctx, id: string) {
  const rows = await ctx.sql`delete from flashcards where id = ${id} and player_id = ${ctx.playerId} returning id`;
  if (!rows.length) throw notFound("Card not found");
}

/** Records one answer and schedules the next review. No XP: studying is its own reward. */
export async function answerCard(ctx: Ctx, id: string, correct: boolean) {
  const date = today(ctx);
  await ctx.sql.begin(async (tx) => {
    const [row] = await tx<{ box: number }[]>`select box from flashcards where id = ${id} and player_id = ${ctx.playerId} for update`;
    if (!row) throw notFound("Card not found");
    const next = nextReview(row.box, correct, date);
    await tx`
      update flashcards set box = ${next.box}, due_on = ${next.dueOn},
        times_right = times_right + ${correct ? 1 : 0}, times_wrong = times_wrong + ${correct ? 0 : 1}
      where id = ${id} and player_id = ${ctx.playerId}
    `;
  });
}
