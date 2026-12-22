/**
 * The four specialist agents. Each one reads only the tools its AGENT.md allows, runs the
 * skills its AGENT.md allows, and returns recommendations that cite evidence. They are
 * logical roles, not running processes, and none of them needs a language model.
 */
import { statedMinutes } from "../shared/lifeos/score";
import type { ScoreTask } from "../shared/lifeos/score";
import type { Pillar } from "../shared/pillars";
import type { RecDraft, RunContext } from "./runtime";
import type { AgentId } from "./types";

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

interface Day {
  minutesLeft: number;
  hour: number;
  now: number;
}

function dayOf(t: { time: { hour: number; minute: number }; plan: { bedtimeMinute: number } }): Day {
  const now = t.time.hour * 60 + t.time.minute;
  return { minutesLeft: t.plan.bedtimeMinute - now, hour: t.time.hour, now };
}

const hasWon = (winPillars: Record<Pillar, boolean>, p: Pillar) => winPillars[p];

// ── Mental ──────────────────────────────────────────────────────────────────

export async function mental(h: RunContext): Promise<RecDraft[]> {
  const t = await h.tool("get_today");
  const act = await h.tool("get_activity_summary");
  const goals = await h.tool("get_goals");
  const contexts = await h.tool("get_context");
  const day = dayOf(t);
  const out: RecDraft[] = [];
  const goal = "Win the Mental pillar today";
  const analysis = await h.skill("analyse-computer-activity", { enabled: act.enabled, fresh: act.fresh, summary: act.summary });

  // Drifting from a running focus session: the kindest possible way back.
  const det = await h.skill("detect-distraction", act.recoveryInput);
  if (det.nudge && t.focus) {
    const task = t.tasks.find((x) => x.id === t.focus?.dailyQuestId);
    // Remember Your Why: tie the moment to a purpose you confirmed, and offer ONE next step.
    const purpose = await h.skill("retrieve-purpose", { contexts, goals, today: t.date });
    const ordinal = Math.max(0, (act.nudgesToday ?? 0) - 1); // the same rotation as the dashboard reminder
    const align = await h.skill("evaluate-goal-alignment", { factors: purpose.factors, task: task ? { title: task.title, pillar: task.pillar } : null, ordinal, localMinute: day.now });
    const focusFactor = purpose.factors.find((f) => f.id === align.focus) ?? null;
    const back = await h.skill("recover-focus", {
      taskTitle: task?.title ?? null,
      label: det.label,
      minutes: det.distractedMinutes,
      purpose: focusFactor
        ? { name: null, focus: focusFactor, task: task ? { title: task.title, minutes: task.minutes } : null, minutes: det.distractedMinutes, ordinal, minutesToBed: day.minutesLeft, focusRemainingMinutes: Math.ceil(t.focus.remainingSeconds / 60) }
        : undefined,
    });
    out.push({
      kind: "return_to_task",
      action: back.reminder ? (back.reminder.action.minutes ? `Spend ${back.reminder.action.minutes} min on "${back.reminder.action.title}"`.slice(0, 120) : "Wind down and rest") : task ? `Return to "${task.title}"` : "Return to your focus session",
      reason: back.message.slice(0, 400),
      evidenceIds: ["activity:now", ...(task ? [`task:${task.id}`] : []), ...(focusFactor ? focusFactor.sources.slice(0, 3) : [])],
      goal: focusFactor ? `Remember your why: ${focusFactor.label}` : goal,
      estimatedMinutes: back.reminder ? back.reminder.action.minutes : Math.max(5, Math.ceil(t.focus.remainingSeconds / 60)),
      priority: "high",
      confidence: 0.85,
      taskId: task?.id ?? null,
      key: `focus-${t.focus.id}`,
      ttlMinutes: 20,
    });
  }

  if (!t.focus) {
    const ordered = await h.skill("prioritise-tasks", { tasks: t.tasks, focusMinutes: t.focusMinutes, focusTargetMinutes: t.plan.focusTargetMinutes, pillar: "mental" });
    const top = ordered[0];
    if (top) {
      const late = day.hour >= 15 && !hasWon(t.score.winPillars, "mental");
      const stated = statedMinutes(top.title);   // your own "60 minutes" wins over the usual 25
      out.push({
        kind: "start_focus",
        action: stated ? `Focus on "${top.title}"` : `Focus 25 min on "${top.title}"`,
        reason: `${top.why}${analysis.reliable ? ` ${analysis.headline}` : ""}`.slice(0, 400),
        evidenceIds: [`task:${top.taskId}`, "score:today", "time:now", ...(analysis.reliable ? ["activity:today"] : [])],
        goal,
        estimatedMinutes: stated ?? Math.min(25, top.minutes),
        priority: late ? "high" : "normal",
        confidence: 0.75,
        taskId: top.taskId,
      });
      if (top.minutes >= 60) {
        const split = await h.skill("break-down-task", { title: top.title, minutes: top.minutes });
        out.push({
          kind: "break_down",
          action: `Split "${top.title}" into ${split.steps.length} focus sessions`,
          reason: `${top.minutes} min is long for one sitting. Smaller steps are easier to start.`,
          evidenceIds: [`task:${top.taskId}`],
          goal,
          estimatedMinutes: 5,
          priority: "normal",
          confidence: 0.65,
          taskId: top.taskId,
          payload: split,
          key: "split",
        });
      }
    } else if (t.focusMinutes < t.plan.focusTargetMinutes && day.minutesLeft > 30) {
      out.push({
        kind: "start_focus",
        action: "Start a 25 min focus session",
        reason: `${t.focusMinutes} of ${t.plan.focusTargetMinutes} focus minutes so far.`,
        evidenceIds: ["focus:today", "time:now"],
        goal: "Reach today's focus target",
        estimatedMinutes: 25,
        priority: "normal",
        confidence: 0.6,
        key: "focus-target",
      });
    }
  }
  return out;
}

