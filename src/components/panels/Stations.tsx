"use client";

import { useEffect, useState } from "react";
import { useGame, useGameState } from "@/client/store";
import { play } from "@/game/audio";
import { PILLAR_META, type Pillar } from "@/lib/shared/pillars";
import { Field, Section, Sheet, Tabs, useBusy } from "../ui";
import { GratitudeForm, JournalBox } from "./MindSpirit";
import { haptic, HAPTICS } from "@/client/haptics";

/**
 * Room stations: the objects in the rooms that do real work. A session timer
 * finishes with the player marking a real mission done; the altar's reading
 * and gratitude are saved as journal entries, which complete their missions.
 */

type Session = { pillar: Pillar; questId: string | null; minutes: number; endsAt: number };
const SESSION_KEY = "fw-station-session";

function loadSession(pillar: Pillar): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s && s.pillar === pillar ? s : null;
  } catch {
    return null;
  }
}
function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* the timer still works for this visit */
  }
}

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/** Pick a mission, pick a length, do the work, then mark the mission done. */
function SessionTimer({ pillar, lengths, verb }: { pillar: Pillar; lengths: number[]; verb: string }) {
  const s = useGameState();
  const { act } = useGame();
  const { busy, run } = useBusy();
  const color = PILLAR_META[pillar].color;
  const missions = s.today.quests.filter((q) => q.pillar === pillar && q.status === "open" && !q.autoOnly);
  const [questId, setQuestId] = useState<string | null>(missions[0]?.id ?? null);
  const [minutes, setMinutes] = useState(lengths[1] ?? lengths[0]);
  // Panels only open after a tap, so reading browser storage on first render is safe.
  const [session, setSession] = useState<Session | null>(() => loadSession(pillar));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!session) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [session]);

  const left = session ? Math.max(0, Math.ceil((session.endsAt - now) / 1000)) : null;
  const finished = left === 0;
  useEffect(() => {
    if (!finished) return;
    play("xp");
    haptic(HAPTICS.timer);
  }, [finished]);

  const start = () => {
    const next = { pillar, questId, minutes, endsAt: Date.now() + minutes * 60_000 };
    saveSession(next);
    setSession(next);
    setNow(Date.now());
    play("start");
  };
  const stop = () => {
    saveSession(null);
    setSession(null);
  };
  const target = s.today.quests.find((q) => q.id === session?.questId);
  const markDone = () =>
    run(async () => {
      if (target && target.status === "open") await act("/api/quests/complete", { dailyQuestId: target.id });
      stop();
    });

  if (session && left !== null) {
    return (
      <div className="px-card p-4 text-center" data-testid="station-timer">
        <p className="text-xs uppercase tracking-[0.18em] text-cream-faint">{finished ? "Session complete" : `${verb} · ${session.minutes} min`}</p>
        <p className="font-pixel my-2 text-5xl tabular-nums" style={{ color }} aria-live="polite">
          {clock(left)}
        </p>
        {target && <p className="text-sm text-cream-dim">{target.title}</p>}
        {finished ? (
          <div className="mt-3 space-y-2">
            {target && target.status === "open" ? (
              <button className="px-btn w-full" disabled={busy} onClick={markDone} data-testid="station-mark-done">
                ✓ Mark “{target.title}” done · +{target.xp} XP
              </button>
            ) : (
              <p className="text-sm text-cream-dim">{target ? "That mission is already done. Well done." : "Well done. Nothing to mark — this one was just for you."}</p>
            )}
            <button className="px-btn secondary w-full" onClick={stop}>
              Close timer
            </button>
          </div>
        ) : (
          <button className="px-btn secondary mt-3 w-full" onClick={stop} data-testid="station-stop">
            Stop
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="station-setup">
      <Field label="Mission">
        <select className="px-input" value={questId ?? ""} onChange={(e) => setQuestId(e.target.value || null)} aria-label="Mission for this session">
          {missions.map((q) => (
            <option key={q.id} value={q.id}>
              {q.title} (+{q.xp} XP)
            </option>
          ))}
          <option value="">No mission — just practise</option>
        </select>
      </Field>
      <div>
        <span className="px-label">Length</span>
        <div className="flex gap-2" role="radiogroup" aria-label="Session length">
          {lengths.map((m) => (
            <button key={m} role="radio" aria-checked={minutes === m} className={`px-btn small flex-1 ${minutes === m ? "" : "secondary"}`} onClick={() => setMinutes(m)}>
              {m} min
            </button>
          ))}
        </div>
      </div>
      <button className="px-btn w-full" onClick={start} data-testid="station-start">
        ▶ Start {verb.toLowerCase()}
      </button>
      <p className="text-xs text-cream-faint">When the timer ends you mark the mission done yourself. XP only comes from the mission.</p>
    </div>
  );
}

/** The research desk in the Mind Temple (and the desk at home). */
export function FocusPanel({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Research Desk" subtitle="Deep work · coding · study" icon="💻" accent={PILLAR_META.mental.color} onClose={onClose}>
      <Section title="Focus session">
        <SessionTimer pillar="mental" lengths={[25, 50, 60]} verb="Focus" />
      </Section>
      <Section title="What did you learn?">
        <JournalBox kind="learning" label="Learning note" placeholder="One thing that clicked today…" cta="Save learning note" />
      </Section>
    </Sheet>
  );
}

type ReadingSpot = { book: string; chapter: string; verse: string };
const READING_KEY = "fw-sacred-reading";

function SacredReading() {
  const { act } = useGame();
  const { busy, run } = useBusy();
  const [spot, setSpot] = useState<ReadingSpot>(() => {
    try {
      const saved = localStorage.getItem(READING_KEY);
      if (saved) return JSON.parse(saved) as ReadingSpot;
    } catch {
      /* start fresh */
    }
    return { book: "Bhagavad Gita", chapter: "", verse: "" };
  });
  const [note, setNote] = useState("");
  const ref = [spot.book.trim(), [spot.chapter, spot.verse].filter(Boolean).join(".")].filter(Boolean).join(" ");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          if (!(await act("/api/journal", { kind: "reflection", body: `${ref}: ${note.trim()}` }))) return;
          setNote("");
          // Next time, start at the following verse.
          const next = { ...spot, verse: spot.verse && /^\d+$/.test(spot.verse) ? String(Number(spot.verse) + 1) : spot.verse };
          setSpot(next);
          try {
            localStorage.setItem(READING_KEY, JSON.stringify(next));
          } catch {
            /* not remembered */
          }
        });
      }}
      data-testid="sacred-reading"
    >
      <div className="grid grid-cols-[1fr_4.5rem_4.5rem] gap-2">
        <Field label="Book">
          <input className="px-input" value={spot.book} maxLength={60} onChange={(e) => setSpot({ ...spot, book: e.target.value })} />
        </Field>
        <Field label="Chapter">
          <input className="px-input" inputMode="numeric" value={spot.chapter} maxLength={4} onChange={(e) => setSpot({ ...spot, chapter: e.target.value })} />
        </Field>
        <Field label="Verse">
          <input className="px-input" inputMode="numeric" value={spot.verse} maxLength={7} onChange={(e) => setSpot({ ...spot, verse: e.target.value })} />
        </Field>
      </div>
      <Field label="What does it say to me today?">
        <textarea className="px-input mt-1 min-h-24" value={note} maxLength={3800} onChange={(e) => setNote(e.target.value)} placeholder="The verse in my own words, and one way to live it today…" />
      </Field>
      <button className="px-btn mt-2 w-full" disabled={busy || !note.trim() || !spot.book.trim()}>
        Save reading & reflection
      </button>
      <p className="mt-2 text-xs text-cream-faint">Saved as today&apos;s reflection, so it completes “Evening reflection”.</p>
    </form>
  );
}

/** The shrine in the Spirit Sanctuary: prayer, sacred reading and gratitude. */
export function AltarPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<"prayer" | "reading" | "gratitude">("prayer");
  return (
    <Sheet title="Shrine" subtitle="Prayer · sacred reading · gratitude" icon="🪔" accent={PILLAR_META.spiritual.color} onClose={onClose}>
      <Tabs
        tabs={[
          { id: "prayer", label: "Prayer" },
          { id: "reading", label: "Reading" },
          { id: "gratitude", label: "Gratitude" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "prayer" && (
        <Section title="Quiet time with God">
          <SessionTimer pillar="spiritual" lengths={[5, 10, 15]} verb="Prayer" />
        </Section>
      )}
      {tab === "reading" && (
        <Section title="Sacred reading">
          <SacredReading />
        </Section>
      )}
      {tab === "gratitude" && (
        <Section title="Three good things">
          <GratitudeForm />
        </Section>
      )}
    </Sheet>
  );
}
