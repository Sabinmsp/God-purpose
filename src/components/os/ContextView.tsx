"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CONTEXT_KINDS, CONTEXT_LABELS, type ContextKind } from "@/lib/shared/lifeos/schemas";
import { message, osRequest } from "./request";

interface Item {
  id: string;
  kind: ContextKind;
  body: string;
  source: "user" | "import";
  verified: boolean;
  updatedAt: string;
}
type Reply = { items: Item[] };

export default function ContextView() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<ContextKind>("long_term_goal");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (path: string, opts?: { method?: string; body?: unknown }) => {
    setBusy(true);
    try {
      setItems((await osRequest<Reply>(path, opts)).items);
      setError("");
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    osRequest<Reply>("/api/os/context").then(
      (r) => setItems(r.items),
      (e) => setError(message(e)),
    );
  }, []);

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Life context</h1>
        <nav className="os-row">
          <Link href="/os">Today</Link>
          <a href="/api/export" download>Export all my data</a>
        </nav>
      </header>
      <p className="os-muted" style={{ marginBottom: 14 }}>
        What this system is allowed to know about you. It stays in your own database. Do not put passwords, account numbers or keys here.
      </p>
      {error && <p className="os-alert" role="alert">{error}</p>}

      <section className="os-card" style={{ marginBottom: 14 }}>
        <h2>Add</h2>
        <form
          className="os-col"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await call("/api/os/context", { body: { kind, body } })) setBody("");
          }}
        >
          <select value={kind} aria-label="Category" onChange={(e) => setKind(e.target.value as ContextKind)} style={{ justifySelf: "start" }}>
            {CONTEXT_KINDS.map((k) => (
              <option key={k} value={k}>{CONTEXT_LABELS[k]}</option>
            ))}
          </select>
          <textarea value={body} maxLength={1000} aria-label="Text" onChange={(e) => setBody(e.target.value)} />
          <button className="os-btn primary" style={{ justifySelf: "start" }} disabled={busy || !body.trim()}>Add</button>
        </form>
      </section>

      {items?.length === 0 && <p className="os-muted">Nothing stored yet.</p>}
      {CONTEXT_KINDS.filter((k) => items?.some((i) => i.kind === k)).map((k) => (
        <section key={k} className="os-card" style={{ marginBottom: 14 }}>
          <h2>{CONTEXT_LABELS[k]}</h2>
          <ul className="os-list">
            {items!.filter((i) => i.kind === k).map((i) => (
              <li key={i.id} className="os-item">
                {editing?.id === i.id ? (
                  <>
                    <textarea value={editing.body} maxLength={1000} aria-label="Edit text" onChange={(e) => setEditing({ id: i.id, body: e.target.value })} />
                    <button
                      className="os-btn primary"
                      disabled={busy || !editing.body.trim()}
                      onClick={async () => {
                        if (await call(`/api/os/context/${i.id}`, { method: "PATCH", body: { body: editing.body } })) setEditing(null);
                      }}
                    >
                      Save
                    </button>
                    <button className="os-btn" onClick={() => setEditing(null)}>Cancel</button>
                  </>
                ) : (
                  <>
                    <span className="grow">
                      {i.body}
                      <br />
                      <span className="os-note">
                        {i.source === "user" ? "Written by you" : "Imported"} · {new Date(i.updatedAt).toLocaleDateString("en-AU")} ·{" "}
                        <span style={{ color: i.verified ? "var(--mint)" : "var(--amber)" }}>{i.verified ? "confirmed" : "not confirmed"}</span>
                      </span>
                    </span>
                    {!i.verified && (
                      <button className="os-btn" disabled={busy} onClick={() => call(`/api/os/context/${i.id}`, { method: "PATCH", body: { verified: true } })}>
                        Confirm
                      </button>
                    )}
                    <button className="os-btn" onClick={() => setEditing({ id: i.id, body: i.body })}>Edit</button>
                    <button
                      className="os-btn danger"
                      disabled={busy}
                      onClick={() => window.confirm("Delete this for good?") && call(`/api/os/context/${i.id}`, { method: "DELETE" })}
                    >
                      Delete
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
