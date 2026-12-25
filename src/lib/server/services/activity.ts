import "server-only";
import {
  classify,
  inactiveRows,
  STALE_AFTER_MIN,
  MIN_TRACKED_MINUTES,
  summarise,
  toMinuteRows,
  type ActivitySummary,
  type Category,
  type MinuteRow,
  type Span,
  type StoredCategory,
  type UserRule,
} from "@/lib/shared/lifeos/activity";
import { detectDistraction, type RecoveryInput, type RecoveryResult } from "@/lib/shared/lifeos/recovery";
import { DEFAULT_SETTINGS, type LifeSettings, type SettingsPatch } from "@/lib/shared/lifeos/settings";
import { localClock, localDate, startOfLocalDay } from "@/lib/shared/time";
import type { Q } from "../db";
import { conflict, notFound } from "../errors";
import { ActivityUnavailable, fetchActivity, type Fetched } from "../lifeos/activitywatch";
import { today, type Ctx } from "./progress";

const MINUTE = 60_000;

// ── Settings ────────────────────────────────────────────────────────────────

export async function getSettings(q: Q, playerId: string): Promise<LifeSettings> {
  const [r] = await q`
    select tracking_enabled, distraction_budget_min, nudge_threshold_min, nudge_cooldown_min,
           quiet_start_minute, quiet_end_minute, snooze_until, score_weights, work_goal_minutes, weekly_saving_cents
    from lifeos_settings where player_id = ${playerId}
  `;
  if (!r) return DEFAULT_SETTINGS;
  return {
    trackingEnabled: r.tracking_enabled,
    distractionBudgetMinutes: r.distraction_budget_min,
    nudgeThresholdMinutes: r.nudge_threshold_min,
    nudgeCooldownMinutes: r.nudge_cooldown_min,
    quietStartMinute: r.quiet_start_minute,
    quietEndMinute: r.quiet_end_minute,
    snoozeUntil: r.snooze_until ? new Date(r.snooze_until).toISOString() : null,
    scoreWeights: r.score_weights ?? null,
    workGoalMinutes: r.work_goal_minutes,
    weeklySavingCents: r.weekly_saving_cents,
  };
}

export async function updateSettings(ctx: Ctx, patch: SettingsPatch) {
  const cur = await getSettings(ctx.sql, ctx.playerId);
  const n = { ...cur, ...patch };
  await ctx.sql`
    insert into lifeos_settings (player_id, tracking_enabled, distraction_budget_min, nudge_threshold_min, nudge_cooldown_min,
                                 quiet_start_minute, quiet_end_minute, snooze_until, score_weights, work_goal_minutes, weekly_saving_cents, updated_at)
    values (${ctx.playerId}, ${n.trackingEnabled}, ${n.distractionBudgetMinutes}, ${n.nudgeThresholdMinutes}, ${n.nudgeCooldownMinutes},
            ${n.quietStartMinute}, ${n.quietEndMinute}, ${n.snoozeUntil}, ${n.scoreWeights ? ctx.sql.json(n.scoreWeights) : null}, ${n.workGoalMinutes}, ${n.weeklySavingCents}, ${ctx.now})
    on conflict (player_id) do update set
      tracking_enabled = excluded.tracking_enabled, distraction_budget_min = excluded.distraction_budget_min,
      nudge_threshold_min = excluded.nudge_threshold_min, nudge_cooldown_min = excluded.nudge_cooldown_min,
      quiet_start_minute = excluded.quiet_start_minute, quiet_end_minute = excluded.quiet_end_minute,
      snooze_until = excluded.snooze_until, score_weights = excluded.score_weights, work_goal_minutes = excluded.work_goal_minutes,
      weekly_saving_cents = excluded.weekly_saving_cents, updated_at = excluded.updated_at
  `;
}

export async function snooze(ctx: Ctx, minutes: number) {
  const until = new Date(ctx.now.getTime() + minutes * MINUTE).toISOString();
  await updateSettings(ctx, {});
  await ctx.sql`update lifeos_settings set snooze_until = ${until}, updated_at = ${ctx.now} where player_id = ${ctx.playerId}`;
}

// ── Corrections ─────────────────────────────────────────────────────────────

export async function listRules(q: Q, playerId: string) {
  return q<{ id: string; matchType: "app" | "site"; value: string; category: Category }[]>`
    select id, match_type as "matchType", value, category from activity_rules where player_id = ${playerId} order by created_at
  `;
}

export async function addRule(ctx: Ctx, input: UserRule) {
  const [{ n }] = await ctx.sql<{ n: number }[]>`select count(*)::int as n from activity_rules where player_id = ${ctx.playerId}`;
  if (n >= 200) throw conflict("That's a lot of rules. Delete some first.");
  await ctx.sql`
    insert into activity_rules (player_id, match_type, value, category)
    values (${ctx.playerId}, ${input.matchType}, ${input.value.toLowerCase()}, ${input.category})
    on conflict (player_id, match_type, value) do update set category = excluded.category
  `;
}