// ── Physical ────────────────────────────────────────────────────────────────

export async function physical(h: RunContext): Promise<RecDraft[]> {
  const t = await h.tool("get_today");
  const w = await h.tool("get_wellbeing");
  const day = dayOf(t);
  const out: RecDraft[] = [];

  if (day.minutesLeft <= 60) {
    out.push({
      kind: "wind_down",
      action: "Start winding down for sleep",
      reason: `${day.minutesLeft > 0 ? `Bedtime is ${hhmm(t.plan.bedtimeMinute)}, in ${day.minutesLeft} min.` : `Your bedtime of ${hhmm(t.plan.bedtimeMinute)} has passed.`} Rest counts too.`,
      evidenceIds: ["time:now", "plan:today", ...(w?.sleepMinutes != null ? ["wellbeing:sleep"] : [])],
      goal: "Protect sleep and recovery",
      estimatedMinutes: 0,
      priority: "high",
      confidence: 0.9,
      key: "bedtime",
    });
    return out;
  }

  const ordered = await h.skill("prioritise-tasks", { tasks: t.tasks, focusMinutes: t.focusMinutes, focusTargetMinutes: t.plan.focusTargetMinutes, pillar: "physical" });
  const top = ordered[0];
  if (top) {
    const path = await h.skill("evaluate-progress", { score: t.score.score, path: t.path });
    const room = day.minutesLeft - 60;
    const shorter = top.minutes > room;
    const minutes = shorter ? Math.max(10, Math.floor(room / 2)) : top.minutes;
    out.push({
      kind: "do_task",
      action: shorter ? `A shorter version of "${top.title}" (${minutes} min)` : `Next: ${top.title}`,
      reason: shorter ? `The full session doesn't fit comfortably before bed. A smaller one still wins the pillar. ${path.summary}` : top.why,
      evidenceIds: [`task:${top.taskId}`, "time:now"],
      goal: "Win the Physical pillar today",
      estimatedMinutes: minutes,
      priority: day.hour >= 17 && !hasWon(t.score.winPillars, "physical") ? "high" : "normal",
      confidence: 0.7,
      taskId: top.taskId,
    });
  }
  return out;
}

// ── Spiritual ───────────────────────────────────────────────────────────────

export async function spiritual(h: RunContext): Promise<RecDraft[]> {
  const t = await h.tool("get_today");
  const ctx = await h.tool("get_context");
  const day = dayOf(t);
  const out: RecDraft[] = [];
  const review = await h.skill("review-four-wins", { tasks: t.tasks, winPillars: t.score.winPillars });
  const missing = review.missing.find((m) => m.pillar === "spiritual");
  if (!missing?.taskId) return out;
  const value = ctx.find((c) => c.kind === "value");
  out.push({
    kind: "do_task",
    action: `${missing.title}`,
    reason: value ? `A calm moment for what matters to you: "${value.body.slice(0, 120)}".` : "A calm moment keeps this pillar in your day.",
    evidenceIds: [`task:${missing.taskId}`, ...(value ? [`context:${value.id}`] : [])],
    goal: "Win the Spiritual pillar today",
    estimatedMinutes: missing.minutes ?? 10,
    priority: day.hour >= 18 ? "normal" : "low",
    confidence: 0.6,
    taskId: missing.taskId,
  });
  return out;
}

// ── Financial ───────────────────────────────────────────────────────────────

export async function financial(h: RunContext): Promise<RecDraft[]> {
  const t = await h.tool("get_today");
  const fin = await h.tool("get_finance_summary");
  await h.tool("get_goals");
  const day = dayOf(t);
  const out: RecDraft[] = [];
  const review = await h.skill("review-finances", fin);

  const open: ScoreTask | undefined = t.tasks.filter((x) => x.pillar === "financial" && !x.done).sort((a, b) => a.minutes - b.minutes)[0];
  if (review.needsAttention && open) {
    out.push({
      kind: "log_record",
      action: `${open.title}`,
      reason: `${review.facts[0]} Recording keeps your picture accurate.`,
      evidenceIds: ["finance:today", `task:${open.id}`],
      goal: "Win the Financial pillar today",
      estimatedMinutes: open.minutes,
      priority: day.hour >= 19 ? "high" : "normal",
      confidence: 0.7,
      taskId: open.id,
    });
  }
  // Facts only. Never advice to move or invest money.
  for (const s of fin.savings) {
    if (s.savedCents >= s.targetCents || !s.targetDate) continue;
    out.push({
      kind: "info",
      action: `Savings goal "${s.name}"`,
      reason: review.facts.find((f) => f.startsWith(`${s.name}:`)) ?? `${s.name} has a target date of ${s.targetDate}.`,
      evidenceIds: [`savings:${s.id}`],
      goal: "Keep savings targets visible",
      estimatedMinutes: 0,
      priority: "low",
      confidence: 0.9,
      key: s.id,
      ttlMinutes: 12 * 60,
    });
  }
  return out;
}

export const SPECIALISTS: { id: Exclude<AgentId, "life-manager">; run: (h: RunContext) => Promise<RecDraft[]> }[] = [
  { id: "mental", run: mental },
  { id: "physical", run: physical },
  { id: "spiritual", run: spiritual },
  { id: "financial", run: financial },
];
