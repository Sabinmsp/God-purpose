"use client";

import { useState } from "react";
import { useGame, useGameState } from "@/client/store";
import { haptic, HAPTICS } from "@/client/haptics";
import { play } from "@/game/audio";
import { PixelIcon } from "@/components/PixelIcon";
import { Bar, Field, Sheet, useBusy } from "@/components/ui";
import { REWARD_MAX_DAYS, REWARD_MAX_STEPS, defaultSteps, type RewardStepView, type RewardView } from "@/lib/shared/rewards";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function runLine(r: RewardView) {
  const n = r.streak.current;
  if (n === 0) return "Win any one mission today to start a run. A small one counts.";
  if (r.streak.atRisk) return `Run: ${plural(n, "active day")}. Yesterday was quiet, so win one mission today to keep it going.`;
  return `Run: ${plural(n, "active day")} in a row${r.streak.best > n ? ` (best ${r.streak.best})` : ""}.`;
}

/**
 * The real prize the player is working toward, with a ladder of smaller treats
 * earned by keeping a run of active days going. Nothing here awards XP: the run
 * is counted from recorded missions and rest days, and taking a treat is on trust.
 */
export function RewardCard({ className = "card", compact = false }: { className?: string; compact?: boolean }) {
  const r = useGameState().reward;
  const { act, openPanel, toast } = useGame();
  const { busy, run } = useBusy();
  const [editing, setEditing] = useState(false);

  if (editing && !compact) return <RewardEditor reward={r ?? undefined} onDone={() => setEditing(false)} className={className} />;

  if (!r) {
    return (
      <section className={`${className} p-4`} aria-labelledby="reward-title" data-testid="reward-card" data-state="empty">
        <h2 id="reward-title" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-cream-faint">
          <PixelIcon name="trophy" size={14} /> Real reward
        </h2>
        {!compact && <p className="mt-2 text-sm text-cream-dim">Pick something real to work toward, like your laptop. Keep a run of active days going and you earn smaller treats along the way.</p>}
        <button className="px-btn secondary small mt-3 w-full" onClick={() => (play("click"), compact ? openPanel("reward") : setEditing(true))} data-testid="reward-set">
          Set a reward
        </button>
      </section>
    );
  }

  const claim = (s: RewardStepView) =>
    run(async () => {
      if (await act(`/api/rewards/${r.id}/claim`, { days: s.days })) {
        play("fanfare");
        haptic(HAPTICS.win);
        toast({ kind: "unlock", title: `Enjoy: ${s.label}`, detail: "You earned it with real days.", color: "#f2c14e" });
      }
    });
  const earned = r.steps.filter((s) => s.status === "earned");
  const progress = r.next ? r.streak.current / r.next.days : 1;

  return (
    <section className={`${className} p-4`} aria-labelledby="reward-title" data-testid="reward-card" data-state="active">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-cream-faint">
          <PixelIcon name="trophy" size={14} /> Real reward
        </h2>
        {compact ? (
          <button className="px-ghost text-xs" onClick={() => (play("click"), openPanel("reward"))}>
            Open
          </button>
        ) : (
          <button className="px-ghost text-xs" onClick={() => (play("click"), setEditing(true))} data-testid="reward-edit">
            Edit
          </button>
        )}
      </div>
      <p id="reward-title" className="font-pixel mt-1 text-xl leading-tight text-gold" data-testid="reward-title">
        {r.title}
      </p>
      <p className="mt-1 text-sm text-cream-dim" data-testid="reward-run" data-run={r.streak.current}>
        {runLine(r)}
      </p>
      {r.next && (
        <div className="mt-2">
          <Bar value={progress} color="#f2c14e" label={`Run toward ${r.next.label}`} />
          <p className="mt-1 text-xs text-cream-faint">
            Next: {r.next.label} in {plural(Math.max(0, r.next.toGo), "more active day")}
          </p>
        </div>
      )}

      <ol className="mt-3 space-y-1.5" aria-label="Reward ladder">
        {(compact ? earned : r.steps).map((s) => (
          <li
            key={s.id}
            className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${s.status === "earned" ? "bg-gold/15 ring-1 ring-gold/60" : "bg-white/5"} ${s.status === "claimed" ? "opacity-55" : ""}`}
            data-testid={`reward-step-${s.days}`}
            data-status={s.status}
          >
            <span className="font-pixel w-9 shrink-0 text-center text-xs text-cream-dim">{s.days}d</span>
            <span className={`min-w-0 flex-1 truncate ${s.status === "claimed" ? "line-through" : ""}`}>{s.label}</span>
            {s.status === "claimed" && <span className="text-xs text-cream-faint">✓ Taken</span>}
            {s.status === "locked" && <span className="text-xs text-cream-faint">{r.next?.days === s.days ? `${Math.max(0, r.next.toGo)} to go` : "Locked"}</span>}
            {s.status === "earned" && (
              <button className="px-btn small shrink-0" disabled={busy} onClick={() => claim(s)} data-testid={`reward-claim-${s.days}`} aria-label={`Take your treat: ${s.label}`}>
                Take it
              </button>
            )}
          </li>
        ))}
      </ol>

      {!compact && (
        <p className="mt-3 text-xs text-cream-faint">
          Any win or declared rest day keeps the run going. One quiet day is forgiven; two in a row start a new run, and treats you have already earned stay yours.
          {r.steps.every((s) => s.status === "claimed") && " You have taken every treat on this ladder."}
        </p>
      )}
    </section>
  );
}

/** Set or change the reward and its ladder. Steps already taken can't be edited. */
function RewardEditor({ reward, onDone, className }: { reward?: RewardView; onDone: () => void; className: string }) {
  const { act } = useGame();
  const { busy, run } = useBusy();
  const [title, setTitle] = useState(reward?.title ?? "");
  const [steps, setSteps] = useState<{ days: string; label: string; taken: boolean }[]>(() =>
    reward
      ? reward.steps.map((s) => ({ days: String(s.days), label: s.label, taken: s.status === "claimed" }))
      : defaultSteps("").map((s, i, all) => ({ days: String(s.days), label: i === all.length - 1 ? "" : s.label, taken: false })),
  );
  const [confirmRemove, setConfirmRemove] = useState(false);

  const set = (i: number, patch: Partial<(typeof steps)[number]>) => setSteps((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const parsed = steps.map((s, i) => ({ days: Number(s.days), label: s.label.trim() || (i === steps.length - 1 && !reward ? title.trim() : ""), taken: s.taken }));
  const dayList = parsed.map((s) => s.days);
  const problem =
    title.trim().length < 2
      ? "Name your reward."
      : parsed.some((s) => !Number.isInteger(s.days) || s.days < 1 || s.days > REWARD_MAX_DAYS)
        ? `Days must be whole numbers from 1 to ${REWARD_MAX_DAYS}.`
        : new Set(dayList).size !== dayList.length
          ? "Each step needs a different number of days."
          : parsed.some((s) => !s.label)
            ? "Give every step a name."
            : null;

  const save = () =>
    run(async () => {
      const body = { title: title.trim(), steps: parsed.map(({ days, label }) => ({ days, label })) };
      const ok = reward ? await act(`/api/rewards/${reward.id}`, body, "PATCH") : await act("/api/rewards", body);
      if (ok) {
        play("win");
        onDone();
      }
    });
  const remove = () =>
    run(async () => {
      if (reward && (await act(`/api/rewards/${reward.id}`, undefined, "DELETE"))) onDone();
    });

  return (
    <form
      className={`${className} space-y-3 p-4`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!problem) void save();
      }}
      data-testid="reward-editor"
    >
      <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-cream-faint">
        <PixelIcon name="trophy" size={14} /> {reward ? "Edit your reward" : "Set a reward"}
      </h2>
      <Field label="What are you working toward?" hint="Something real, like a laptop.">
        <input className="px-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} placeholder="Laptop" required data-testid="reward-title-input" />
      </Field>
      <div>
        <span className="px-label">Treats on the way: days in a row, then the treat</span>
        <ul className="space-y-1.5">
          {steps.map((s, i) => (
            <li key={i} className="flex items-center gap-1.5">
              {s.taken ? (
                <>
                  <span className="font-pixel w-14 shrink-0 text-center text-xs text-cream-dim">{s.days}d</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-cream-faint line-through">{s.label}</span>
                  <span className="text-xs text-cream-faint">✓ Taken</span>
                </>
              ) : (
                <>
                  <input className="px-input !w-14 shrink-0 text-center" inputMode="numeric" value={s.days} onChange={(e) => set(i, { days: e.target.value })} aria-label={`Step ${i + 1} days`} data-testid={`reward-days-${i}`} />
                  <input
                    className="px-input min-w-0 flex-1"
                    value={s.label}
                    onChange={(e) => set(i, { label: e.target.value })}
                    maxLength={60}
                    placeholder={!reward && i === steps.length - 1 ? title.trim() || "The reward itself" : "A treat"}
                    aria-label={`Step ${i + 1} treat`}
                    data-testid={`reward-label-${i}`}
                  />
                  <button type="button" className="px-ghost shrink-0 text-xs" onClick={() => setSteps((all) => all.filter((_, j) => j !== i))} disabled={steps.length <= 1} aria-label={`Remove step ${i + 1}`}>
                    ✕
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {steps.length < REWARD_MAX_STEPS && (
          <button type="button" className="px-ghost mt-2 text-xs" onClick={() => setSteps((all) => [...all, { days: String(Math.max(0, ...all.map((s) => Number(s.days) || 0)) + 5), label: "", taken: false }])}>
            + Add a step
          </button>
        )}
      </div>
      <p className="text-xs text-cream-faint">Small days count: any one completed mission, or a declared rest day, keeps your run going. One quiet day is forgiven.</p>
      {problem && title.length > 0 && <p className="text-xs text-[#ff9a8a]" role="status">{problem}</p>}
      <div className="flex gap-2">
        <button className="px-btn flex-1" disabled={busy || Boolean(problem)} data-testid="reward-save">
          {reward ? "Save reward" : "Start my reward"}
        </button>
        <button type="button" className="px-btn secondary" onClick={onDone}>
          Cancel
        </button>
      </div>
      {reward &&
        (confirmRemove ? (
          <div className="flex items-center gap-2 text-xs text-cream-dim">
            <span className="flex-1">Remove this reward? Your run history stays in your records.</span>
            <button type="button" className="px-btn secondary small" onClick={remove} disabled={busy} data-testid="reward-remove-confirm">
              Yes, remove
            </button>
            <button type="button" className="px-ghost text-xs" onClick={() => setConfirmRemove(false)}>
              Keep it
            </button>
          </div>
        ) : (
          <button type="button" className="px-ghost text-xs" onClick={() => setConfirmRemove(true)} data-testid="reward-remove">
            Remove reward
          </button>
        ))}
    </form>
  );
}

export function RewardPanel({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Real reward" subtitle="Keep a run going, earn the treats, then the prize" icon="🏆" onClose={onClose}>
      <RewardCard className="px-card" />
    </Sheet>
  );
}
