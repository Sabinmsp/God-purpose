"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/client/api";
import { useGame, useGameState } from "@/client/store";
import {
  allTags,
  backlinks,
  cardsFromNote,
  choicesFor,
  findByTitle,
  linksIn,
  quizSession,
  quizSummary,
  searchNotes,
  type CardView,
  type NoteView,
} from "@/lib/shared/notes";
import { Bar, Empty, Field, Section, Sheet, Tabs, useBusy } from "../ui";

interface Data {
  notes: NoteView[];
  cards: CardView[];
}

/** Notes and flashcards live outside the main game state; they load when the panel opens. */
function useStudyData() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const call = useCallback(async (path: string, method?: string, body?: unknown) => {
    try {
      setData(await api<Data>(path, { method, body }));
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      return false;
    }
  }, []);
  useEffect(() => {
    let live = true;
    api<Data>("/api/notes")
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Something went wrong"));
    return () => {
      live = false;
    };
  }, []);
  return { data, error, call };
}

export function StudyPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<"notes" | "quiz">("notes");
  const { data, error, call } = useStudyData();
  return (
    <Sheet title="Study" subtitle="Your notes and quizzes. Nothing here awards XP on its own." icon="📚" onClose={onClose} wide>
      <Tabs
        tabs={[
          { id: "notes", label: "📝 Notes" },
          { id: "quiz", label: "🎓 Quiz" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {error && (
        <p role="alert" className="px-card mb-3 border-danger px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {!data ? (
        <Empty>{error ? "Couldn't load your notes." : "Loading…"}</Empty>
      ) : tab === "notes" ? (
        <NotesTab data={data} call={call} goQuiz={() => setTab("quiz")} />
      ) : (
        <QuizTab data={data} call={call} />
      )}
    </Sheet>
  );
}

type Call = (path: string, method?: string, body?: unknown) => Promise<boolean>;

/** A note's text with [[links]] turned into buttons that jump to that note. */
function NoteText({ body, notes, open }: { body: string; notes: NoteView[]; open: (n: NoteView) => void }) {
  const parts = body.split(/(\[\[[^\]\n]{1,80}\]\])/g);
  return (
    <p className="whitespace-pre-wrap break-words text-sm" data-testid="note-text">
      {parts.map((part, i) => {
        const m = part.match(/^\[\[([^\]\n]{1,80})\]\]$/);
        if (!m) return <Fragment key={i}>{part}</Fragment>;
        const target = findByTitle(notes, m[1]);
        return target ? (
          <button key={i} className="text-gold underline" onClick={() => open(target)}>
            {m[1]}
          </button>
        ) : (
          <span key={i} className="text-cream-faint" title="No note with this title yet">
            {m[1]}
          </span>
        );
      })}
    </p>
  );
}