export async function deleteRule(ctx: Ctx, id: string) {
  const rows = await ctx.sql`delete from activity_rules where id = ${id} and player_id = ${ctx.playerId} returning id`;
  if (!rows.length) throw notFound("Rule not found");
}

// ── Reading stored minutes ──────────────────────────────────────────────────

export async function readRows(q: Q, playerId: string, from: Date, to: Date): Promise<MinuteRow[]> {
  const rows = await q<{ minute_start: Date; category: StoredCategory; label: string; seconds: number }[]>`
    select minute_start, category, label, seconds from activity_minutes
    where player_id = ${playerId} and minute_start >= ${from} and minute_start < ${to}
    order by minute_start
  `;
  return rows.map((r) => ({ minuteStart: r.minute_start.getTime(), category: r.category, label: r.label, seconds: r.seconds }));
}

export async function readBreaks(q: Q, playerId: string, from: Date, to: Date): Promise<Span[]> {
  const rows = await q<{ starts_at: Date; ends_at: Date }[]>`
    select starts_at, ends_at from planned_breaks where player_id = ${playerId} and ends_at > ${from} and starts_at < ${to}
  `;
  return rows.map((r) => ({ start: r.starts_at.getTime(), end: r.ends_at.getTime() }));
}

// ── Syncing from ActivityWatch ──────────────────────────────────────────────

export type SyncResult = { status: "ok"; minutes: number } | { status: "paused" } | { status: "unavailable"; error: string } | { status: "recent" };

/** Throttle so two open tabs don't hammer ActivityWatch. */
const MIN_SYNC_GAP_MS = 45_000;

export async function syncActivity(
  ctx: Ctx,
  opts: { force?: boolean; fetcher?: (range: { start: Date; end: Date }) => Promise<Fetched> } = {},
): Promise<SyncResult> {
  const settings = await getSettings(ctx.sql, ctx.playerId);
  if (!settings.trackingEnabled) return { status: "paused" };
  const [state] = await ctx.sql<{ last_sync_at: Date | null; last_success_at: Date | null }[]>`
    select last_sync_at, last_success_at from activity_state where player_id = ${ctx.playerId}
  `;
  if (!opts.force && state?.last_sync_at && ctx.now.getTime() - state.last_sync_at.getTime() < MIN_SYNC_GAP_MS) return { status: "recent" };

  const date = today(ctx);
  let start = startOfLocalDay(date);
  // After a gap (computer off, dashboard closed) catch up the days in between, up to a week.
  if (state?.last_success_at) {
    const last = startOfLocalDay(localDate(state.last_success_at));
    if (last < start && start.getTime() - last.getTime() <= 7 * 86_400_000) start = last;
  }

  try {
    const fetched = await (opts.fetcher ?? fetchActivity)({ start, end: ctx.now });
    const userRules = await listRules(ctx.sql, ctx.playerId);
    const rows = [
      ...toMinuteRows(fetched.windows, (iv) => classify(iv, userRules)),
      ...inactiveRows(fetched.afk.map((a) => ({ start: Math.max(a.start, start.getTime()), end: Math.min(a.end, ctx.now.getTime()) }))),
    ].filter((r) => r.minuteStart >= start.getTime() && r.minuteStart <= ctx.now.getTime());

    await ctx.sql.begin(async (tx) => {
      await tx`delete from activity_minutes where player_id = ${ctx.playerId} and minute_start >= ${start}`;
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500).map((r) => ({
          player_id: ctx.playerId,
          minute_start: new Date(r.minuteStart),
          local_date: localDate(new Date(r.minuteStart)),
          category: r.category,
          label: r.label,
          seconds: r.seconds,
        }));
        await tx`insert into activity_minutes ${tx(chunk)} on conflict do nothing`;
      }
      await tx`
        insert into activity_state (player_id, last_sync_at, last_success_at, last_error, sources)
        values (${ctx.playerId}, ${ctx.now}, ${ctx.now}, null, ${tx.json(fetched.sources)})
        on conflict (player_id) do update set last_sync_at = excluded.last_sync_at, last_success_at = excluded.last_success_at,
          last_error = null, sources = excluded.sources
      `;
    });
    return { status: "ok", minutes: rows.length };
  } catch (err) {
    const error = err instanceof ActivityUnavailable ? err.message : "Could not read activity data.";
    if (!(err instanceof ActivityUnavailable)) console.error("[activity] sync failed", err);
    await ctx.sql`
      insert into activity_state (player_id, last_sync_at, last_error) values (${ctx.playerId}, ${ctx.now}, ${error})
      on conflict (player_id) do update set last_sync_at = excluded.last_sync_at, last_error = excluded.last_error
    `;
    return { status: "unavailable", error };
  }
}

