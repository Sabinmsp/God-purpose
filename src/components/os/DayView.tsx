"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LifeToday } from "@/lib/shared/lifeos/types";
import { PILLARS, PILLAR_META, type Pillar } from "@/lib/shared/pillars";
import { timerMinutes } from "@/lib/shared/lifeos/score";
import { formatAud } from "@/lib/shared/money";
import type { SuggestionView } from "@/lib/server/services/harness";
import Suggestions from "./Suggestions";
import { message, osRequest } from "./request";
import VirtualDevice from "./VirtualDevice";
import YesterdayCard from "./YesterdayCard";
import FollowCard from "./FollowCard";
import type { YesterdayOut } from "@/lib/shared/lifeos/yesterday";

type Reply = { today: LifeToday; suggestions?: SuggestionView[]; briefings?: SuggestionView[] };
type PlanDraft = { focusTargetMinutes: number; bedtimeMinute: number; items: Record<string, { on: boolean; importance: number; minutes: number }> };

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const POSE = {
  idle: "waiting for you",
  focused: "focusing with you",
  happy: "happy",
  celebrating: "celebrating",
  grumpy: "playfully grumpy",
  resting: "resting",
  sleeping: "asleep",
};

function draftFrom(t: LifeToday): PlanDraft {
  return {
    focusTargetMinutes: t.plan.focusTargetMinutes,
    bedtimeMinute: t.plan.bedtimeMinute,
    items: Object.fromEntries(t.tasks.map((x) => [x.id, { on: x.planned, importance: x.importance, minutes: x.minutes }])),
  };
}

