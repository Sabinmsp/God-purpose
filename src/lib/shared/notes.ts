import { addDays } from "./time";

export interface NoteView {
  id: string;
  title: string;
  body: string;
  tags: string[];
  updatedAt: string;
}

export interface CardView {
  id: string;
  noteId: string | null;
  front: string;
  back: string;
  box: number;
  dueOn: string;
  right: number;
  wrong: number;
}

export const MAX_NOTES = 500;
export const MAX_CARDS = 2000;

/** Days until a card is due again, by Leitner box. */
export const BOX_DAYS = [1, 2, 4, 8, 16] as const;

/** The new box and due date after an answer. A wrong answer always goes back to box 0. */
export function nextReview(box: number, correct: boolean, date: string): { box: number; dueOn: string } {
  const next = correct ? Math.min(BOX_DAYS.length - 1, box + 1) : 0;
  return { box: next, dueOn: addDays(date, BOX_DAYS[next]) };
}

const LINK = /\[\[([^\]\n]{1,80})\]\]/g;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Titles a note links to with [[Title]]. */
export function linksIn(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(LINK)) {
    const title = m[1].trim();
    if (title && !out.some((t) => same(t, title))) out.push(title);
  }
  return out;
}

/** Notes that mention this one with [[Title]]. */
export function backlinks(notes: NoteView[], note: NoteView): NoteView[] {
  return notes.filter((n) => n.id !== note.id && linksIn(n.body).some((t) => same(t, note.title)));
}

export function findByTitle(notes: NoteView[], title: string): NoteView | undefined {
  return notes.find((n) => same(n.title, title));
}

/** Case-insensitive match on title, body and tags; every word must appear. Newest first. */
export function searchNotes(notes: NoteView[], query: string, tag?: string | null): NoteView[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return notes
    .filter((n) => !tag || n.tags.some((t) => same(t, tag)))
    .filter((n) => {
      const hay = `${n.title}\n${n.body}\n${n.tags.join(" ")}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function allTags(notes: NoteView[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const n of notes) for (const t of n.tags) counts.set(t.toLowerCase(), (counts.get(t.toLowerCase()) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** "term :: definition" or "Q: question" / "A: answer" lines in a note become flashcards. */
export function cardsFromNote(body: string): { front: string; back: string }[] {
  const lines = body.split("\n").map((l) => l.trim());
  const out: { front: string; back: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const pair = lines[i].match(/^(.{1,300}?)\s*::\s*(.{1,600})$/);
    if (pair) {
      out.push({ front: pair[1], back: pair[2] });
      continue;
    }
    const q = lines[i].match(/^Q:\s*(.{1,300})$/i);
    const a = lines[i + 1]?.match(/^A:\s*(.{1,600})$/i);
    if (q && a) {
      out.push({ front: q[1], back: a[1] });
      i++;
    }
  }
  return out;
}

export const isDue = (c: CardView, date: string) => c.dueOn <= date;

/** Today's quiz: due cards, most overdue and lowest box first, capped at `limit`. */
export function quizSession(cards: CardView[], date: string, limit = 10): CardView[] {
  return cards
    .filter((c) => isDue(c, date))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.box - b.box || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/** Multiple-choice options: the right answer plus up to three other cards' answers, in a stable shuffled order. */
export function choicesFor(card: CardView, cards: CardView[]): string[] {
  const wrong = [...new Set(cards.filter((c) => c.id !== card.id && c.back !== card.back).map((c) => c.back))]
    .sort((a, b) => hash(card.id + a) - hash(card.id + b))
    .slice(0, 3);
  return [card.back, ...wrong].sort((a, b) => hash(card.id + a) - hash(card.id + b));
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function quizSummary(cards: CardView[], date: string) {
  const mastered = cards.filter((c) => c.box >= 4).length;
  return { total: cards.length, due: cards.filter((c) => isDue(c, date)).length, mastered };
}
