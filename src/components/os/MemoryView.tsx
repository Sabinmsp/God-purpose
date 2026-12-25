"use client";

import { useEffect, useState } from "react";
import type { Memory } from "@/lib/server/services/memory";
import { message, osRequest } from "./request";

type Reply = { memories: Memory[]; profile: { id: string; kind: string; body: string }[] };
const LAYERS = [
  { id: "episodic", name: "Episodic", help: "What happened. One factual line per closed day." },
  { id: "semantic", name: "Semantic", help: "What is generally true about you, such as “I focus best in the morning”." },
  { id: "procedural", name: "Procedural", help: "How you like to be helped, such as “short sessions work better for me”." },
] as const;

export default function MemoryView() {
  const [d, setD] = useState<Reply | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<{ layer: Memory["layer"]; body: string }>({ layer: "semantic", body: "" });
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);

  useEffect(() => {
    osRequest<Reply>("/api/os/memory").then(setD, (e) => setError(message(e)));
  }, []);
  if (!d) return <div className="os-wrap">{error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Loading…</p>}</div>;

  const run = async (fn: () => Promise<Partial<Reply> & { added?: number; headline?: string }>) => {
    try {
      const r = await fn();
      setD((cur) => ({ ...cur!, ...(r.memories ? { memories: r.memories } : {}), ...(r.profile ? { profile: r.profile } : {}) }));
      if (r.headline) setNote(r.added ? `${r.added} new pattern${r.added === 1 ? "" : "s"} suggested. Approve the ones that are true.` : `${r.headline} No new patterns to suggest.`);
      setError("");
    } catch (e) {
      setError(message(e));
    }
  };
  const candidates = d.memories.filter((m) => m.status === "candidate");

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Memory</h1>
        <span className="os-row">
          <button className="os-btn" onClick={() => run(() => osRequest("/api/os/memory/propose", { body: {} }))}>Look for patterns</button>
          <a className="os-btn" href="/api/os/memory/export" download>Export everything</a>
        </span>
      </header>
      {error && <p className="os-alert" role="alert">{error}</p>}
      {note && <p className="os-note" style={{ marginBottom: 10 }}>{note}</p>}
      <p className="os-note" style={{ marginBottom: 12 }}>
        This is everything the helpers are allowed to remember. You can edit or delete any of it. Only approved memories are ever shown to an agent, and never anything that looks like a password or card number.
      </p>

      {candidates.length > 0 && (
        <section className="os-card os-nudge" style={{ marginBottom: 14 }}>
          <h2>Waiting for your approval</h2>
          <ul className="os-list">
            {candidates.map((m) => (
              <li key={m.id} className="os-item">
                <span className="grow">{m.body}<br /><span className="os-note">Found in your days: {m.evidence.join(", ") || "n/a"}</span></span>
                <button className="os-btn primary" onClick={() => run(() => osRequest(`/api/os/memory/${m.id}`, { method: "PATCH", body: { status: "active" } }))}>That is true</button>
                <button className="os-btn" onClick={() => run(() => osRequest(`/api/os/memory/${m.id}`, { method: "PATCH", body: { status: "rejected" } }))}>Not true</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="os-cols">
        <section className="os-card">
          <h2>Profile</h2>
          <p className="os-note">Your confirmed context. Edit it on the Life context page.</p>
          <ul className="os-list">{d.profile.map((p) => <li key={p.id} className="os-item"><span className="os-chip">{p.kind}</span><span className="grow">{p.body}</span></li>)}</ul>
          {d.profile.length === 0 && <p className="os-muted">Nothing confirmed yet.</p>}
        </section>
        <section className="os-card">
          <h2>Working</h2>
          <p className="os-note">Today&apos;s plan, timer and score. It is read live and never stored, so there is nothing to delete.</p>
        </section>
        {LAYERS.map((layer) => {
          const items = d.memories.filter((m) => m.layer === layer.id && m.status === "active");
          return (
            <section key={layer.id} className="os-card">
              <h2>{layer.name}</h2>
              <p className="os-note">{layer.help}</p>
              <ul className="os-list">
                {items.map((m) => (
                  <li key={m.id} className="os-item">
                    {editing?.id === m.id ? (
                      <>
                        <input className="grow" value={editing.body} maxLength={600} onChange={(e) => setEditing({ id: m.id, body: e.target.value })} aria-label="Edit memory" />
                        <button className="os-btn primary" onClick={() => run(() => osRequest(`/api/os/memory/${m.id}`, { method: "PATCH", body: { body: editing.body } })).then(() => setEditing(null))}>Save</button>
                        <button className="os-btn" onClick={() => setEditing(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <span className="grow">{m.body}<br /><span className="os-note">{m.source === "user" ? "written or corrected by you" : m.source === "review" ? "from a daily review" : "a pattern you approved"}</span></span>
                        <button className="os-btn" onClick={() => setEditing({ id: m.id, body: m.body })}>Edit</button>
                        <button className="os-btn danger" onClick={() => run(() => osRequest(`/api/os/memory/${m.id}`, { method: "DELETE" }))}>Delete</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {items.length === 0 && <p className="os-muted">Empty.</p>}
            </section>
          );
        })}
      </div>

      <section className="os-card" style={{ marginTop: 14 }}>
        <h2>Add a memory</h2>
        <form
          className="os-row"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => osRequest<Reply>("/api/os/memory", { body: draft })).then(() => setDraft({ ...draft, body: "" }));
          }}
        >
          <select value={draft.layer} aria-label="Memory layer" onChange={(e) => setDraft({ ...draft, layer: e.target.value as Memory["layer"] })}>
            {LAYERS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <input className="grow" style={{ flex: 1, minWidth: 220 }} value={draft.body} maxLength={600} placeholder="Something true about you" aria-label="New memory" onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          <button className="os-btn primary" disabled={draft.body.trim().length < 3}>Add</button>
        </form>
      </section>
    </div>
  );
}
