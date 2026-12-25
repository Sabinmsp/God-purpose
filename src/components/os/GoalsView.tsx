"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PILLAR_META, type Pillar } from "@/lib/shared/pillars";
import type { GoalView } from "@/lib/shared/types";
import { message, osRequest } from "./request";

type Reply = { goals: GoalView[]; missions: { id: string; title: string; pillar: Pillar; goalId: string; onToday: boolean; doneToday: boolean }[] };

export default function GoalsView() {
  const [d, setD] = useState<Reply | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    osRequest<Reply>("/api/os/goals").then(setD, (e) => setError(message(e)));
  }, []);
  if (!d) return <div className="os-wrap">{error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Loading…</p>}</div>;
  const active = d.goals.filter((g) => g.status === "active");
  const done = d.goals.filter((g) => g.status === "completed");
  const unlinked = d.missions.filter((m) => !d.goals.some((g) => g.id === m.goalId));

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Goals and missions</h1>
        <Link className="os-btn" href="/?game=1">Edit goals in the game</Link>
      </header>
      <p className="os-note" style={{ marginBottom: 12 }}>
        These are your real goals. Progress is read from your records (savings, weight, workouts, completed days), never typed in by an agent. A mission is a daily task linked to a goal.
        Weekly and monthly objectives are not part of the data yet, so none are shown. The goal&apos;s target date and milestones are the long view.
      </p>
      {active.length === 0 && <section className="os-card"><p>No active goals yet. Create one in the game and it will appear here.</p></section>}
      <div className="os-cols">
        {active.map((g) => {
          const ms = d.missions.filter((m) => m.goalId === g.id);
          return (
            <section key={g.id} className="os-card" aria-label={g.title}>
              <h2><span className="os-dot" style={{ background: PILLAR_META[g.pillar].color, display: "inline-block", marginRight: 6 }} />{PILLAR_META[g.pillar].name}</h2>
              <p style={{ fontSize: 18, fontWeight: 800 }}>{g.title}</p>
              <div className="os-bar" style={{ margin: "8px 0" }} role="progressbar" aria-valuenow={Math.round(g.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${Math.round(g.progress * 100)}%`, background: "var(--mint)" }} />
              </div>
              <p>
                {Math.round(g.progress * 100)}%
                {g.currentValue !== null && g.targetValue !== null ? ` · ${g.currentValue}${g.unit ? ` ${g.unit}` : ""} of ${g.targetValue}${g.unit ? ` ${g.unit}` : ""}` : ""}
                {g.targetDate ? ` · target ${g.targetDate}` : " · no target date"}
              </p>
              {g.milestones.length > 0 && (
                <ul className="os-list" style={{ marginTop: 6 }}>
                  {g.milestones.map((m, i) => <li key={i} className="os-item">{(m as { label?: string; title?: string }).label ?? (m as { title?: string }).title ?? JSON.stringify(m)}</li>)}
                </ul>
              )}
              <h2 style={{ marginTop: 10 }}>Missions</h2>
              {ms.length ? (
                <ul className="os-list">{ms.map((m) => <li key={m.id} className="os-item">{m.doneToday ? "✓" : m.onToday ? "○" : "·"} {m.title}<span className="os-note"> {m.doneToday ? "done today" : m.onToday ? "on today's board" : "not on today's board"}</span></li>)}</ul>
              ) : (
                <p className="os-muted">No daily mission is linked to this goal.</p>
              )}
            </section>
          );
        })}
      </div>
      {done.length > 0 && <p className="os-note" style={{ marginTop: 12 }}>Completed: {done.map((g) => g.title).join(", ")}.</p>}
      {unlinked.length > 0 && <p className="os-note">{unlinked.length} mission(s) are linked to paused or archived goals.</p>}
    </div>
  );
}
