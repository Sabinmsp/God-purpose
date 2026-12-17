"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { drawPurposeScreen, screen, type PurposeScreen } from "./purposeScreen";
import { message, osRequest } from "./request";

interface FactorRow {
  id: string;
  label: string;
  remember: string;
  set: boolean;
  sources: number;
  daysLeft: number | null;
  progressPct: number | null;
  suggested: string;
}
interface Overview {
  name: string | null;
  factors: FactorRow[];
  rules: { trackingEnabled: boolean; thresholdMinutes: number; cooldownMinutes: number; snoozeUntil: string | null; snoozed: boolean };
}
interface Preview {
  configured: boolean;
  task: { title: string; minutes: number } | null;
  /** Today's real score, or null when it cannot be measured. */
  score: number | null;
  factor: { id: string; label: string; progressPct: number | null; daysLeft: number | null } | null;
  alignment: { alignment: string; reason: string; focus: string | null };
  reminder: { why: string; message: string; action: { title: string; minutes: number }; sayWhy: string; sayAction: string } | null;
  celebrations: Record<"on_track" | "returned" | "mission_complete", { message: string; say: string }>;
}

function Screen({ s, label }: { s: PurposeScreen; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(s);
  useEffect(() => {
    live.current = s;
  });
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    let frame = 0, last = 0;
    const loop = (t: number) => {
      frame = requestAnimationFrame(loop);
      if (t - last < 100) return;
      last = t;
      ctx.setTransform(1.5, 0, 0, 1.5, 0, 0);
      ctx.imageSmoothingEnabled = false;
      drawPurposeScreen(ctx, live.current, t);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} width={203} height={360} role="img" aria-label={label} style={{ background: "#000", borderRadius: 8, imageRendering: "pixelated", maxWidth: "100%" }} />;
}

export default function PurposeView() {
  const [data, setData] = useState<Overview | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [minutes, setMinutes] = useState(15);
  const [ordinal, setOrdinal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => osRequest<Overview & { ok: true }>("/api/os/purpose").then(setData, (e) => setError(message(e))), []);
  useEffect(() => {
    load();
  }, [load]);

  const run = (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    f().catch((e) => setError(message(e))).finally(() => setBusy(false));
  };
  const add = (id: string) => run(async () => { await osRequest("/api/os/purpose", { body: { add: id } }); await load(); });
  const simulate = () => run(async () => setPreview(await osRequest<Preview & { ok: true }>("/api/os/purpose", { body: { preview: { minutes, ordinal } } })));

  const set = data?.factors.filter((f) => f.set).length ?? 0;
  const pv = preview;
  const f = pv?.factor ?? null;
  const screens: { s: PurposeScreen; label: string }[] = pv
    ? [
        { s: screen("on_track", [pv.celebrations.on_track.say], pv.score), label: "On track" },
        { s: screen("distracted", pv.reminder ? [pv.reminder.sayWhy, pv.reminder.sayAction] : ["Back to your session"], pv.score), label: "Distracted" },
        {
          // A percentage or the purpose's name: never an amount of money.
          s: screen("purpose", [f ? `${f.label}${f.daysLeft !== null && f.daysLeft >= 0 ? `, ${f.daysLeft} days to go` : ""}` : "Your purpose", "Every action matters."], null, f?.progressPct != null ? `${f.progressPct}%` : (f?.label ?? "Purpose")),
          label: "Your purpose",
        },
        { s: screen("complete", [pv.celebrations.mission_complete.say], 100), label: "Mission complete" },
      ]
    : [];

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Remember your why</h1>
        <span className="os-note">{data ? `${set} of ${data.factors.length} purposes set` : "loading..."}</span>
      </header>
      {error && <p className="os-alert" role="alert">{error}</p>}
      <p className="os-note">
        When you drift away from a focus session you started, the companion tells you <b>why it matters and one next step</b>, using only goals and context you confirmed. It never shows money amounts, never blames, and never counts sleep, meals, exercise, relationships, planned breaks or time away as distraction.
      </p>

      <section className="os-card" aria-label="Your purposes">
        <h2>Your purposes</h2>
        <p className="os-note">A purpose is “set” when one of your confirmed goals or context items describes it. Nothing is invented: saving a suggestion adds a sentence to your Life context, which you can edit or delete there.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 12 }}>
          {data?.factors.map((f) => (
            <div key={f.id} className="os-card" style={{ margin: 0 }}>
              <h3 style={{ margin: 0 }}>{f.label}</h3>
              <p className="os-note" style={{ margin: "4px 0" }}>Remember {f.remember}.</p>
              {f.set ? (
                <p style={{ margin: 0 }}>
                  Set from {f.sources} item{f.sources === 1 ? "" : "s"}
                  {f.daysLeft !== null && f.daysLeft >= 0 ? ` · ${f.daysLeft} days to the target date` : ""}
                  {f.progressPct !== null ? ` · ${f.progressPct}% done` : ""}
                </p>
              ) : (
                <>
                  <p className="os-note" style={{ margin: "0 0 6px" }}>Not set yet. Suggested sentence: “{f.suggested}”</p>
                  <button type="button" className="os-btn" disabled={busy} onClick={() => add(f.id)}>Save to my Life context</button>
                </>
              )}
            </div>
          ))}
        </div>
        <p className="os-note">Add your own wording, a target date or progress in <Link href="/os/context">Life context</Link> and <Link href="/os/goals">Goals</Link>. Progress and days come from those records.</p>
      </section>

      <section className="os-card" aria-label="Rules">
        <h2>When a reminder can appear</h2>
        {data && (
          <ul>
            <li>Only while a focus session is <b>running</b> (paused, finished or planned-break time never counts).</li>
            <li>Tracking is {data.rules.trackingEnabled ? "on" : "OFF, so no reminders appear"}; distraction means entertainment or distraction minutes after <b>{data.rules.thresholdMinutes} minutes</b>, then at most one every <b>{data.rules.cooldownMinutes} minutes</b>.</li>
            <li>Snooze: {data.rules.snoozed && data.rules.snoozeUntil ? `until ${new Date(data.rules.snoozeUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "not active"}. Quiet hours and time away from the computer are respected.</li>
            <li>Near bedtime the next step is to rest, not to work more.</li>
          </ul>
        )}
        <p className="os-note">Change the thresholds in <Link href="/os/settings">Settings</Link>; start a planned break or snooze in <Link href="/os/activity">Activity</Link> or on the reminder itself.</p>
      </section>

      <section className="os-card" aria-label="Preview">
        <h2>Try it <span style={{ color: "#b3478f", fontSize: 13 }}>SIMULATED</span></h2>
        <p className="os-note">Uses your real purposes and your real task, but pretends you drifted. Nothing is stored and nothing is sent to the board.</p>
        <div className="os-row">
          <label>I drifted for <input type="number" min={1} max={120} value={minutes} onChange={(e) => setMinutes(Math.max(1, Math.min(120, Number(e.target.value) || 1)))} style={{ width: 60 }} /> minutes</label>
          <label>
            Reminder number today{" "}
            <select value={ordinal} onChange={(e) => setOrdinal(Number(e.target.value))}>
              {[0, 1, 2].map((n) => <option key={n} value={n}>#{n + 1}</option>)}
            </select>
          </label>
          <button type="button" className="os-btn primary" disabled={busy} onClick={simulate}>Preview the reminder</button>
        </div>
        {pv && (
          <>
            {!pv.configured && <p className="os-note">No purposes are set, so the reminder falls back to the plain nudge. Save a purpose above to try the real thing.</p>}
            <p style={{ fontSize: 18 }}>{pv.reminder ? pv.reminder.message : "You planned to focus on your task. Ready to come back?"}</p>
            {pv.reminder && <p className="os-note">Why: {pv.alignment.reason} · Next step: {pv.reminder.action.minutes ? `${pv.reminder.action.minutes} min on ${pv.reminder.action.title}` : "rest"}</p>}
            <p className="os-note">On return: {pv.celebrations.returned.message} · Day complete: {pv.celebrations.mission_complete.message}</p>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {screens.map((x) => (
                <figure key={x.label} style={{ margin: 0 }}>
                  <Screen s={x.s} label={`${x.label} screen preview`} />
                  <figcaption className="os-note">{x.label}</figcaption>
                </figure>
              ))}
            </div>
            <p className="os-note">These are the planned screens. The board you have today shows the same words as Iris’s line, with the poodle grumpy for 90 seconds, then encouraging, then happy when you return.</p>
          </>
        )}
      </section>
    </div>
  );
}
