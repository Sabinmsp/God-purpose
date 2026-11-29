"use client";

import { useEffect, useRef, useState } from "react";
import { setChatThread } from "@/client/chat";
import { useGame, useGameState } from "@/client/store";
import { play } from "@/game/audio";
import { PROOF_KEYS, SPECIALISTS, darwinHm, stepMinutes, stepTitle, type GoalStepView, type PillarGoalView } from "@/lib/shared/coach";
import { PILLARS, PILLAR_META, type Pillar } from "@/lib/shared/pillars";
import { Bar, useBusy } from "./ui";

const PANEL_FOR = { mental: "mental", physical: "physical", spiritual: "spiritual", financial: "financial" } as const;

/** Reads ?step= (a reminder's Start) once, so that step opens first. */
function useLinkedStep() {
  const [id] = useState(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("step")));
  return id;
}

/**
 * Today's goal step from the pillar coaches: one concrete action, sized to the
 * day, with Start, Make it smaller, Remind me later and I did it. Every
 * button goes through the same server rules as the agents' tools.
 */
export function GoalSteps() {
  const s = useGameState();
  const { openPanel } = useGame();
  const linked = useLinkedStep();
  const goals = s.coach.goals;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (linked) ref.current?.scrollIntoView({ block: "start" });
  }, [linked]);

  const ask = (p: Pillar | null) => {
    play("click");
    setChatThread(p);
    openPanel("ai");
  };

  if (!goals.length) {
    return (
      <section className="card p-5" data-testid="goal-steps-empty">
        <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-gold">🎯 Pick a goal with your coaches</h2>
        <p className="mt-2 text-sm text-cream-dim">Tell a coach what you want to finish and how much time you have. You&apos;ll agree one small step, and a reminder will bring it to you.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {PILLARS.map((p) => (
            <button key={p} className="rounded-xl border border-white/10 px-3 py-2 text-left text-sm transition-colors hover:bg-white/5" onClick={() => ask(p)}>
              <span aria-hidden>{PILLAR_META[p].icon}</span> {SPECIALISTS[p].name}
            </button>
          ))}
        </div>
      </section>
    );
  }

  const withStep = goals.filter((g) => g.next);
  const main =
    withStep.find((g) => g.next!.id === linked) ?? withStep.find((g) => g.pillar === s.coach.focus) ?? withStep[0] ?? null;
  const others = goals.filter((g) => g !== main);

  return (
    <section ref={ref} className="scroll-mt-4 space-y-2" aria-label="Your goal steps" data-testid="goal-steps">
      {main ? <StepCard goal={main} step={main.next!} highlight={main.next!.id === linked} onAsk={() => ask(main.pillar)} /> : <AllDone goals={goals} onAsk={ask} />}
      {others.length > 0 && (
        <ul className="card divide-y divide-white/5 overflow-hidden">
          {others.map((g) => (
            <li key={g.pillar}>
              <button className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-white/[.03]" onClick={() => ask(g.pillar)}>
                <span aria-hidden className="text-lg">
                  {PILLAR_META[g.pillar].icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{g.title}</span>
                  <span className="block truncate text-xs text-cream-faint">{g.next ? `Next: ${stepTitle(g.next)}` : "Step done. Ask for the next one."}</span>
                </span>
                <span className="text-xs text-cream-faint">{SPECIALISTS[g.pillar].name.split(" ")[1]} →</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AllDone({ goals, onAsk }: { goals: PillarGoalView[]; onAsk: (p: Pillar | null) => void }) {
  const last = goals.flatMap((g) => g.done).sort((a, b) => (b.completedOn ?? "").localeCompare(a.completedOn ?? ""))[0];
  return (
    <section className="card p-5 text-center" data-testid="goal-steps-done">
      <div className="text-2xl">🎯</div>
      <h2 className="mt-1 font-semibold">{last ? `Done: ${stepTitle(last)}` : "No step waiting"}</h2>
      <p className="mt-1 text-sm text-cream-dim">Agree the next step with your coach so tomorrow&apos;s reminder knows what to bring.</p>
      <button className="px-btn mt-3" onClick={() => onAsk(goals.find((g) => !g.next)?.pillar ?? null)}>
        Plan the next step
      </button>
    </section>
  );
}

function StepCard({ goal, step, highlight, onAsk }: { goal: PillarGoalView; step: GoalStepView; highlight: boolean; onAsk: () => void }) {
  const s = useGameState();
  const { act, openPanel } = useGame();
  const { busy, run } = useBusy();
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const m = PILLAR_META[goal.pillar];
  const minutes = stepMinutes(step);

  useEffect(() => {
    if (endsAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [endsAt]);
  const left = endsAt === null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000));
  useEffect(() => {
    if (left === 0) navigator.vibrate?.(200);
  }, [left]);

  const post = (action: "smaller" | "full" | "later" | "done") =>
    run(async () => {
      play("click");
      const res = await act(`/api/coach/steps/${step.id}/${action}`);
      if (res && action === "done") setEndsAt(null);
    });

  const tired = s.coach.suggestedSize === "small" && step.size === "full";
  const proof = step.proofKey ? PROOF_KEYS[step.proofKey] : null;

  return (
    <article
      className={`card relative overflow-hidden p-5 ${highlight ? "ring-2 ring-gold" : ""}`}
      style={{ borderColor: `${m.color}66`, backgroundImage: `radial-gradient(120% 90% at 100% 0%, ${m.color}24, transparent 60%)` }}
      data-testid="goal-step-card"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-[0.18em]" style={{ color: m.color }}>
          🎯 {SPECIALISTS[goal.pillar].name}&apos;s step for you
        </h2>
        <button className="rounded-full px-2 py-1 text-xs text-cream-faint transition-colors hover:bg-white/5 hover:text-cream" onClick={onAsk}>
          Ask ↗
        </button>
      </div>
      <p className="mt-1 truncate text-xs text-cream-faint">
        {goal.title}
        {goal.deadline && ` · by ${new Date(`${goal.deadline}T12:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" })}`}
        {goal.doneCount > 0 && ` · ${goal.doneCount} step${goal.doneCount === 1 ? "" : "s"} done`}
      </p>
      <p className="mt-3 text-xl font-semibold leading-snug" data-testid="goal-step-title">
        {stepTitle(step)}
      </p>
      <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full px-2 py-0.5 font-medium" style={{ background: m.soft, color: m.color }}>
          {minutes} min · {step.size === "small" ? "smaller step" : "full step"}
        </span>
        {goal.missedDays > 0 && <span className="text-xs text-cream-faint">Picking up where you left off</span>}
      </p>
      {tired && <p className="mt-2 text-sm text-cream-dim">Low energy in today&apos;s check-in. The smaller version still counts.</p>}
      {step.remindAt && (
        <p className="mt-2 text-sm text-cream-dim" data-testid="goal-step-reminder">
          ⏰ Reminder at {darwinHm(new Date(step.remindAt))}
        </p>
      )}
      {proof && <p className="mt-2 text-xs text-cream-faint">Completes by itself when you log {proof.label}.</p>}

      {left !== null ? (
        <div className="mt-4 text-center">
          {left > 0 ? (
            <div className="font-pixel text-4xl tabular-nums" data-testid="goal-step-timer">
              {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
            </div>
          ) : (
            <p className="text-cream-dim" role="status">
              Time&apos;s up. Did you do it?
            </p>
          )}
          <Bar value={1 - left / (minutes * 60)} color={m.color} className="mt-3 !h-1.5 !border-0" label="Step timer" />
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button className="px-btn secondary" onClick={() => setEndsAt(null)}>
              {left > 0 ? "Stop" : "Not yet"}
            </button>
            <button className="px-btn" disabled={busy} onClick={() => post("done")}>
              I did it ✓
            </button>
          </div>
        </div>
      ) : (
        <>
          <button
            className="px-btn mt-4 w-full"
            onClick={() => {
              play("click");
              setNow(Date.now());
              setEndsAt(Date.now() + minutes * 60_000);
            }}
            data-testid="goal-step-start"
          >
            ▶ Start ({minutes} min)
          </button>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <button className="px-btn secondary small" disabled={busy} onClick={() => post(step.size === "small" ? "full" : "smaller")} data-testid="goal-step-resize">
              {step.size === "small" ? "Full size" : "Make it smaller"}
            </button>
            <button className="px-btn secondary small" disabled={busy} onClick={() => post("later")} data-testid="goal-step-later">
              Remind me later
            </button>
            <button className="px-btn secondary small" disabled={busy} onClick={() => post("done")} data-testid="goal-step-done">
              I did it ✓
            </button>
          </div>
          {proof && (
            <button className="mt-2 w-full text-xs text-cream-faint underline-offset-2 hover:underline" onClick={() => openPanel(PANEL_FOR[goal.pillar])}>
              Log {proof.label} →
            </button>
          )}
        </>
      )}
    </article>
  );
}