export default function DayView() {
  const [loaded, setLoaded] = useState<{ today: LifeToday; at: number } | null>(null);
  const [now, setNow] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(0);
  const [task, setTask] = useState<{ title: string; pillar: Pillar; everyDay: boolean }>({ title: "", pillar: "mental", everyDay: false });
  const [celebrateUntil, setCelebrateUntil] = useState(0);
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionView[]>([]);
  const [briefings, setBriefings] = useState<SuggestionView[]>([]);
  const seen = useRef<{ date: string; wins: number } | null>(null);

  const receive = useCallback((today: LifeToday) => {
    const at = Date.now();
    const wins = today.tasks.filter((t) => t.done).length + today.focusSessions;
    if (seen.current?.date === today.date && wins > seen.current.wins) setCelebrateUntil(at + 3000);
    seen.current = { date: today.date, wins };
    setLoaded({ today, at });
    setNow(at);
    setError("");
  }, []);

  const load = useCallback(
    // The tick reads new computer activity (if you allowed it), decides on a nudge, then returns today.
    () => osRequest<Reply>("/api/os/tick", { method: "POST", body: {} }).then(
        (r) => {
          receive(r.today);
          setSuggestions(r.suggestions ?? []);
          setBriefings(r.briefings ?? []);
        },
        (e) => setError(message(e)),
      ),
    [receive],
  );

  useEffect(() => {
    void load();
    const tick = setInterval(() => setNow(Date.now()), 250);
    // Changes made on the desk board or another device show up by themselves: every 30 s while the page is on
    // screen, when the tab comes back, and when the phone restores a page it kept in memory.
    const refresh = setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    const visible = () => document.visibilityState === "visible" && void load();
    const shown = (e: PageTransitionEvent) => e.persisted && void load();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", shown);
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", shown);
    };
  }, [load]);

  const focus = loaded?.today.focus ?? null;
  const remaining = !focus
    ? 0
    : focus.status === "paused"
      ? focus.remainingSeconds
      : Math.max(0, focus.remainingSeconds - Math.floor((now - (loaded?.at ?? now)) / 1000));
  const ranOut = focus?.status === "running" && remaining === 0;
  useEffect(() => {
    if (ranOut) void load();
  }, [ranOut, load]);

  if (!loaded) {
    return (
      <div className="os-wrap">
        {error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Loading today…</p>}
      </div>
    );
  }
  const t = loaded.today;

  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      await load();
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const focusAction = (action: string, body: unknown = {}) =>
    run(async () => receive((await osRequest<Reply>(`/api/os/focus/${action}`, { body })).today));
  const completeTask = (id: string) =>
    run(async () => {
      await osRequest("/api/quests/complete", { body: { dailyQuestId: id } });
      await load();
    });

  const byId = new Map(t.tasks.map((x) => [x.id, x]));
  const queue = t.path.steps.filter((s) => s.kind === "task").map((s) => byId.get(s.id)!);
  const chosen = queue.length ? queue[pick % queue.length] : null;
  const current = (focus?.dailyQuestId ? byId.get(focus.dailyQuestId) : null) ?? chosen;
  // The same length the board uses: the task's own, 25 with no task, and no timer for food or logging.
  const lengthOf = (id: string | null) => {
    const x = id ? byId.get(id) : null;
    return x ? timerMinutes(x) : 25;
  };
  const start = (id: string | null) => (lengthOf(id) ? focusAction("start", { dailyQuestId: id, minutes: lengthOf(id) }) : undefined);
  const toggle = () => (!focus ? start(current?.id ?? null) : focusAction(focus.status === "running" ? "pause" : "resume"));
  const stop = () => focus && focusAction("stop");
  const nudge = t.intervention;
  const answer = (action: "resume" | "break" | "change" | "dismiss") =>
    run(async () => {
      if (!nudge) return;
      receive((await osRequest<Reply>(`/api/os/intervention/${nudge.id}`, { body: { action } })).today);
      if (action === "change") {
        setPick((n) => n + 1);
        if (focus) await focusAction("stop");
      }
    });

  // Name a real task when there is one; focusing on it also counts toward the focus target.
  const step = t.path.steps.find((s) => s.kind === "task") ?? t.path.steps[0];
  const focusNeeded = t.path.steps.some((s) => s.kind === "focus");
  const score = t.score.score ?? 0;
  const done = t.tasks.filter((x) => x.done);
  const plan = draft ?? draftFrom(t);
  const editPlan = (change: Partial<PlanDraft>) => setDraft({ ...plan, ...change });
  const editItem = (id: string, change: Partial<PlanDraft["items"][string]>) =>
    editPlan({ items: { ...plan.items, [id]: { ...plan.items[id], ...change } } });
  const savePlan = () =>
    run(async () => {
      const items = Object.entries(plan.items)
        .filter(([id, i]) => i.on && byId.has(id))
        .map(([id, i]) => ({ dailyQuestId: id, importance: i.importance, minutes: i.minutes }));
      const body = { focusTargetMinutes: plan.focusTargetMinutes, bedtimeMinute: plan.bedtimeMinute, items };
      receive((await osRequest<Reply>("/api/os/plan", { method: "PUT", body })).today);
      setDraft(null);
    });

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Full day · {t.date}</h1>
        <span className="os-note">Computer: {t.activity.enabled ? (t.activity.fresh ? "tracking" : "not reachable") : "tracking off"}</span>
      </header>
      {error && <p className="os-alert" role="alert">{error}</p>}

      <div className="os-grid">
        <div className="os-col">
          {t.ask && (
            <section className="os-card os-nudge" aria-label="Done?" role="status">
              <h2>Done?</h2>
              <p style={{ fontSize: 18 }}>
                Your timer ran {t.ask.minutes} minutes today on “{t.ask.title}”. Is it finished?
              </p>
              <div className="os-row" style={{ marginTop: 10 }}>
                <button className="os-btn primary" disabled={busy} onClick={() => completeTask(t.ask!.taskId)}>Yes, it&apos;s done</button>
                <button className="os-btn" disabled={busy} onClick={() => focusAction("not_yet", { dailyQuestId: t.ask!.taskId })}>Not yet</button>
              </div>
            </section>
          )}

          <FollowCard t={t} busy={busy} run={run} receive={receive} start={(id) => void start(id)} />

          {t.work && (
            <section className="os-card" aria-label="Focused work">
              <h2>Focused work</h2>
              <p style={{ fontSize: 18, fontWeight: 800 }}>{Math.floor(t.focusMinutes / 60)}h {t.focusMinutes % 60}m <span className="os-note" style={{ fontWeight: 400 }}>of {t.work.goalMinutes / 60}h</span></p>
              <div className="os-bar" style={{ margin: "6px 0" }} role="progressbar" aria-label="Focused work today" aria-valuenow={Math.min(100, Math.round((t.focusMinutes * 100) / t.work.goalMinutes))} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${Math.min(100, (t.focusMinutes * 100) / t.work.goalMinutes)}%` }} />
              </div>
            </section>
          )}

          {t.deadlines && t.deadlines.length > 0 && (
            <section className="os-card" aria-label="Deadlines">
              <h2>Deadlines</h2>
              {t.deadlines.map((d) => (
                <div key={d.key} style={{ marginTop: 10 }}>
                  <p style={{ fontSize: 18, fontWeight: 800 }}>
                    {d.short}{" "}
                    <span className="os-note" style={{ fontWeight: 400 }}>
                      {d.reached ? "reached" : d.daysLeft >= 0 ? `${d.daysLeft} days left` : `${-d.daysLeft} days past`} · {d.targetDate}
                    </span>
                  </p>
                  <div className="os-bar" style={{ margin: "6px 0" }} role="progressbar" aria-label={`${d.short} saved`} aria-valuenow={d.pct} aria-valuemin={0} aria-valuemax={100}>
                    <span style={{ width: `${d.pct}%`, background: d.onTrack ? "var(--mint)" : "var(--amber)" }} />
                  </div>
                  <p className="os-note">
                    {formatAud(d.savedCents, { whole: true })} of {formatAud(d.targetCents, { whole: true })} ({d.pct}%) ·{" "}
                    {d.reached ? "done" : `save ${formatAud(d.weeklyNeededCents, { whole: true })} a week`} · {d.onTrack ? "on track" : "behind"}
                  </p>
                </div>
              ))}
              {t.work && (() => {
                const need = t.deadlines.filter((d) => !d.reached).reduce((s, d) => s + d.weeklyNeededCents, 0);
                const can = t.work.weeklySavingCents;
                return (
                  <p className="os-note" style={{ marginTop: 12 }}>
                    Together these need {formatAud(need, { whole: true })} a week; you can save {formatAud(can, { whole: true })}.{" "}
                    {need > can ? `The gap is ${formatAud(need - can, { whole: true })} a week: earn it. Tuition comes first.` : "That covers it."}
                  </p>
                );
              })()}
            </section>
          )}

          {nudge && (
            <section className="os-card os-nudge" aria-label="Focus reminder" role="status">
              <h2>{nudge.reminder ? "Remember your why" : "A gentle nudge"}</h2>
              <p style={{ fontSize: 18 }}>{nudge.message}</p>
              {nudge.reminder && (
                <p className="os-note">
                  Your next step: {nudge.reminder.action.minutes ? `${nudge.reminder.action.minutes} min on ${nudge.reminder.action.title}` : "rest, and pick it up tomorrow"}. Chosen because: {nudge.reminder.reason}
                </p>
              )}
              <div className="os-row" style={{ marginTop: 10 }}>
                <button className="os-btn primary" disabled={busy} onClick={() => answer("resume")}>Resume task</button>
                <button className="os-btn" disabled={busy} onClick={() => answer("break")}>Take a planned break (10 min)</button>
                <button className="os-btn" disabled={busy} onClick={() => answer("change")}>Change task</button>
                <button className="os-btn" disabled={busy} onClick={() => run(async () => { await osRequest("/api/os/snooze", { body: { minutes: 30 } }); await answer("dismiss"); })}>Snooze 30 min</button>
                <button className="os-btn" disabled={busy} onClick={() => answer("dismiss")}>Dismiss</button>
              </div>
            </section>
          )}

          {!nudge && t.encouragement && (
            <section className="os-card" aria-label="Encouragement" role="status">
              <p style={{ fontSize: 18, margin: 0 }}>{t.encouragement.message}</p>
            </section>
          )}

          {briefings[0] && (
            <section className="os-card" aria-label="Briefing">
              <h2>{briefings[0].action}</h2>
              <p>{(briefings[0].payload as { text?: string } | null)?.text ?? briefings[0].reason}</p>
              {(briefings[0].payload as { yesterday?: YesterdayOut } | null)?.yesterday?.available && <YesterdayCard y={(briefings[0].payload as { yesterday: YesterdayOut }).yesterday} />}
            </section>
          )}

          <Suggestions
            items={suggestions}
            busy={busy}
            onChange={(r) => {
              if (r.today) receive(r.today as LifeToday);
              if (r.suggestions) setSuggestions(r.suggestions);
            }}
          />

          <section className="os-card os-hero" aria-label="Where you are">
            <div className="os-score">
              {score}
              <small>/100</small>
            </div>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div className="os-chips">
                {PILLARS.map((p) => (
                  <span key={p} className={`os-chip${t.score.winPillars[p] ? " won" : ""}`}>
                    {t.score.winPillars[p] ? "✓ " : ""}
                    {PILLAR_META[p].name}
                  </span>
                ))}
              </div>
              <p style={{ marginTop: 10 }}>
                Poodle is <b>{POSE[t.pet.state]}</b> · energy {t.pet.energy}
              </p>
              <p className="os-note" style={{ marginTop: 6 }}>
                {!t.activity.enabled ? (
                  <>Computer activity tracking is off. <Link href="/os/activity">Turn it on</Link></>
                ) : !t.activity.fresh ? (
                  <>Activity tracker not reachable right now. <Link href="/os/activity">Details</Link></>
                ) : (
                  <>
                    Screens: {t.activity.distractionMinutes} of {t.activity.budgetMinutes} min distraction budget used
                    {t.activity.plannedBreakMinutes ? ` · ${t.activity.plannedBreakMinutes} min planned breaks` : ""}.{" "}
                    <Link href="/os/activity">Activity</Link>
                  </>
                )}
              </p>
              {t.score.provisional && (
                <p className="os-note">
                  Provisional: measured on {t.score.coverage}% of the score. It firms up as more of the day can be measured.
                </p>
              )}
            </div>
          </section>

          <section className="os-card" aria-label="Next action">
            <h2>Next</h2>
            {focus ? (
              <>
                <div className="os-timer" style={{ color: focus.status === "paused" ? "var(--muted)" : "var(--mint)" }}>{mmss(remaining)}</div>
                <p>
                  {focus.status === "paused" ? "Paused" : "Focusing"}
                  {current && focus.dailyQuestId ? ` on ${current.title}` : ""}
                </p>
                <div className="os-row" style={{ marginTop: 10 }}>
                  <button className="os-btn primary" disabled={busy} onClick={toggle}>{focus.status === "paused" ? "Resume" : "Pause"}</button>
                  <button className="os-btn danger" disabled={busy} onClick={stop}>Stop and keep the minutes</button>
                </div>
              </>
            ) : step ? (
              <>
                <p style={{ fontSize: 22, fontWeight: 800 }}>{step.title}</p>
                <p className="os-muted">
                  {step.why} About {step.minutes} min · +{step.points} points.
                  {step.kind === "task" && focusNeeded ? " Focusing on it also counts toward your focus target." : ""}
                </p>
                <div className="os-row" style={{ marginTop: 10 }}>
                  {lengthOf(step.kind === "task" ? step.id : null) > 0 && (
                    <button className="os-btn primary" disabled={busy} onClick={() => start(step.kind === "task" ? step.id : null)}>Start {lengthOf(step.kind === "task" ? step.id : null)} min focus</button>
                  )}
                  {step.kind === "task" && !byId.get(step.id)?.autoOnly && (
                    <button className="os-btn" disabled={busy} onClick={() => completeTask(step.id)}>Mark done</button>
                  )}
                  {step.kind === "task" && byId.get(step.id)?.autoOnly && <Link className="os-note" href="/?game=1">Completes when you log it in the game.</Link>}
                </div>
              </>
            ) : (
              <p>You have done what you chose for today. Rest without guilt.</p>
            )}
          </section>

          <section className="os-card" aria-label="Path to 100">
            <h2>Path to 100</h2>
            <p>
              {score} achieved · {t.path.remainingPoints} to go · about {t.path.neededMinutes} min of work, {t.path.availableMinutes} min before {hhmm(t.plan.bedtimeMinute)}
            </p>
            {!t.path.realistic && t.path.trimmed && (
              <p style={{ color: "var(--amber)", marginTop: 6 }}>
                That doesn&apos;t fit tonight. Doing only the {t.path.trimmed.stepIds.length} marked “fits” reaches {t.path.trimmed.score}/100, which is a good day.
              </p>
            )}
            <ul className="os-list" style={{ marginTop: 8 }}>
              {t.path.steps.map((s) => (
                <li key={s.id} className="os-item">
                  <span className="os-points">+{s.points}</span>
                  <span className="grow">
                    {s.title}
                    <br />
                    <span className="os-note">{s.why} {s.minutes} min.</span>
                  </span>
                  {t.path.trimmed?.stepIds.includes(s.id) && <span className="os-chip warn">fits</span>}
                </li>
              ))}
            </ul>
          </section>

          <section className="os-card" aria-label="How the score is made">
            <h2>How the score is made</h2>
            {t.score.provisional && (
              <p className="os-note">
                The rows add up to points out of {t.score.coverage}, the part that could be measured. Your score is that scaled to 100.
              </p>
            )}
            <ul className="os-list">
              {t.score.parts.map((p) => (
                <li key={p.key} className="os-item">
                  <span className="os-points">{p.earned === null ? "–" : Math.round(p.earned)}</span>
                  <span className="grow">
                    {p.label} <span className="os-muted">of {p.weight}</span>
                    <br />
                    <span className="os-note">{p.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="os-card" aria-label="Commitments">
            <h2>Today&apos;s commitments</h2>
            <p className="os-note">
              Tick what you are choosing to do today. {t.plan.saved ? "" : "Until you save a plan, everything on your board counts."}
            </p>
            <form
              className="os-row"
              style={{ margin: "10px 0" }}
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  receive((await osRequest<Reply>("/api/os/task", { body: task })).today);
                  setTask({ ...task, title: "" });
                  setDraft(null);
                });
              }}
            >
              <input
                className="grow"
                style={{ flex: 1, minWidth: 180 }}
                value={task.title}
                maxLength={80}
                placeholder="Add a task for today"
                aria-label="New task"
                onChange={(e) => setTask({ ...task, title: e.target.value })}
              />
              <select value={task.pillar} aria-label="Pillar of new task" onChange={(e) => setTask({ ...task, pillar: e.target.value as Pillar })}>
                {PILLARS.map((p) => (
                  <option key={p} value={p}>{PILLAR_META[p].name}</option>
                ))}
              </select>
              <label className="os-row">
                <input type="checkbox" checked={task.everyDay} onChange={(e) => setTask({ ...task, everyDay: e.target.checked })} />
                every day
              </label>
              <button className="os-btn primary" disabled={busy || Boolean(draft) || task.title.trim().length < 2}>Add</button>
              {draft && <span className="os-note">Save or discard your plan changes first.</span>}
            </form>
            <ul className="os-list">
              {t.tasks.filter((x) => !x.skipped).map((x) => {
                const item = plan.items[x.id] ?? { on: x.planned, importance: x.importance, minutes: x.minutes };
                return (
                  <li key={x.id} className={`os-item${x.done ? " done" : ""}`}>
                    <input type="checkbox" checked={item.on} aria-label={`Commit to ${x.title}`} onChange={(e) => editItem(x.id, { on: e.target.checked })} />
                    <span className="os-dot" style={{ background: PILLAR_META[x.pillar].color }} title={PILLAR_META[x.pillar].name} />
                    <span className="grow">{x.done ? "✓ " : ""}{x.title}</span>
                    <select value={item.importance} aria-label={`Importance of ${x.title}`} onChange={(e) => editItem(x.id, { importance: Number(e.target.value) })}>
                      <option value={1}>Low</option>
                      <option value={2}>Normal</option>
                      <option value={3}>High</option>
                    </select>
                    <input type="number" min={1} max={480} value={item.minutes} aria-label={`Minutes for ${x.title}`} onChange={(e) => editItem(x.id, { minutes: Number(e.target.value) })} />
                    {!x.done && !x.autoOnly && (
                      <button className="os-btn" disabled={busy} onClick={() => completeTask(x.id)}>Done</button>
                    )}
                    {!x.done && x.autoOnly && <Link className="os-note" href="/?game=1">log in game</Link>}
                  </li>
                );
              })}
            </ul>
            <div className="os-row" style={{ marginTop: 12 }}>
              <label>
                Focus target (min){" "}
                <input type="number" min={0} max={600} value={plan.focusTargetMinutes} onChange={(e) => editPlan({ focusTargetMinutes: Number(e.target.value) })} />
              </label>
              <label>
                Bedtime{" "}
                <input
                  type="time"
                  value={hhmm(plan.bedtimeMinute)}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(":").map(Number);
                    if (Number.isFinite(h + m)) editPlan({ bedtimeMinute: h * 60 + m });
                  }}
                />
              </label>
              <button className="os-btn primary" disabled={busy || !draft} onClick={savePlan}>Save plan</button>
              {draft && <button className="os-btn" onClick={() => setDraft(null)}>Discard</button>}
            </div>
          </section>

          <section className="os-card" aria-label="Achievements">
            <h2>Achieved today</h2>
            {done.length === 0 && t.focusMinutes === 0 ? (
              <p className="os-muted">Nothing recorded yet. The day has only just started.</p>
            ) : (
              <ul className="os-list">
                {done.map((x) => (
                  <li key={x.id} className="os-item">✓ {x.title}</li>
                ))}
                {t.focusMinutes > 0 && (
                  <li className="os-item">
                    {t.focusMinutes} focus minutes · {t.focusSessions} completed session{t.focusSessions === 1 ? "" : "s"}
                  </li>
                )}
              </ul>
            )}
          </section>
        </div>

        <aside className="os-col" aria-label="Virtual device">
          <VirtualDevice
            view={{
              today: t,
              remainingSeconds: remaining,
              plannedSeconds: focus?.plannedSeconds ?? 0,
              taskTitle: current?.title ?? null,
              taskPillar: current?.pillar ?? null,
              celebrating: now < celebrateUntil,
            }}
            actions={{
              next: () => setPick((n) => n + 1),
              stop,
              toggle,
              complete: () => current && !current.done && !current.autoOnly && completeTask(current.id),
            }}
          />
        </aside>
      </div>
    </div>
  );
}