// ── Facts for the dashboard ─────────────────────────────────────────────────

export interface ActivityFacts {
  settings: LifeSettings;
  enabled: boolean;
  /** Synced recently enough to describe the present. */
  fresh: boolean;
  lastSuccessAt: number | null;
  error: string | null;
  sources: { window?: boolean; afk?: boolean; web?: boolean };
  summary: ActivitySummary;
  rows: MinuteRow[];
  breaks: Span[];
  recovery: RecoveryResult;
  recoveryInput: RecoveryInput;
  /** null = not measurable today, so the score stays provisional. */
  balance: { distractionMinutes: number; budgetMinutes: number } | null;
  pending: PendingIntervention | null;
  /** Reminders created today (including a pending one). Rotates the wording. */
  nudgesToday: number;
  /** When you last came back after a reminder (resumed, or recovered by yourself). */
  lastReturnAt: number | null;
}

export interface PendingIntervention {
  id: string;
  message: string;
  distractedMinutes: number;
  label: string | null;
  taskTitle: string | null;
  createdAt: string;
}

export async function activityFacts(ctx: Ctx): Promise<ActivityFacts> {
  const q = ctx.sql;
  const date = today(ctx);
  const dayStart = startOfLocalDay(date);
  const settings = await getSettings(q, ctx.playerId);
  const [state] = await q<{ last_success_at: Date | null; last_error: string | null; sources: ActivityFacts["sources"] }[]>`
    select last_success_at, last_error, sources from activity_state where player_id = ${ctx.playerId}
  `;
  const rows = await readRows(q, ctx.playerId, dayStart, new Date(dayStart.getTime() + 86_400_000));
  const breaks = await readBreaks(q, ctx.playerId, dayStart, new Date(dayStart.getTime() + 86_400_000));
  const summary = summarise(rows, breaks);
  const lastSuccess = state?.last_success_at?.getTime() ?? null;
  const fresh = lastSuccess !== null && ctx.now.getTime() - lastSuccess <= STALE_AFTER_MIN * MINUTE;

  const [focus] = await q<{ id: string; status: "running" | "paused"; started_at: Date; title: string | null }[]>`
    select f.id, f.status, f.started_at, d.title
    from focus_sessions f left join daily_quests d on d.id = f.daily_quest_id
    where f.player_id = ${ctx.playerId} and f.status in ('running', 'paused')
  `;
  const [nudge] = await q<{ at: Date | null }[]>`select max(created_at) as at from intervention_events where player_id = ${ctx.playerId}`;
  const clock = localClock(ctx.now);
  const recoveryInput: RecoveryInput = {
    now: ctx.now.getTime(),
    localMinute: clock.hour * 60 + clock.minute,
    settings: {
      trackingEnabled: settings.trackingEnabled,
      thresholdMinutes: settings.nudgeThresholdMinutes,
      cooldownMinutes: settings.nudgeCooldownMinutes,
      quietStartMinute: settings.quietStartMinute,
      quietEndMinute: settings.quietEndMinute,
      snoozeUntil: settings.snoozeUntil ? Date.parse(settings.snoozeUntil) : null,
    },
    focus: focus ? { status: focus.status, startedAt: focus.started_at.getTime(), taskTitle: focus.title } : null,
    rows: rows.filter((r) => r.minuteStart >= ctx.now.getTime() - 30 * MINUTE),
    breaks,
    lastNudgeAt: nudge?.at ? nudge.at.getTime() : null,
    lastSyncAt: lastSuccess,
  };
  const recovery = detectDistraction(recoveryInput);

  const [p] = await q<{ id: string; message: string; distracted_min: number; label: string | null; task_title: string | null; created_at: Date }[]>`
    select id, message, distracted_min, label, task_title, created_at from intervention_events
    where player_id = ${ctx.playerId} and status = 'pending' order by created_at desc limit 1
  `;

  const [hist] = await q<{ n: number; back: Date | null }[]>`
    select (count(*) filter (where created_at >= ${dayStart}))::int as n,
           max(responded_at) filter (where status in ('resumed', 'recovered')) as back
    from intervention_events where player_id = ${ctx.playerId}
  `;

  const measured = settings.trackingEnabled && fresh && summary.trackedMinutes >= MIN_TRACKED_MINUTES;
  return {
    nudgesToday: hist?.n ?? 0,
    lastReturnAt: hist?.back ? hist.back.getTime() : null,
    settings,
    enabled: settings.trackingEnabled,
    fresh,
    lastSuccessAt: lastSuccess,
    error: state?.last_error ?? null,
    sources: state?.sources ?? {},
    summary,
    rows,
    breaks,
    recovery,
    recoveryInput,
    balance: measured ? { distractionMinutes: summary.distractionMinutes, budgetMinutes: settings.distractionBudgetMinutes } : null,
    pending: p ? { id: p.id, message: p.message, distractedMinutes: p.distracted_min, label: p.label, taskTitle: p.task_title, createdAt: p.created_at.toISOString() } : null,
  };
}

