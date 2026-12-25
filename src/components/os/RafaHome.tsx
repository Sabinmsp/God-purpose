"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, ApiError } from "@/client/api";
import type { HomeView } from "@/lib/server/services/rafa";
import { POSTPONED } from "@/lib/shared/lifeos/next-step";
import { OBSTACLE_LABEL, timeWords, type StuckAdvice } from "@/lib/shared/lifeos/rafa";
import { OBSTACLES, type Obstacle } from "@/lib/shared/lifeos/schemas";
import { PILLARS, PILLAR_META } from "@/lib/shared/pillars";
import { addDays } from "@/lib/shared/time";
import RafaDog from "./RafaDog";
import { message, osRequest, SessionLocked } from "./request";

type Reply = { home: HomeView; advice?: StuckAdvice };
type Mode = "home" | "stuck" | "finish" | "step" | "time";

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const longDate = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", { ...opts, timeZone: "UTC" });

function whenText(w: NonNullable<NonNullable<HomeView["goal"]>["when"]>) {
  const what = w.kind === "review" ? "Review" : "Target";
  const left = w.days > 1 ? `${w.days} days left` : w.days === 1 ? "tomorrow" : w.days === 0 ? "today" : `${-w.days} ${w.days === -1 ? "day" : "days"} ago`;
  return `${what} ${longDate(w.date, { day: "numeric", month: "long" })} · ${left}`;
}

