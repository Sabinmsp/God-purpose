"use client";

import { useEffect, useState } from "react";
import { ASK_AFTER_DAYS, REASON_LABELS, REASONS, STAGE_LABELS, STAGES, type Stage } from "@/lib/shared/lifeos/follow";
import type { LifeToday } from "@/lib/shared/lifeos/types";
import { osRequest } from "./request";

type Opp = { id: string; title: string; stage: Stage; updatedAt: string };
type Reply = { today: LifeToday; items?: Opp[]; say?: string };

const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const LENGTHS = [15, 30, 45, 60, 90, 120, 180];

/**
 * Follow-through, kept small: today's one income action, your one promise, and "I'm stuck".
 * Client names live only on this card (fetched from /api/os/earn): the board and the agents never see them.
 */
export default function FollowCard({
  t,
  busy,
  run,
  receive,
  start,
}: {
  t: LifeToday;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  receive: (t: LifeToday) => void;
  start: (taskId: string) => void;
}) {
  const [opps, setOpps] = useState<Opp[]>([]);
  const [say, setSay] = useState("");
  const [draft, setDraft] = useState<{ title: string; when: "today" | "tomorrow"; minutes: number; atMinute: string; why: string; doneWhen: string } | null>(null);
  const [newOpp, setNewOpp] = useState<{ title: string; stage: Stage }>({ title: "", stage: "identified" });

  useEffect(() => {
    osRequest<Reply>("/api/os/earn").then(
      (r) => setOpps(r.items ?? []),
      () => setOpps([]),
    );
  }, []);

  const f = t.follow;
  const earn = t.earn;
  if (!f || !earn) return null;
  const p = f.promise;
  const opp = opps.find((o) => o.id === earn.opportunityId);
  const form = draft ?? { title: earn.action, when: "today" as const, minutes: earn.minutes, atMinute: "", why: "", doneWhen: "" };

  /** `ok` runs only when the request worked, so a form keeps what you typed if it did not. */
  const call = (path: string, body?: unknown, method?: string, ok?: () => void) =>
    run(async () => {
      const r = await osRequest<Reply>(path, { body, method });
      if (r.items) setOpps(r.items);
      setSay(r.say ?? "");
      receive(r.today);
      ok?.();
    });
  const promise = () => {
    const [h, m] = form.atMinute.split(":").map(Number);
    const atMinute = form.atMinute ? h * 60 + m : null;
    const body = { title: form.title, when: form.when, minutes: form.minutes, atMinute, why: form.why, doneWhen: form.doneWhen, opportunityId: form.title === earn.action ? earn.opportunityId : null };
    void call("/api/os/promise", body, undefined, () => setDraft(null));
  };
  const stuckOn = t.focus?.dailyQuestId ?? f.openStep?.taskId ?? p?.taskId ?? null;

  return (
    <section className="os-card" aria-label="Follow through">
      {p ? (
        <>
          <h2>Your promise</h2>
          <p style={{ fontSize: 18, fontWeight: 800 }}>
            {p.title}{" "}
            <span className="os-note" style={{ fontWeight: 400 }}>
              {hm(p.minutes)}
              {p.atMinute !== null ? ` · at ${hhmm(p.atMinute)}` : ""}
              {p.carried > 0 ? ` · carried ${p.carried} ${p.carried === 1 ? "day" : "days"}` : ""}
            </span>
          </p>
          {p.why && <p className="os-note">Why: {p.why}</p>}
          {p.doneWhen && <p className="os-note">Done when: {p.doneWhen}</p>}
          {!p.taskId && <p className="os-note">For {p.forDate}: it will be on the board that morning.</p>}
          {f.done.length > 0 && (
            <ul className="os-list" style={{ marginTop: 6 }} aria-label="Steps done">
              {f.done.map((d, i) => (
                <li key={`${d}-${i}`} className="os-item done">
                  <span className="grow">✓ {d}</span>
                </li>
              ))}
            </ul>
          )}
          {f.openStep ? (
            <p style={{ marginTop: 8 }}>
              Smaller step now: <b>{f.openStep.title}</b> (5 min)
            </p>
          ) : (
            f.next && <p className="os-note" style={{ marginTop: 8 }}>{f.done.length ? "Next" : "First"} step: {f.next}</p>
          )}
          <div className="os-row" style={{ marginTop: 10 }}>
            {p.taskId && !t.focus && (
              <button className="os-btn primary" disabled={busy} onClick={() => start(f.openStep?.taskId ?? p.taskId!)}>
                Start {f.openStep ? "the 5 minutes" : hm(p.minutes)}
              </button>
            )}
            {stuckOn && (
              <button className="os-btn" disabled={busy} onClick={() => call("/api/os/stuck", { taskId: stuckOn })}>
                I&apos;m stuck
              </button>
            )}
            <button className="os-btn" disabled={busy} onClick={() => call("/api/os/promise", { action: "drop" }, "PATCH")}>
              Let it go
            </button>
          </div>
          {p.carried >= ASK_AFTER_DAYS && !p.reason && (
            <div style={{ marginTop: 12 }}>
              <p>This has moved {p.carried} days. What&apos;s in the way?</p>
              <div className="os-row" style={{ marginTop: 6 }}>
                {REASONS.map((r) => (
                  <button key={r} className="os-btn" disabled={busy} onClick={() => call("/api/os/promise", { reason: r }, "PATCH")}>
                    {REASON_LABELS[r]}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="os-note" style={{ marginTop: 10 }}>
            Finishing a small step never finishes the promise. Tick the promise itself when it is really done.
          </p>
        </>
      ) : (
        <>
          <h2>Earn today</h2>
          <p style={{ fontSize: 18, fontWeight: 800 }}>
            {earn.action} <span className="os-note" style={{ fontWeight: 400 }}>about {hm(earn.minutes)}</span>
          </p>
          <p className="os-note">
            {opp ? `For ${opp.title} (${STAGE_LABELS[opp.stage]}). ` : earn.opportunityId ? "" : "Nobody on your list yet. "}First step: {earn.steps[0]}.
          </p>
          <form
            className="os-row"
            style={{ marginTop: 10 }}
            onSubmit={(e) => {
              e.preventDefault();
              promise();
            }}
          >
            <input aria-label="I promise to" value={form.title} maxLength={80} onChange={(e) => setDraft({ ...form, title: e.target.value })} />
            <select aria-label="When" value={form.when} onChange={(e) => setDraft({ ...form, when: e.target.value as "today" | "tomorrow" })}>
              <option value="today">Today</option>
              <option value="tomorrow">Tomorrow</option>
            </select>
            <select aria-label="How long" value={form.minutes} onChange={(e) => setDraft({ ...form, minutes: Number(e.target.value) })}>
              {[...new Set([...LENGTHS, form.minutes])].sort((a, b) => a - b).map((m) => (
                <option key={m} value={m}>{hm(m)}</option>
              ))}
            </select>
            <input aria-label="At (optional)" type="time" value={form.atMinute} onChange={(e) => setDraft({ ...form, atMinute: e.target.value })} />
            <input aria-label="Why it matters (optional)" placeholder="Why it matters" value={form.why} maxLength={200} onChange={(e) => setDraft({ ...form, why: e.target.value })} />
            <input aria-label="Done when (optional)" placeholder="Done when…" value={form.doneWhen} maxLength={200} onChange={(e) => setDraft({ ...form, doneWhen: e.target.value })} />
            <button className="os-btn primary" disabled={busy || form.title.trim().length < 2}>Promise it</button>
          </form>
        </>
      )}
      {say && (
        <p className="os-note" role="status" style={{ marginTop: 8 }}>
          {say}
        </p>
      )}
      <details style={{ marginTop: 12 }}>
        <summary className="os-note">People you could earn from ({opps.length})</summary>
        <ul className="os-list" style={{ marginTop: 6 }}>
          {opps.map((o) => (
            <li key={o.id} className="os-item">
              <span className="grow">{o.title}</span>
              <select aria-label={`Stage of ${o.title}`} value={o.stage} disabled={busy} onChange={(e) => call(`/api/os/earn/${o.id}`, { stage: e.target.value }, "PATCH")}>
                {STAGES.map((s) => (
                  <option key={s} value={s}>{STAGE_LABELS[s]}</option>
                ))}
              </select>
              <button className="os-btn" disabled={busy} onClick={() => call(`/api/os/earn/${o.id}`, undefined, "DELETE")}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form
          className="os-row"
          style={{ marginTop: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            void call("/api/os/earn", newOpp, undefined, () => setNewOpp({ title: "", stage: "identified" }));
          }}
        >
          <input aria-label="Who (a business or a person)" placeholder="Who could you help?" value={newOpp.title} maxLength={80} onChange={(e) => setNewOpp({ ...newOpp, title: e.target.value })} />
          <select aria-label="Stage" value={newOpp.stage} onChange={(e) => setNewOpp({ ...newOpp, stage: e.target.value as Stage })}>
            {STAGES.filter((s) => s !== "closed").map((s) => (
              <option key={s} value={s}>{STAGE_LABELS[s]}</option>
            ))}
          </select>
          <button className="os-btn" disabled={busy || !newOpp.title.trim()}>Add</button>
        </form>
        <p className="os-note" style={{ marginTop: 8 }}>
          Names stay on this page: the board and the agents only see the action. The app never contacts anyone, and no stage counts as money. Add a
          payment in Money yourself.
        </p>
      </details>
    </section>
  );
}