/** Sync, then decide whether to nudge, tidy old nudges, and return the facts. */
export async function tickActivity(ctx: Ctx, opts: Parameters<typeof syncActivity>[1] = {}) {
  const sync = await syncActivity(ctx, opts);
  const outcome = await ctx.sql.begin(async (tx) => {
    await tx`select id from players where id = ${ctx.playerId} for update`;
    const facts = await activityFacts({ ...ctx, sql: tx as never });
    const t = tx as unknown as Q;
    // Old or irrelevant nudges close themselves.
    await t`
      update intervention_events set status = 'expired', responded_at = ${ctx.now}
      where player_id = ${ctx.playerId} and status = 'pending' and created_at < ${new Date(ctx.now.getTime() - 30 * MINUTE)}
    `;
    if (facts.pending && !facts.recovery.distractedNow && facts.fresh) {
      // You went back to work by yourself. Nothing to nag about.
      await t`update intervention_events set status = 'recovered', responded_at = ${ctx.now} where id = ${facts.pending.id}`;
    }
    if (facts.recovery.nudge && !facts.pending) {
      const [f] = await t<{ id: string; title: string | null }[]>`
        select f.id, d.title from focus_sessions f left join daily_quests d on d.id = f.daily_quest_id
        where f.player_id = ${ctx.playerId} and f.status = 'running'
      `;
      await t`
        insert into intervention_events (player_id, kind, focus_session_id, task_title, label, distracted_min, message, created_at)
        values (${ctx.playerId}, 'focus_recovery', ${f?.id ?? null}, ${f?.title ?? null}, ${facts.recovery.label},
                ${facts.recovery.distractedMinutes}, ${facts.recovery.message}, ${ctx.now})
      `;
    }
    return true;
  });
  void outcome;
  return { sync, facts: await activityFacts(ctx) };
}

export async function respondToIntervention(ctx: Ctx, id: string, action: "resume" | "break" | "change" | "dismiss", breakMinutes = 10) {
  await ctx.sql.begin(async (tx) => {
    const status = { resume: "resumed", break: "break", change: "changed", dismiss: "dismissed" }[action];
    const rows = await tx`
      update intervention_events set status = ${status}, responded_at = ${ctx.now}
      where id = ${id} and player_id = ${ctx.playerId} and status = 'pending' returning id
    `;
    if (!rows.length) throw notFound("That reminder is no longer open");
    if (action === "break") {
      await tx`
        insert into planned_breaks (player_id, starts_at, ends_at)
        values (${ctx.playerId}, ${ctx.now}, ${new Date(ctx.now.getTime() + breakMinutes * MINUTE)})
      `;
    }
  });
}

export async function startBreak(ctx: Ctx, minutes: number) {
  await ctx.sql`
    insert into planned_breaks (player_id, starts_at, ends_at) values (${ctx.playerId}, ${ctx.now}, ${new Date(ctx.now.getTime() + minutes * MINUTE)})
  `;
}

export async function deleteActivityData(ctx: Ctx, scope: "today" | "all") {
  if (scope === "today") {
    await ctx.sql`delete from activity_minutes where player_id = ${ctx.playerId} and local_date = ${today(ctx)}`;
    return;
  }
  await ctx.sql.begin(async (tx) => {
    await tx`delete from activity_minutes where player_id = ${ctx.playerId}`;
    await tx`delete from activity_state where player_id = ${ctx.playerId}`;
    await tx`delete from intervention_events where player_id = ${ctx.playerId}`;
    await tx`delete from planned_breaks where player_id = ${ctx.playerId}`;
  });
}

/** Hour-by-hour minutes per category, for the timeline. */
export function hourlyTimeline(rows: MinuteRow[]) {
  const bins = new Map<number, Partial<Record<StoredCategory, number>>>();
  for (const r of rows) {
    if (r.category === "inactive") continue;
    const hour = Math.floor(r.minuteStart / 3_600_000) * 3_600_000;
    const b = bins.get(hour) ?? {};
    b[r.category] = (b[r.category] ?? 0) + r.seconds / 60;
    bins.set(hour, b);
  }
  return [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([start, minutes]) => ({
    start: new Date(start).toISOString(),
    minutes: Object.fromEntries(Object.entries(minutes).map(([k, v]) => [k, Math.round(v as number)])),
  }));
}