export default function RafaHome() {
  const [loaded, setLoaded] = useState<{ home: HomeView; at: number } | null>(null);
  const [now, setNow] = useState(0);
  const [mode, setMode] = useState<Mode>("home");
  const [target, setTarget] = useState<{ id: string; title: string; words: boolean } | null>(null);
  const [advice, setAdvice] = useState<StuckAdvice | null>(null);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);

  const receive = useCallback((home: HomeView) => {
    const at = Date.now();
    setLoaded({ home, at });
    setNow(at);
  }, []);
  const load = useCallback(() => osRequest<Reply>("/api/os/home").then((r) => (receive(r.home), setError(""), setLocked(false)), (e) => (setError(message(e)), setLocked(e instanceof SessionLocked))), [receive]);

  useEffect(() => {
    // Show the task first; let the agents and the activity check catch up behind it.
    const catchUp = () => osRequest("/api/os/tick", { method: "POST", body: {} }).then(load, load);
    void load().then(catchUp);
    const agents = setInterval(() => document.visibilityState === "visible" && void catchUp(), 60_000);
    // Changes made on the desk board or another device show up by themselves, as on the full day page.
    const visible = () => document.visibilityState === "visible" && void load();
    const refresh = setInterval(visible, 30_000);
    const shown = (e: PageTransitionEvent) => e.persisted && void load();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", shown);
    return () => {
      clearInterval(agents);
      clearInterval(refresh);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", shown);
    };
  }, [load]);

  const focus = loaded?.home.focus ?? null;
  const running = focus?.status === "running";
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(tick);
  }, [running]);
  const remaining = !focus ? 0 : running ? Math.max(0, focus.remainingSeconds - Math.floor((now - (loaded?.at ?? now)) / 1000)) : focus.remainingSeconds;
  const ranOut = running && remaining === 0;
  useEffect(() => {
    if (ranOut) void load();
  }, [ranOut, load]);

  if (locked) return <Unlock onDone={() => void load()} />;
  if (!loaded) {
    return <div className="rh">{error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Waking Rafa…</p>}</div>;
  }
  const h = loaded.home;

  /** Runs one thing, then shows the fresh screen. On an error the screen stays, with the reason. */
  const run = async (fn: () => Promise<void>, back = true) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      if (back) {
        setMode("home");
        setAdvice(null);
      }
    } catch (e) {
      setError(message(e));
      setLocked(e instanceof SessionLocked);
    } finally {
      setBusy(false);
    }
  };
  const tell = async (action: string, body: unknown) => {
    const r = await osRequest<Reply>(`/api/os/home/${action}`, { body });
    receive(r.home);
    return r;
  };
  const timer = async (action: string, body: unknown = {}) => {
    await osRequest(`/api/os/focus/${action}`, { body });
    await load();
  };
  const start = (id: string, minutes: number) => run(() => timer("start", { dailyQuestId: id, minutes }));
  const patchGoal = (id: string, patch: unknown) =>
    run(async () => {
      await osRequest(`/api/goals/${id}`, { method: "PATCH", body: patch });
      await load();
    });

  const task = h.focus?.dailyQuestId ? { id: h.focus.dailyQuestId, title: h.focus.title ?? "", words: h.focus.words } : h.step;
  const asked = h.question;
  const answering = asked ? { id: asked.taskId, title: asked.title, words: asked.words, sessionId: asked.sessionId } : target ? { ...target, sessionId: null } : null;
  const finish = (what: typeof target) => (setTarget(what), setMode("finish"));

  const follow = (a: StuckAdvice["action"]) => {
    if (a.kind === "start") {
      if (h.focus) return run(async () => void (h.focus?.status === "paused" && (await timer("resume"))));
      return h.step ? start(h.step.id, a.minutes) : run(async () => {});
    }
    return run(async () => {
      if (h.focus?.status === "running") await timer("pause");
      await tell(a.kind, a.kind === "break" ? { minutes: a.minutes } : { on: true });
    });
  };

  let body: ReactNode;
  if (mode === "stuck") {
    body = <Stuck advice={advice} active={Boolean(h.focus)} busy={busy} onPick={(obstacle, note) => run(async () => setAdvice((await tell("stuck", { obstacle, note, dailyQuestId: task?.id ?? null })).advice ?? null), false)} onFollow={follow} onBack={() => (setMode("home"), setAdvice(null))} />;
  } else if (answering && (asked || mode === "finish")) {
    body = (
      <Finish
        key={answering.id}
        title={answering.title}
        minutes={asked?.minutes ?? null}
        words={answering.words}
        busy={busy}
        onSave={(finished, note, link) => run(async () => void (await tell("outcome", { dailyQuestId: answering.id, sessionId: answering.sessionId, finished, note, link })))}
        onBack={asked ? null : () => setMode("home")}
      />
    );
  } else if (h.focus) {
    body = (
      <section className="rh-card rh-center" aria-label="Working">
        <p className="rh-task">{h.focus.title ?? "Focus"}</p>
        <p className="rh-timer" role="timer">{mmss(remaining)}</p>
        {h.drift && <button className="os-btn rh-start" disabled={busy} onClick={() => run(async () => { await osRequest(`/api/os/intervention/${h.drift}`, { body: { action: "resume" } }); await load(); })}>I&apos;m back</button>}
        <button className={`os-btn rh-start${h.drift ? "" : " primary"}`} disabled={busy} onClick={() => run(() => timer(running ? "pause" : "resume"))}>{running ? "Pause" : "Keep working"}</button>
        <div className="rh-two">
          <button className="os-btn" disabled={busy} onClick={() => setMode("stuck")}>I&apos;m stuck</button>
          {/* Stopping keeps the minutes; Rafa then asks what came of them. */}
          <button className="os-btn" disabled={busy} onClick={() => run(async () => { await timer("stop"); if (h.focus?.dailyQuestId) finish(task); }, false)}>I finished</button>
        </div>
      </section>
    );
  } else {
    const s = h.step;
    body = (
      <>
        <Goal home={h} busy={busy} onPatch={patchGoal} onVault={(vault) => run(async () => void (await tell("vault", { vault })))} />
        {mode === "time" ? (
          <section className="rh-card" aria-label="Time today">
            <h2>How long do you have today?</h2>
            <div className="rh-choices">
              {[...new Set([30, 60, 120, 180, h.usualMinutes ?? 60])].sort((a, b) => a - b).map((m) => (
                <button key={m} className="os-btn" disabled={busy} onClick={() => run(async () => void (await tell("time", { minutes: m })))}>{timeWords(m)}</button>
              ))}
              {h.time && <button className="os-btn" disabled={busy} onClick={() => run(async () => void (await tell("time", { minutes: null })))}>Not sure</button>}
            </div>
            <button className="rh-link" onClick={() => setMode("home")}>Back</button>
          </section>
        ) : !s || mode === "step" ? (
          <Step goal={h.goal?.title ?? null} busy={busy} onSave={(step) => run(async () => void (await tell("step", step)))} onBack={s ? () => setMode("home") : null} />
        ) : (
          <section className="rh-card" aria-label="Your one task">
            <h2>Your one task</h2>
            <p className="rh-task">{s.title}</p>
            {s.firstStep && <p>First: {s.firstStep}</p>}
            <p className="os-muted">
              {s.minutes > 0 ? `⏱ ${timeWords(s.minutes)}` : "No timer needed"}
              {" · "}
              <button className="rh-link inline" onClick={() => setMode("time")}>{h.time ? `${timeWords(h.time.left)} left today` : "How long do you have today?"}</button>
            </p>
            {s.minutes > 0 ? (
              <button className={`os-btn rh-start${h.rafa.rest ? "" : " primary"}`} disabled={busy} onClick={() => start(s.id, s.minutes)}>{h.rafa.rest ? "Start anyway" : "Start working"}</button>
            ) : (
              <button className="os-btn rh-start primary" disabled={busy} onClick={() => finish(s)}>I did it</button>
            )}
            <div className="rh-two">
              <button className="os-btn" disabled={busy} onClick={() => setMode("stuck")}>I&apos;m stuck</button>
              {s.minutes > 0 && <button className="os-btn" disabled={busy} onClick={() => finish(s)}>I finished</button>}
            </div>
            <p className="rh-more">
              <button className="rh-link" onClick={() => setMode("step")}>{h.goal && !s.goal ? "Write the next step for this goal" : "Choose a different task"}</button>
              {s.own && s.misses >= POSTPONED && <button className="rh-link" disabled={busy} onClick={() => run(async () => void (await tell("let_go", { dailyQuestId: s.id })))}>Let this one go</button>}
            </p>
          </section>
        )}
      </>
    );
  }

  return (
    <div className="rh">
      <header className="rh-head">
        <p className="os-muted">{longDate(h.date, { weekday: "long", day: "numeric", month: "long" })}</p>
        <RafaDog mood={mode === "stuck" ? "supportive" : h.rafa.mood} />
        <h1 aria-live="polite">{mode === "stuck" ? "That's okay. Let's make it easier." : h.rafa.line}</h1>
      </header>
      {error && <p className="os-alert" role="alert">{error}</p>}
      {body}
      <ul className="rh-pillars" aria-label="Your four pillars today">
        {PILLARS.map((p, i) => (
          <li key={p} className={h.wins[i] ? "won" : ""}>
            <span aria-hidden>{h.wins[i] ? "●" : "○"}</span> {PILLAR_META[p].name}
            <span className="rh-sr">{h.wins[i] ? " done" : " not yet"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Unlock({ onDone }: { onDone: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const submit = async () => {
    try {
      await api("/api/auth/unlock", { body: { pin } });
      onDone();
    } catch (e) {
      setPin("");
      setError(message(e));
      // Too many wrong PINs ends the session, so the password is needed again.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      if (e instanceof ApiError && e.code === "UNAUTHENTICATED") window.location.assign("/login");
    }
  };
  return (
    <div className="rh">
      <form className="rh-card rh-form" aria-label="Unlock" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <label htmlFor="rh-pin">Welcome back. Enter your PIN.</label>
        <input id="rh-pin" type="password" inputMode="numeric" autoComplete="off" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
        {error && <p className="os-alert" role="alert">{error}</p>}
        <button className="os-btn primary rh-start" disabled={!pin}>Unlock</button>
      </form>
    </div>
  );
}

/** The main goal: what, why and when. Asks for one missing piece at a time, right where it belongs. */
function Goal({ home, busy, onPatch, onVault }: { home: HomeView; busy: boolean; onPatch: (id: string, patch: unknown) => void; onVault: (key: string) => void }) {
  const [reason, setReason] = useState("");
  const g = home.goal;
  if (!g) {
    return (
      <section className="rh-card" aria-label="Your main goal">
        <h2>Which goal matters most right now?</h2>
        {home.choices.length ? (
          <div className="rh-choices">
            {home.choices.map((c) => <button key={c.goalId ?? c.vault} className="os-btn" disabled={busy} onClick={() => (c.goalId ? onPatch(c.goalId, { primary: true }) : onVault(c.vault!))}>{c.title}</button>)}
          </div>
        ) : (
          <p>You have no active goal yet. <Link href="/?game=1">Add one in the village</Link>.</p>
        )}
      </section>
    );
  }
  const due = g.when?.kind === "review" && g.when.days <= 0;
  return (
    <section className="rh-card" aria-label="Your main goal">
      <h2>Your main goal</h2>
      <p className="rh-goal">{g.title}</p>
      {g.reason ? (
        <p className="rh-reason">{g.reason}</p>
      ) : (
        <form className="rh-ask" onSubmit={(e) => (e.preventDefault(), onPatch(g.id, { reason }))}>
          <label htmlFor="rh-reason">Why does this matter to you?</label>
          <div className="rh-inline">
            <input id="rh-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="In your own words" />
            <button className="os-btn" disabled={busy || reason.trim().length < 2}>Save</button>
          </div>
        </form>
      )}
      {g.when ? (
        <p className="os-muted">
          {whenText(g.when)}
          {g.progressPct !== null && ` · ${g.progressPct}% so far`}
        </p>
      ) : (
        g.reason && (
          <div className="rh-ask">
            <span>When will you look at this again?</span>
            <div className="rh-inline">
              {[7, 14, 30].map((d) => <button key={d} className="os-btn" disabled={busy} onClick={() => onPatch(g.id, { reviewDate: addDays(home.date, d) })}>{d === 30 ? "In a month" : d === 14 ? "In two weeks" : "In a week"}</button>)}
            </div>
          </div>
        )
      )}
      {due && (
        <div className="rh-ask">
          <span>Is this goal still important to you?</span>
          <div className="rh-inline">
            <button className="os-btn" disabled={busy} onClick={() => onPatch(g.id, { reviewDate: addDays(home.date, 7) })}>Yes, look again in a week</button>
            <Link className="os-btn" href="/os/goals">Change it</Link>
          </div>
        </div>
      )}
    </section>
  );
}

function Step({ goal, busy, onSave, onBack }: { goal: string | null; busy: boolean; onSave: (s: { title: string; minutes: number; firstStep: string }) => void; onBack: (() => void) | null }) {
  const [title, setTitle] = useState("");
  const [firstStep, setFirst] = useState("");
  const [minutes, setMinutes] = useState(25);
  return (
    <form className="rh-card rh-form" aria-label="Next step" onSubmit={(e) => (e.preventDefault(), onSave({ title, minutes, firstStep }))}>
      <h2>{goal ? `Next step for: ${goal}` : "One thing for today"}</h2>
      <label htmlFor="rh-title">What will exist when you finish?</label>
      <input id="rh-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="One thing you can finish" />
      <label htmlFor="rh-first">First small step (optional)</label>
      <input id="rh-first" value={firstStep} maxLength={140} onChange={(e) => setFirst(e.target.value)} />
      <label htmlFor="rh-minutes">How long will it take?</label>
      <select id="rh-minutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
        {[10, 15, 25, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{timeWords(m)}</option>)}
      </select>
      <button className="os-btn primary rh-start" disabled={busy || title.trim().length < 2}>This is my task</button>
      {onBack && <button type="button" className="rh-link" onClick={onBack}>Back</button>}
    </form>
  );
}

function Finish({ title, minutes, words, busy, onSave, onBack }: { title: string; minutes: number | null; words: boolean; busy: boolean; onSave: (finished: boolean, note: string, link: string) => void; onBack: (() => void) | null }) {
  const [note, setNote] = useState("");
  const [link, setLink] = useState("");
  return (
    <form className="rh-card rh-form" aria-label="What did you finish" onSubmit={(e) => (e.preventDefault(), onSave(true, note, link.trim()))}>
      <h2>{minutes ? `${minutes} min on` : "About"}</h2>
      <p className="rh-task">{title}</p>
      {/* After a timer Rafa has just asked this out loud, so the label is only for screen readers. */}
      <label htmlFor="rh-note" className={minutes && words ? "rh-sr" : undefined}>{words ? "What did you actually finish?" : "Anything to note? (optional)"}</label>
      <textarea id="rh-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={words ? "What exists now that didn't before" : ""} />
      {words && (
        <>
          <label htmlFor="rh-url">Link to it (optional)</label>
          <input id="rh-url" type="url" value={link} maxLength={500} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
        </>
      )}
      <button className="os-btn primary rh-start" disabled={busy || (words && note.trim().length < 2)}>It&apos;s finished</button>
      <button type="button" className="os-btn rh-start" disabled={busy} onClick={() => onSave(false, note, "")}>Not finished yet</button>
      {onBack && <button type="button" className="rh-link" onClick={onBack}>Back</button>}
    </form>
  );
}

function Stuck({ advice, active, busy, onPick, onFollow, onBack }: { advice: StuckAdvice | null; active: boolean; busy: boolean; onPick: (o: Obstacle, note: string) => void; onFollow: (a: StuckAdvice["action"]) => void; onBack: () => void }) {
  const [other, setOther] = useState(false);
  const [note, setNote] = useState("");
  if (advice) {
    return (
      <section className="rh-card" aria-label="One change" role="status">
        <p className="rh-task">{advice.line}</p>
        <button className="os-btn primary rh-start" disabled={busy} onClick={() => onFollow(advice.action)}>{active && advice.action.kind === "start" ? "Back to it" : advice.action.label}</button>
        <button className="rh-link" onClick={onBack}>Not now</button>
      </section>
    );
  }
  return (
    <section className="rh-card" aria-label="I'm stuck">
      <h2>What&apos;s in the way?</h2>
      <div className="rh-choices">
        {OBSTACLES.map((o) => <button key={o} className="os-btn" disabled={busy} aria-expanded={o === "other" ? other : undefined} onClick={() => (o === "other" ? setOther(true) : onPick(o, ""))}>{OBSTACLE_LABEL[o]}</button>)}
      </div>
      {other && (
        <form className="rh-form" onSubmit={(e) => (e.preventDefault(), onPick("other", note))}>
          <label htmlFor="rh-other">What would make this easier to begin?</label>
          <input id="rh-other" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <button className="os-btn" disabled={busy}>Tell Rafa</button>
        </form>
      )}
      <button className="rh-link" onClick={onBack}>Back</button>
    </section>
  );
}
