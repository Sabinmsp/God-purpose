import "server-only";
import {
  GRUMPY_SECONDS,
  HAPPY_SECONDS,
  celebrateProgress,
  evaluateGoalAlignment,
  recoverFocus,
  retrievePurpose,
  type Factor,
  type FactorId,
  type PurposeContext,
  type PurposeGoal,
} from "@/lib/shared/lifeos/purpose";
import type { EncouragementView, InterventionView, LifeToday } from "@/lib/shared/lifeos/types";
import type { Q } from "../db";
import { listGoals } from "./goals";
import type { ActivityFacts } from "./activity";
import { today, type Ctx } from "./progress";

/** What the reminder is built from: only context you confirmed, and your active goals. Read-only. */
export async function purposeSources(ctx: Ctx): Promise<{ contexts: PurposeContext[]; goals: PurposeGoal[]; name: string | null; date: string }> {
  const q: Q = ctx.sql;
  const date = today(ctx);
  const contexts = await q<PurposeContext[]>`select id, kind, body from context_items where player_id = ${ctx.playerId} and verified order by kind, created_at limit 100`;
  const goals = (await listGoals(q, ctx.playerId, date))
    .filter((g) => g.status === "active")
    .slice(0, 20)
    .map((g) => ({ id: g.id, title: g.title, pillar: g.pillar, targetDate: g.targetDate, progressPct: Math.round(g.progress * 100) }));
  const [p] = await q<{ display_name: string | null }[]>`select display_name from players where id = ${ctx.playerId}`;
  const name = p?.display_name?.trim() || null;
  return { contexts, goals, name, date };
}

export interface PurposeDay {
  intervention: InterventionView | null;
  encouragement: EncouragementView | null;
  /** False once the reminder is older than the grumpy phase: then the poodle turns encouraging. */
  grumpyNow: boolean;
  returned: boolean;
}

type Input = Pick<LifeToday, "tasks" | "focus" | "score"> & { bedtimeMinute: number; localMinute: number; date: string };

/**
 * Turns today's facts into the Remember Your Why reminder and the poodle's mood. Reads purposes only when
 * something needs them (a pending reminder, a return, a finished mission), so the common poll stays cheap.
 */
export async function purposeToday(ctx: Ctx, act: ActivityFacts, t: Input): Promise<PurposeDay> {
  const now = ctx.now.getTime();
  const pending = act.pending;
  const age = pending ? Math.max(0, Math.floor((now - Date.parse(pending.createdAt)) / 1000)) : 0;
  const focus = t.focus;
  const running = focus?.status === "running";
  const returned = running && !act.recovery.distractedNow && act.lastReturnAt !== null && now - act.lastReturnAt < HAPPY_SECONDS * 1000;
  const missionComplete = t.score.score === 100 && !t.score.provisional;
  const task = t.tasks.find((x) => x.id === focus?.dailyQuestId) ?? null;

  let intervention: InterventionView | null = pending;
  let encouragement: EncouragementView | null = null;
  const needSources = pending !== null || returned || missionComplete;
  const src = needSources ? await purposeSources(ctx) : null;
  const purpose = src ? retrievePurpose({ contexts: src.contexts, goals: src.goals, today: t.date }) : null;

  if (pending && src && purpose) {
    const ordinal = Math.max(0, act.nudgesToday - 1);
    const align = evaluateGoalAlignment({ factors: purpose.factors, task: task ? { title: task.title, pillar: task.pillar } : null, ordinal, localMinute: t.localMinute });
    const factor: Factor | null = purpose.factors.find((f) => f.id === align.focus) ?? null;
    if (factor) {
      const r = recoverFocus({
        name: src.name,
        focus: factor,
        task: task ? { title: task.title, minutes: task.minutes } : null,
        minutes: pending.distractedMinutes,
        ordinal,
        minutesToBed: t.bedtimeMinute - t.localMinute,
        focusRemainingMinutes: focus ? Math.ceil(focus.remainingSeconds / 60) : null,
      });
      const phase = age < GRUMPY_SECONDS ? "remember" : "next";
      intervention = {
        ...pending,
        message: r.message,
        reminder: {
          factor: r.factor,
          why: r.why,
          action: r.action,
          say: phase === "remember" ? r.sayWhy : r.sayAction,
          sayWhy: r.sayWhy,
          sayAction: r.sayAction,
          phase,
          alignment: align.alignment,
          reason: align.reason,
        },
      };
    }
  } else if (!pending) {
    const name = src?.name ?? null;
    if (missionComplete) {
      const c = celebrateProgress({ kind: "mission_complete", name, ordinal: 0, factor: null });
      encouragement = { kind: c.kind, message: c.message, say: c.say };
    } else if (returned) {
      const f: FactorId | null = purpose && task ? (evaluateGoalAlignment({ factors: purpose.factors, task: { title: task.title, pillar: task.pillar }, ordinal: 0, localMinute: t.localMinute }).taskFactor) : null;
      const c = celebrateProgress({ kind: "returned", name, ordinal: act.nudgesToday, factor: f });
      encouragement = { kind: c.kind, message: c.message, say: c.say };
    } else if (running && act.enabled && act.fresh && !act.recovery.distractedNow) {
      // Observed, not assumed: tracking is on and fresh, and the latest minute was not a distraction.
      const c = celebrateProgress({ kind: "on_track", name: null, ordinal: Math.floor(now / 600_000), factor: null });
      encouragement = { kind: c.kind, message: c.message, say: c.say };
    }
  }
  return { intervention, encouragement, grumpyNow: !(pending && age >= GRUMPY_SECONDS), returned };
}
