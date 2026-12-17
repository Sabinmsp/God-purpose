"use client";

import { useCallback, useEffect, useState } from "react";
import type { StoredReview } from "@/lib/server/services/reviews";
import { message, osRequest } from "./request";

type Reply = { review: StoredReview | null; dates: { date: string; score: number | null; provisional: boolean }[] };

export default function ReviewView() {
  const [r, setR] = useState<Reply | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [rated, setRated] = useState("");

  const load = useCallback(
    (d: string | null) => osRequest<Reply>(`/api/os/review${d ? `?date=${d}` : ""}`).then((x) => { setR(x); setError(""); }, (e) => setError(message(e))),
    [],
  );
  useEffect(() => {
    void load(date);
  }, [load, date]);

  if (!r) return <div className="os-wrap">{error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Loading…</p>}</div>;
  const v = r.review;
  const write = async (finalise: boolean) => {
    setBusy(true);
    try {
      const x = await osRequest<Reply>("/api/os/review", { body: { finalise } });
      setDate(null);
      setR(x);
      setError("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const rate = (rating: "helpful" | "not_helpful") =>
    v && osRequest("/api/os/feedback", { body: { targetType: "review", targetId: v.date, rating } }).then(() => setRated(rating), (e) => setError(message(e)));
  const tr = v?.timeAllocation.tracked;

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Daily review{v ? ` · ${v.date}` : ""}</h1>
        <span className="os-row">
          <button className="os-btn" disabled={busy} onClick={() => write(false)}>{busy ? "Writing…" : "Write today's review"}</button>
          <button className="os-btn primary" disabled={busy} onClick={() => write(true)}>Close the day</button>
        </span>
      </header>
      {error && <p className="os-alert" role="alert">{error}</p>}

      {!v ? (
        <section className="os-card">
          <p>No review for this day yet. Press “Write today&apos;s review”. It is also written automatically in the evening.</p>
        </section>
      ) : (
        <div className="os-grid">
          <div className="os-col">
            <section className="os-card os-hero">
              <div className="os-score">{v.score ?? "–"}<small>/100</small></div>
              <div>
                <p>{v.reflection}</p>
                <p className="os-note" style={{ marginTop: 6 }}>
                  Wording by {v.reflectionSource === "model" ? "a language model (numbers checked against your data)" : "plain rules"}.
                  {v.provisional ? " The score is provisional because part of the day could not be measured." : ""}
                  {v.finalised ? " Day closed." : ""}
                </p>
              </div>
            </section>

            <section className="os-card">
              <h2>How the score was made</h2>
              <ul className="os-list">
                {v.scoreParts.map((p) => (
                  <li key={p.label} className="os-item">
                    <span className="os-points">{p.earned === null ? "–" : Math.round(p.earned)}</span>
                    <span className="grow">{p.label} <span className="os-muted">of {p.weight}</span><br /><span className="os-note">{p.detail}</span></span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="os-card">
              <h2>Accomplished</h2>
              {v.accomplishments.length ? <ul className="os-list">{v.accomplishments.map((a) => <li key={a} className="os-item">✓ {a}</li>)}</ul> : <p className="os-muted">Nothing recorded as done.</p>}
              <h2 style={{ marginTop: 12 }}>Still open</h2>
              {v.remaining.length ? <ul className="os-list">{v.remaining.map((a) => <li key={a} className="os-item">{a}</li>)}</ul> : <p className="os-muted">Nothing left open.</p>}
            </section>

            <section className="os-card">
              <h2>Where the time went</h2>
              <p>Focus: {v.timeAllocation.focusMinutes} of {v.timeAllocation.focusTargetMinutes} min.</p>
              {tr ? (
                <>
                  <p>At the computer: {tr.trackedMinutes} min. Distraction {tr.distractionMinutes} of a {tr.budgetMinutes} min budget{tr.plannedBreakMinutes ? `; ${tr.plannedBreakMinutes} min of planned breaks not counted` : ""}.</p>
                  <ul className="os-list" style={{ marginTop: 6 }}>{tr.byCategory.map((c) => <li key={c.category} className="os-item"><span className="grow">{c.category}</span>{c.minutes} min</li>)}</ul>
                </>
              ) : (
                <p className="os-muted">Computer time was not measured today, so nothing is claimed about it.</p>
              )}
            </section>

            <section className="os-card">
              <h2>What I noticed</h2>
              <ul className="os-list">
                {v.observations.map((o, i) => (
                  <li key={i} className="os-item">
                    <span className={`os-chip${o.kind === "interpretation" ? " warn" : ""}`}>{o.kind === "fact" ? "Fact" : "Interpretation"}</span>
                    <span className="grow">{o.text}</span>
                  </li>
                ))}
              </ul>
              <p className="os-note" style={{ marginTop: 6 }}>Facts come straight from your records. An interpretation is a possibility, not a verdict.</p>
            </section>

            <section className="os-card">
              <h2>For tomorrow</h2>
              <ul className="os-list">{v.suggestions.map((s) => <li key={s} className="os-item">{s}</li>)}</ul>
              <div className="os-row" style={{ marginTop: 10 }}>
                <span className="os-note">Was this review useful?</span>
                <button className="os-btn" disabled={Boolean(rated)} onClick={() => rate("helpful")}>Yes</button>
                <button className="os-btn" disabled={Boolean(rated)} onClick={() => rate("not_helpful")}>Not really</button>
                {rated && <span className="os-note">Thanks, noted.</span>}
              </div>
            </section>
          </div>

          <aside className="os-col">
            <section className="os-card">
              <h2>Earlier days</h2>
              <ul className="os-list">
                {r.dates.map((d) => (
                  <li key={d.date} className="os-item">
                    <button className="os-btn" onClick={() => setDate(d.date)} aria-current={d.date === v.date}>{d.date}</button>
                    <span className="grow os-note">{d.score ?? "–"}/100{d.provisional ? " (provisional)" : ""}</span>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