function NotesTab({ data, call, goQuiz }: { data: Data; call: Call; goQuiz: () => void }) {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | "new" | null>(null);
  const open = data.notes.find((n) => n.id === openId) ?? null;
  const results = useMemo(() => searchNotes(data.notes, query, tag), [data.notes, query, tag]);
  const tags = useMemo(() => allTags(data.notes), [data.notes]);

  if (openId) {
    return <NoteDetail key={`${open?.id ?? "new"}:${open?.updatedAt ?? ""}`} note={open} notes={data.notes} cards={data.cards} call={call} back={() => setOpenId(null)} open={(n) => setOpenId(n.id)} goQuiz={goQuiz} onCreated={(id) => setOpenId(id)} />;
  }
  return (
    <>
      <div className="mb-3 flex gap-2">
        <input className="px-input flex-1" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your notes…" aria-label="Search notes" />
        <button className="px-btn" onClick={() => setOpenId("new")}>
          + New note
        </button>
      </div>
      {tags.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1" aria-label="Tags">
          {tags.map((t) => (
            <button key={t.tag} className={`px-ghost text-xs ${tag === t.tag ? "!text-gold" : ""}`} aria-pressed={tag === t.tag} onClick={() => setTag(tag === t.tag ? null : t.tag)}>
              #{t.tag} ({t.count})
            </button>
          ))}
        </div>
      )}
      {data.notes.length === 0 ? (
        <Empty>No notes yet. Write down something worth remembering. Link notes together with [[Note title]].</Empty>
      ) : results.length === 0 ? (
        <Empty>No notes match.</Empty>
      ) : (
        <ul className="space-y-2" data-testid="note-list">
          {results.map((n) => (
            <li key={n.id}>
              <button className="px-card w-full px-3 py-2 text-left" onClick={() => setOpenId(n.id)}>
                <div className="font-pixel text-sm text-gold">{n.title}</div>
                <div className="mt-0.5 line-clamp-2 text-xs text-cream-dim">{n.body || "(empty)"}</div>
                {n.tags.length > 0 && <div className="mt-1 text-[11px] text-cream-faint">{n.tags.map((t) => `#${t}`).join(" ")}</div>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function NoteDetail({
  note,
  notes,
  cards,
  call,
  back,
  open,
  goQuiz,
  onCreated,
}: {
  note: NoteView | null;
  notes: NoteView[];
  cards: CardView[];
  call: Call;
  back: () => void;
  open: (n: NoteView) => void;
  goQuiz: () => void;
  onCreated: (id: string) => void;
}) {
  const { busy, run } = useBusy();
  const [editing, setEditing] = useState(!note);
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");

  const payload = { title: title.trim(), body, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) };
  const made = note ? cardsFromNote(note.body) : [];
  const existing = new Set(cards.map((c) => c.front.toLowerCase()));
  const fresh = made.filter((c) => !existing.has(c.front.toLowerCase()));
  const linked = note ? backlinks(notes, note) : [];
  const dangling = note ? linksIn(note.body).filter((t) => !findByTitle(notes, t)) : [];

  const save = () =>
    run(async () => {
      if (note) {
        await call(`/api/notes/${note.id}`, "PUT", payload);
      } else if (await call("/api/notes", "POST", payload)) {
        // The newest note is first in the list.
        const latest = await api<Data>("/api/notes");
        const created = latest.notes.find((n) => n.title === payload.title);
        if (created) onCreated(created.id);
        else back();
      }
    });

  return (
    <div>
      <button className="px-ghost mb-3 text-xs" onClick={back}>
        ← All notes
      </button>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-3"
        >
          <Field label="Title">
            <input className="px-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Compound interest" />
          </Field>
          <Field label="Note" hint="Link notes with [[Note title]]. Add a flashcard with “term :: definition”, or a Q: line followed by an A: line.">
            <textarea className="px-input min-h-40" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} />
          </Field>
          <Field label="Tags (comma separated)">
            <input className="px-input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="finance, habits" />
          </Field>
          <div className="flex gap-2">
            <button className="px-btn" disabled={busy || !payload.title}>
              Save note
            </button>
            {note && (
              <button type="button" className="px-btn secondary" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : (
        note && (
          <>
            <h3 className="font-pixel text-xl text-gold" data-testid="note-title">
              {note.title}
            </h3>
            {note.tags.length > 0 && <div className="mb-2 text-xs text-cream-faint">{note.tags.map((t) => `#${t}`).join(" ")}</div>}
            <div className="px-card my-3 p-3">{note.body ? <NoteText body={note.body} notes={notes} open={open} /> : <span className="text-sm text-cream-faint">(empty)</span>}</div>
            {dangling.length > 0 && <p className="mb-2 text-xs text-cream-faint">No note yet for: {dangling.join(", ")}</p>}
            {linked.length > 0 && (
              <Section title="Linked from">
                <div className="flex flex-wrap gap-2">
                  {linked.map((n) => (
                    <button key={n.id} className="px-ghost text-sm" onClick={() => open(n)}>
                      {n.title}
                    </button>
                  ))}
                </div>
              </Section>
            )}
            {made.length > 0 && (
              <div className="px-card mb-3 p-3 text-sm" data-testid="note-cards">
                <p>
                  This note has {made.length} flashcard{made.length === 1 ? "" : "s"}
                  {fresh.length < made.length ? ` (${made.length - fresh.length} already added)` : ""}.
                </p>
                <div className="mt-2 flex gap-2">
                  <button className="px-btn" disabled={busy || fresh.length === 0} onClick={() => void run(async () => void (await call("/api/cards", "POST", { noteId: note.id, cards: fresh.slice(0, 30) })))}>
                    {fresh.length ? `Add ${fresh.length} to my quiz` : "All added"}
                  </button>
                  <button className="px-btn secondary" onClick={goQuiz}>
                    Go to quiz
                  </button>
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <button className="px-btn secondary" onClick={() => setEditing(true)}>
                Edit
              </button>
              <button className="px-ghost text-xs text-danger" onClick={() => confirm(`Delete “${note.title}”? Its flashcards are kept.`) && void call(`/api/notes/${note.id}`, "DELETE").then(back)}>
                Delete
              </button>
            </div>
          </>
        )
      )}
    </div>
  );
}

function QuizTab({ data, call }: { data: Data; call: Call }) {
  const s = useGameState();
  const { act } = useGame();
  const date = s.now.date;
  const summary = quizSummary(data.cards, date);
  const [session, setSession] = useState<CardView[] | null>(null);
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState({ right: 0, wrong: 0 });
  const [picked, setPicked] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [logged, setLogged] = useState(false);
  const { busy, run } = useBusy();

  const card = session?.[index] ?? null;
  const multiple = card ? new Set(data.cards.map((c) => c.back)).size >= 4 : false;
  const options = card && multiple ? choicesFor(card, data.cards) : [];
  const answered = multiple ? picked !== null : revealed;

  const start = () => {
    setSession(quizSession(data.cards, date));
    setIndex(0);
    setScore({ right: 0, wrong: 0 });
    setPicked(null);
    setRevealed(false);
    setLogged(false);
  };
  const record = (correct: boolean) =>
    run(async () => {
      if (!card) return;
      setScore((x) => ({ right: x.right + (correct ? 1 : 0), wrong: x.wrong + (correct ? 0 : 1) }));
      await call(`/api/cards/${card.id}/answer`, "POST", { correct });
      setIndex((i) => i + 1);
      setPicked(null);
      setRevealed(false);
    });

  if (session && card) {
    return (
      <div data-testid="quiz-run">
        <Bar value={index / session.length} className="mb-2" label="Quiz progress" />
        <p className="mb-2 text-xs text-cream-faint">
          Card {index + 1} of {session.length}
        </p>
        <div className="px-card p-4">
          <div className="font-pixel text-lg" data-testid="quiz-front">
            {card.front}
          </div>
          {multiple ? (
            <div className="mt-3 grid gap-2">
              {options.map((o) => (
                <button
                  key={o}
                  className={`px-btn secondary text-left ${picked !== null && o === card.back ? "!border-[#5fc4a4]" : ""} ${picked === o && o !== card.back ? "!border-danger" : ""}`}
                  disabled={picked !== null || busy}
                  onClick={() => setPicked(o)}
                >
                  {o}
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-3">
              {revealed ? (
                <p className="px-card px-3 py-2 text-sm" data-testid="quiz-back">
                  {card.back}
                </p>
              ) : (
                <button className="px-btn secondary" onClick={() => setRevealed(true)}>
                  Show answer
                </button>
              )}
            </div>
          )}
        </div>
        {answered && (
          <div className="mt-3" data-testid="quiz-feedback">
            {multiple ? (
              <>
                <p className="mb-2 text-sm">{picked === card.back ? "✅ Correct!" : `❌ The answer was: ${card.back}`}</p>
                <button className="px-btn" disabled={busy} onClick={() => void record(picked === card.back)}>
                  Next
                </button>
              </>
            ) : (
              <div className="flex gap-2">
                <button className="px-btn" disabled={busy} onClick={() => void record(true)}>
                  I knew it
                </button>
                <button className="px-btn secondary" disabled={busy} onClick={() => void record(false)}>
                  Not yet
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (session) {
    const total = score.right + score.wrong;
    return (
      <div className="px-card p-4" data-testid="quiz-done">
        <div className="font-pixel text-2xl text-gold">
          {score.right}/{total} correct
        </div>
        <p className="mt-1 text-sm text-cream-dim">Cards you missed come back tomorrow; the ones you knew come back later.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            className="px-btn"
            disabled={logged || busy || total === 0}
            onClick={() =>
              void run(async () => {
                if (await act("/api/journal", { kind: "learning", body: `Quiz: ${score.right} of ${total} correct (${total} flashcard${total === 1 ? "" : "s"} reviewed).` })) setLogged(true);
              })
            }
          >
            {logged ? "Logged as learning ✓" : "Log this as learning"}
          </button>
          <button className="px-btn secondary" onClick={() => setSession(null)}>
            Done
          </button>
        </div>
        <p className="mt-2 text-xs text-cream-faint">Logging is optional. It adds a learning journal entry, which counts toward your learning quest the usual way.</p>
      </div>
    );
  }

  return (
    <>
      <div className="px-card mb-4 p-3">
        <div className="grid grid-cols-3 gap-2 text-center">
          {(
            [
              ["Cards", summary.total],
              ["Due today", summary.due],
              ["Mastered", summary.mastered],
            ] as const
          ).map(([l, v]) => (
            <div key={l} className="px-card p-2">
              <div className="font-pixel text-lg" data-testid={`quiz-${l.toLowerCase().replace(" ", "-")}`}>
                {v}
              </div>
              <div className="text-xs text-cream-dim">{l}</div>
            </div>
          ))}
        </div>
        <button className="px-btn mt-3 w-full" disabled={summary.due === 0} onClick={start} data-testid="quiz-start">
          {summary.total === 0 ? "Add cards to start" : summary.due === 0 ? "Nothing due. Come back tomorrow" : `Start quiz (${Math.min(10, summary.due)} cards)`}
        </button>
      </div>
      <AddCard call={call} />
      <Section title={`All cards (${data.cards.length})`}>
        {data.cards.length === 0 ? (
          <Empty>No cards yet. Add one above, or write “term :: definition” lines in a note.</Empty>
        ) : (
          <ul className="space-y-1.5">
            {data.cards.map((c) => (
              <li key={c.id} className="px-card flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate">{c.front}</span>
                  <span className="block truncate text-xs text-cream-faint">
                    {c.back} · box {c.box + 1}/5 · due {c.dueOn <= date ? "now" : c.dueOn}
                  </span>
                </span>
                <button className="px-ghost text-xs text-danger" aria-label={`Delete card ${c.front}`} onClick={() => void call(`/api/cards/${c.id}`, "DELETE")}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

function AddCard({ call }: { call: Call }) {
  const { busy, run } = useBusy();
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  return (
    <form
      className="px-card mb-4 space-y-2 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          if (await call("/api/cards", "POST", { cards: [{ front: front.trim(), back: back.trim() }] })) {
            setFront("");
            setBack("");
          }
        });
      }}
    >
      <Field label="Question">
        <input className="px-input" value={front} onChange={(e) => setFront(e.target.value)} maxLength={300} />
      </Field>
      <Field label="Answer">
        <input className="px-input" value={back} onChange={(e) => setBack(e.target.value)} maxLength={600} />
      </Field>
      <button className="px-btn secondary" disabled={busy || !front.trim() || !back.trim()}>
        Add card
      </button>
    </form>
  );
}
