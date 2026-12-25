"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { LogEntry } from "@/lib/server/services/rafa";
import { OBSTACLE_LABEL } from "@/lib/shared/lifeos/rafa";
import { PILLAR_META, type Pillar } from "@/lib/shared/pillars";
import type { GoalView } from "@/lib/shared/types";
import { message, osRequest } from "./request";

type Mission = { id: string; title: string; pillar: Pillar; goalId: string; onToday: boolean; doneToday: boolean };
type Reply = { goals: GoalView[]; missions: Mission[] };

export default function GoalsView() {
  const [d, setD] = useState<Reply | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const load = () => Promise.all([osRequest<Reply>("/api/os/goals").then(setD), osRequest<{ log: LogEntry[] }>("/api/os/log").then((r) => setLog(r.log))]).then(() => setError(""), (e) => setError(message(e)));
  useEffect(() => {
    void load();
  }, []);
  if (!d) return <div className="os-wrap">{error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Loading…</p>}</div>;

  const save = (id: string, patch: unknown) =>
    osRequest(`/api/goals/${id}`, { method: "PATCH", body: patch }).then(load, (e) => setError(message(e))).then(() => setEditing(null));
  const active = d.goals.filter((g) => g.status === "active").sort((a, b) => Number(b.primary) - Number(a.primary));
  const done = d.goals.filter((g) => g.status === "completed");

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Goals</h1>
        <Link className="os-btn" href="/?game=1">Add a goal in the village</Link>
      </header>
      {error && <p className="os-alert" role="alert">{error}</p>}
      <p className="os-note" style={{ marginBottom: 12 }}>
        One goal comes first; the others wait here. Progress is read from your records. Finishing a task never counts as money earned: savings change only when you record a deposit.
      </p>
      {active.length === 0 && <section className="os-card"><p>No active goals yet. Add one in the village and it will appear here.</p></section>}
      <div className="os-cols">
        {active.map((g) => {
          const missions = d.missions.filter((m) => m.goalId === g.id);
          const facts = [
            ["Why", g.reason],
            ["Done when", g.doneWhen],
            ["What I control, each week", g.weeklyCommitment],
            ["If I wait", g.delayCost],
          ].filter(([, v]) => v);
          return (
            <section key={g.id} className="os-card" aria-label={g.title}>
              <h2>{g.primary ? "★ Main goal · " : ""}{PILLAR_META[g.pillar].name}</h2>
              <p style={{ fontSize: 18, fontWeight: 800 }}>{g.title}</p>
              <p className="os-muted">
                {g.targetValue !== null && g.currentValue !== null ? `${Math.floor(g.progress * 100)}% recorded · ` : ""}
                {g.targetDate ?? g.vaultDate ? `target ${g.targetDate ?? g.vaultDate}` : "no target date"}
                {g.reviewDate ? ` · review ${g.reviewDate}` : ""}
              </p>
              {editing === g.id ? (
                <GoalForm goal={g} onSave={(patch) => save(g.id, patch)} onCancel={() => setEditing(null)} />
              ) : (
                <>
                  <dl className="os-facts">{facts.map(([k, v]) => <div key={k}><dt className="os-note">{k}</dt><dd>{v}</dd></div>)}</dl>
                  <div className="os-row" style={{ marginTop: 10 }}>
                    {!g.primary && <button className="os-btn primary" onClick={() => save(g.id, { primary: true })}>Make this my main goal</button>}
                    <button className="os-btn" onClick={() => setEditing(g.id)}>{facts.length ? "Edit" : "Add why and when"}</button>
                  </div>
                  {missions.length > 0 && (
                    <ul className="os-list" style={{ marginTop: 10 }}>
                      {missions.map((m) => <li key={m.id} className="os-item">{m.doneToday ? "✓" : "○"} {m.title}</li>)}
                    </ul>
                  )}
                </>
              )}
            </section>
          );
        })}
      </div>
      {done.length > 0 && <p className="os-note" style={{ marginTop: 12 }}>Completed: {done.map((g) => g.title).join(", ")}.</p>}

      <section className="os-card" aria-label="What actually happened" style={{ marginTop: 14 }}>
        <h2>What actually happened</h2>
        <p className="os-note">Your own words. Rafa uses these to notice patterns; correct or delete any of them.</p>
        {log.length === 0 ? <p className="os-muted">Nothing recorded yet.</p> : (
          <ul className="os-list">{log.map((e) => <LogRow key={`${e.id}${e.note}`} entry={e} onChange={setLog} onError={setError} />)}</ul>
        )}
      </section>
    </div>
  );
}

const KIND = { finished: "✓ Finished", unfinished: "○ Not finished yet", stuck: "Stuck" } as const;

function LogRow({ entry: e, onChange, onError }: { entry: LogEntry; onChange: (log: LogEntry[]) => void; onError: (m: string) => void }) {
  const [note, setNote] = useState<string | null>(null);
  const send = (method: "PATCH" | "DELETE", body?: unknown) =>
    osRequest<{ log: LogEntry[] }>(`/api/os/log/${e.id}`, { method, body }).then((r) => onChange(r.log), (err) => onError(message(err)));
  return (
    <li className="os-item">
      <span className="grow">
        <b>{KIND[e.kind]}</b>{e.title && `: ${e.title}`} <span className="os-note">{e.date}</span>
        {e.obstacle && <><br /><span className="os-note">{OBSTACLE_LABEL[e.obstacle]}</span></>}
        {note === null ? e.note && <><br />{e.note}</> : <input style={{ width: "100%", marginTop: 6 }} aria-label="Note" value={note} maxLength={500} onChange={(ev) => setNote(ev.target.value)} />}
        {e.link && <><br /><a href={e.link} target="_blank" rel="noopener noreferrer nofollow">{e.link}</a></>}
      </span>
      {note === null ? <button className="os-btn" onClick={() => setNote(e.note)}>Edit</button> : <button className="os-btn primary" onClick={() => send("PATCH", { note })}>Save</button>}
      <button className="os-btn danger" aria-label={`Delete record about ${e.title || "being stuck"}`} onClick={() => window.confirm("Delete this record?") && void send("DELETE")}>Delete</button>
    </li>
  );
}

function GoalForm({ goal: g, onSave, onCancel }: { goal: GoalView; onSave: (patch: unknown) => void; onCancel: () => void }) {
  const [v, setV] = useState({ reason: g.reason, doneWhen: g.doneWhen, weeklyCommitment: g.weeklyCommitment, delayCost: g.delayCost, reviewDate: g.reviewDate ?? "", targetDate: g.targetDate ?? "" });
  const field = (key: keyof typeof v, label: string, max: number) => (
    <label key={key}>{label}<textarea value={v[key]} maxLength={max} onChange={(e) => setV({ ...v, [key]: e.target.value })} /></label>
  );
  const date = (key: "reviewDate" | "targetDate", label: string) => <label>{label}<input type="date" value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} /></label>;
  return (
    <form className="os-form" onSubmit={(e) => (e.preventDefault(), onSave({ ...v, reviewDate: v.reviewDate || null, targetDate: v.targetDate || null }))}>
      {field("reason", "Why does this matter to you?", 300)}
      {field("doneWhen", "How will you know it is done?", 300)}
      {field("weeklyCommitment", "What will you do each week? (the part you control)", 200)}
      {field("delayCost", "What does waiting cost? (only if you know)", 300)}
      {date("reviewDate", "Look at it again on")}
      {date("targetDate", "Target date")}
      <div className="os-row">
        <button className="os-btn primary">Save</button>
        <button type="button" className="os-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
