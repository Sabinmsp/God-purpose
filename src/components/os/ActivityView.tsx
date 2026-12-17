"use client";

import { useCallback, useEffect, useState } from "react";
import { CATEGORIES, CATEGORY_LABELS, type ActivitySummary, type Category } from "@/lib/shared/lifeos/activity";
import { message, osRequest } from "./request";

interface Data {
  enabled: boolean;
  fresh: boolean;
  lastSyncAt: string | null;
  error: string | null;
  sources: { window?: boolean; afk?: boolean; web?: boolean };
  summary: ActivitySummary;
  timeline: { start: string; minutes: Record<string, number> }[];
  breaks: { start: string; end: string }[];
  rules: { id: string; matchType: "app" | "site"; value: string; category: Category }[];
}

const hour = (iso: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Australia/Darwin" });

export default function ActivityView() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      osRequest("/api/os/tick", { method: "POST", body: {} })
        .then(() => osRequest<Data>("/api/os/activity"))
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => setError(message(e))),
    [],
  );

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 60_000);
    return () => clearInterval(id);
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className="os-wrap">{error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Loading…</p>}</div>;
  const s = data.summary;
  const total = Math.max(1, s.trackedMinutes);

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Computer activity</h1>
        <span className="os-note">{data.lastSyncAt ? `Last read ${hour(data.lastSyncAt)}` : "Never read yet"}</span>
      </header>
      {error && <p className="os-alert" role="alert">{error}</p>}

      <section className="os-card" style={{ marginBottom: 14 }}>
        <h2>Tracking</h2>
        <p>
          Reads which app or website is in front, from <b>ActivityWatch</b> on this Mac, only when you allow it. Window titles and web addresses are
          used to sort the time into a category and are <b>not saved</b>. Only minutes per category and the app or website name are kept.
        </p>
        <div className="os-row" style={{ marginTop: 10 }}>
          <label className="os-row">
            <input
              type="checkbox"
              checked={data.enabled}
              disabled={busy}
              onChange={(e) => act(() => osRequest("/api/os/settings", { method: "PATCH", body: { trackingEnabled: e.target.checked } }))}
            />
            Allow reading ActivityWatch
          </label>
          <button className="os-btn" disabled={busy || !data.enabled} onClick={() => act(() => osRequest("/api/os/break", { body: { minutes: 10 } }))}>
            Start a 10 min planned break
          </button>
          <button className="os-btn" disabled={busy || !data.enabled} onClick={() => act(() => osRequest("/api/os/snooze", { body: { minutes: 60 } }))}>
            Snooze nudges for 1 hour
          </button>
        </div>
        {data.enabled && data.error && <p className="os-note" style={{ color: "var(--amber)", marginTop: 8 }}>{data.error}</p>}
        {data.enabled && !data.error && (
          <p className="os-note" style={{ marginTop: 8 }}>
            Sources: window {data.sources.window ? "✓" : "✗"} · away detection {data.sources.afk ? "✓" : "✗"} · browser sites {data.sources.web ? "✓" : "✗ (add the ActivityWatch browser extension to see websites)"}
          </p>
        )}
      </section>

      <div className={data.enabled ? "" : "os-off"}>
        <div className="os-cols" style={{ marginBottom: 14 }}>
          <section className="os-card">
            <h2>Today</h2>
            <p className="os-timer">{s.trackedMinutes}<span className="os-muted" style={{ fontSize: 16 }}> min at the computer</span></p>
            <ul className="os-list" style={{ marginTop: 8 }}>
              <li className="os-item">Productive and intentional: <b>{s.productiveMinutes} min</b></li>
              <li className="os-item">Unplanned distraction: <b style={{ color: s.distractionMinutes ? "var(--red)" : undefined }}>{s.distractionMinutes} min</b></li>
              <li className="os-item">Planned breaks: <b>{s.plannedBreakMinutes} min</b></li>
              <li className="os-item">Away from the computer: <b>{s.inactiveMinutes} min</b></li>
              <li className="os-item">App or site switches: <b>{s.switches}</b></li>
            </ul>
          </section>

          <section className="os-card">
            <h2>By category</h2>
            <div className="os-bar" role="img" aria-label="Minutes by category">
              {CATEGORIES.map((c) => (
                <span key={c} className={`os-cat-${c}`} style={{ width: `${((s.minutesByCategory[c] ?? 0) / total) * 100}%` }} title={CATEGORY_LABELS[c]} />
              ))}
            </div>
            <ul className="os-list" style={{ marginTop: 10 }}>
              {CATEGORIES.filter((c) => s.minutesByCategory[c]).map((c) => (
                <li key={c} className="os-item">
                  <span className={`os-dot os-cat-${c}`} />
                  <span className="grow">{CATEGORY_LABELS[c]}</span>
                  <b>{s.minutesByCategory[c]} min</b>
                </li>
              ))}
            </ul>
            <p className="os-note">Unknown time is never counted against you.</p>
          </section>
        </div>

        <section className="os-card" style={{ marginBottom: 14 }}>
          <h2>Where the time went</h2>
          {s.topLabels.length === 0 ? (
            <p className="os-muted">No activity recorded yet today.</p>
          ) : (
            <ul className="os-list">
              {s.topLabels.map((l) => (
                <li key={`${l.category}-${l.label}`} className="os-item">
                  <span className="grow">{l.label}</span>
                  <span className="os-muted">{l.minutes} min</span>
                  <select
                    value={l.category}
                    aria-label={`Category for ${l.label}`}
                    disabled={busy}
                    onChange={(e) =>
                      act(() =>
                        osRequest("/api/os/activity/rules", {
                          body: { matchType: l.label.includes(".") ? "site" : "app", value: l.label, category: e.target.value },
                        }),
                      )
                    }
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          )}
          <p className="os-note">Changing a category saves a rule that applies to all of today and future days.</p>
        </section>

        <section className="os-card" style={{ marginBottom: 14 }}>
          <h2>Timeline (Darwin time)</h2>
          {data.timeline.length === 0 ? (
            <p className="os-muted">Nothing yet.</p>
          ) : (
            <div style={{ display: "grid", gap: 6 }}>
              {data.timeline.map((h) => {
                const sum = Object.values(h.minutes).reduce((a, b) => a + b, 0);
                return (
                  <div key={h.start} className="os-hour">
                    <span>{hour(h.start)}</span>
                    <div className="os-bar">
                      {CATEGORIES.map((c) => (
                        <span key={c} className={`os-cat-${c}`} style={{ width: `${((h.minutes[c] ?? 0) / 60) * 100}%` }} title={`${CATEGORY_LABELS[c]} ${h.minutes[c] ?? 0} min`} />
                      ))}
                    </div>
                    <span>{sum}m</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <section className="os-card" style={{ marginBottom: 14 }}>
        <h2>Your corrections</h2>
        {data.rules.length === 0 ? (
          <p className="os-muted">None yet. They override the built-in rules.</p>
        ) : (
          <ul className="os-list">
            {data.rules.map((r) => (
              <li key={r.id} className="os-item">
                <span className="grow">{r.matchType === "site" ? "Website" : "App"} <b>{r.value}</b> → {CATEGORY_LABELS[r.category]}</span>
                <button className="os-btn danger" disabled={busy} onClick={() => act(() => osRequest(`/api/os/activity/rules/${r.id}`, { method: "DELETE" }))}>Remove</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="os-card">
        <h2>Your data</h2>
        <div className="os-row">
          <button className="os-btn danger" disabled={busy} onClick={() => window.confirm("Delete today's activity?") && act(() => osRequest("/api/os/activity/delete", { body: { scope: "today" } }))}>
            Delete today&apos;s activity
          </button>
          <button className="os-btn danger" disabled={busy} onClick={() => window.confirm("Delete ALL activity history, breaks and reminders?") && act(() => osRequest("/api/os/activity/delete", { body: { scope: "all" } }))}>
            Delete all activity
          </button>
        </div>
        <p className="os-note" style={{ marginTop: 8 }}>ActivityWatch keeps its own copy on this Mac; manage that in its own window.</p>
      </section>
    </div>
  );
}
