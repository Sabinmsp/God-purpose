import { describe, expect, it } from "vitest";
import { allTags, backlinks, cardsFromNote, choicesFor, linksIn, nextReview, quizSession, quizSummary, searchNotes, type CardView, type NoteView } from "@/lib/shared/notes";

const note = (id: string, title: string, body = "", tags: string[] = [], updatedAt = "2026-11-01T00:00:00Z"): NoteView => ({ id, title, body, tags, updatedAt });
const card = (id: string, back: string, dueOn: string, box = 0): CardView => ({ id, noteId: null, front: `q${id}`, back, box, dueOn, right: 0, wrong: 0 });

describe("notes", () => {
  it("finds [[links]] once each, ignoring case, and lists backlinks", () => {
    expect(linksIn("See [[Stoicism]] and [[stoicism]] then [[Habits]]. [[ ]] [[a\nb]]")).toEqual(["Stoicism", "Habits"]);
    const a = note("1", "Stoicism");
    const b = note("2", "Habits", "uses [[stoicism]]");
    const c = note("3", "Other", "nothing");
    expect(backlinks([a, b, c], a).map((n) => n.id)).toEqual(["2"]);
  });

  it("searches every word across title, body and tags, newest first, and filters by tag", () => {
    const notes = [
      note("1", "Sleep", "Aim for eight hours", ["health"], "2026-11-01T00:00:00Z"),
      note("2", "Focus", "Deep work blocks and sleep", ["work"], "2026-11-02T00:00:00Z"),
      note("3", "Money", "Index funds", ["finance"]),
    ];
    expect(searchNotes(notes, "SLEEP").map((n) => n.id)).toEqual(["2", "1"]);
    expect(searchNotes(notes, "sleep work").map((n) => n.id)).toEqual(["2"]);
    expect(searchNotes(notes, "", "Health").map((n) => n.id)).toEqual(["1"]);
    expect(allTags(notes)).toHaveLength(3);
  });

  it("turns 'term :: definition' and Q:/A: lines into cards", () => {
    const cards = cardsFromNote("Intro\nCompound interest :: Interest earned on interest\nQ: What is a Roth IRA?\nA: A tax-free retirement account\nQ: Orphan question");
    expect(cards).toEqual([
      { front: "Compound interest", back: "Interest earned on interest" },
      { front: "What is a Roth IRA?", back: "A tax-free retirement account" },
    ]);
  });
});

describe("quiz scheduling", () => {
  it("moves right answers up a box and wrong answers back to the start", () => {
    expect(nextReview(0, true, "2026-11-10")).toEqual({ box: 1, dueOn: "2026-11-12" });
    expect(nextReview(3, true, "2026-11-10")).toEqual({ box: 4, dueOn: "2026-11-26" });
    expect(nextReview(4, true, "2026-11-10").box).toBe(4);
    expect(nextReview(3, false, "2026-11-10")).toEqual({ box: 0, dueOn: "2026-11-11" });
  });

  it("builds a session from due cards only, most overdue first, capped", () => {
    const cards = [card("a", "A", "2026-11-12"), card("b", "B", "2026-11-08", 2), card("c", "C", "2026-11-08", 0), card("d", "D", "2026-11-10")];
    expect(quizSession(cards, "2026-11-10").map((c) => c.id)).toEqual(["c", "b", "d"]);
    expect(quizSession(cards, "2026-11-10", 2)).toHaveLength(2);
    expect(quizSummary(cards, "2026-11-10")).toEqual({ total: 4, due: 3, mastered: 0 });
  });

  it("offers the right answer among stable multiple-choice options", () => {
    const cards = ["A", "B", "C", "D", "E"].map((b, i) => card(String(i), b, "2026-11-10"));
    const options = choicesFor(cards[0], cards);
    expect(options).toHaveLength(4);
    expect(options).toContain("A");
    expect(choicesFor(cards[0], cards)).toEqual(options);
    expect(choicesFor(card("x", "Only", "2026-11-10"), [card("x", "Only", "2026-11-10")])).toEqual(["Only"]);
  });
});
