import "server-only";
import type { CompanionFacts, MainGoal, TaskNote } from "@/lib/shared/lifeos/types";
import { addDays } from "@/lib/shared/time";
import type { DailyQuest } from "@/lib/shared/types";
import type { Q } from "../db";
import type { ActivityFacts } from "./activity";
import { listGoals } from "./goals";
import { today, type Ctx } from "./progress";

/** Steps you wrote yourself, and missions tied to a goal: what the task list needs to know about each. */
export interface OwnStep {
  goalId: string | null;
  own: number;
  firstStep: string;
  minutes: number | null;
}

export async function ownSteps(q: Q, playerId: string, defIds: string[]): Promise<Map<string, OwnStep>> {
  if (!defIds.length) return new Map();
  const rows = await q<{ id: string; goal_id: string | null; carry: boolean; first_step: string; est_minutes: number | null; created_at: Date }[]>`
    select id, goal_id, carry, first_step, est_minutes, created_at from quest_definitions
    where player_id = ${playerId} and id = any(${defIds}::uuid[]) and (carry or goal_id is not null)
  `;
  return new Map(rows.map((r) => [r.id, { goalId: r.goal_id, own: r.carry ? r.created_at.getTime() : 0, firstStep: r.first_step, minutes: r.est_minutes }]));
}

const HISTORY_DAYS = 30;

/** How many days each task waited on your list without being finished, since you last finished it. Rest days never count. */
async function missedDays(q: Q, playerId: string, date: string, defIds: string[]) {
  if (!defIds.length) return new Map<string, number>();
  const rows = await q<{ id: string; n: number }[]>`
    select d.quest_def_id as id, count(*)::int as n
    from daily_quests d
    where d.player_id = ${playerId} and d.quest_def_id = any(${defIds}::uuid[]) and d.status <> 'done'
      and d.local_date < ${date} and d.local_date >= ${addDays(date, -HISTORY_DAYS)}
      and d.local_date > coalesce(
        (select max(x.local_date) from daily_quests x where x.quest_def_id = d.quest_def_id and x.status = 'done'), '-infinity'::date)
      and not exists (
        select 1 from rest_days r
        where r.player_id = d.player_id and r.local_date = d.local_date and (r.scope = 'all' or r.scope = d.pillar))
    group by d.quest_def_id
  `;
  return new Map(rows.map((r) => [r.id, r.n]));
}

async function mainGoal(q: Q, playerId: string, date: string): Promise<MainGoal | null> {
  const [row] = await q`select id from goals where player_id = ${playerId} and is_primary and status = 'active'`;
  const g = row && (await listGoals(q, playerId, date)).find((x) => x.id === row.id);
  if (!g) return null;
  return {
    id: g.id,
    title: g.title,
    pillar: g.pillar,
    reason: g.reason,
    doneWhen: g.doneWhen,
    targetDate: g.targetDate ?? g.vaultDate,
    reviewDate: g.reviewDate,
    // Rounded down, so it only says 100 when the target is really reached. Unmeasured is null, never 0.
    progressPct: g.targetValue === null || g.currentValue === null ? null : Math.floor(g.progress * 100),
  };
}

/** Everything Rafa may talk about, read from your records. */
export async function companionFacts(ctx: Ctx, act: ActivityFacts, quests: DailyQuest[], own: Map<string, OwnStep>, focusMinutes: number): Promise<CompanionFacts> {
  const q = ctx.sql;
  const date = today(ctx);
  const now = ctx.now.getTime();
  const open = quests.filter((d) => d.status === "open");
  const goal = await mainGoal(q, ctx.playerId, date);
  const misses = await missedDays(q, ctx.playerId, date, open.map((d) => d.questDefId));
  const [p] = await q<{ name: string | null; rest: boolean; sleep: number | null; minutes: number | null; said_on: string | null; after: number | null }[]>`
    select p.display_name as name,
           exists (select 1 from rest_days r where r.player_id = p.id and r.local_date = ${date} and r.scope = 'all') as rest,
           w.sleep_minutes as sleep, s.available_minutes as minutes, s.available_on::text as said_on, s.available_after as after
    from players p
    left join wellbeing_checkins w on w.player_id = p.id and w.local_date = ${date}
    left join lifeos_settings s on s.player_id = p.id
    where p.id = ${ctx.playerId}
  `;
  const [stuck] = await q<{ at: Date | null }[]>`
    select max(created_at) as at from action_log where player_id = ${ctx.playerId} and local_date = ${date} and kind = 'stuck'
  `;
  const [fin] = await q<{ title: string; goal_id: string | null; at: Date }[]>`
    select task_title as title, goal_id, created_at as at from action_log
    where player_id = ${ctx.playerId} and local_date = ${date} and kind = 'finished' order by created_at desc limit 1
  `;
  const minutesAgo = (at: Date) => Math.max(0, Math.floor((now - at.getTime()) / 60_000));
  const breakEnd = Math.max(0, ...act.breaks.filter((b) => b.start <= now && b.end > now).map((b) => b.end));
  const said = p?.minutes != null && p.said_on === date;
  const tasks: Record<string, TaskNote> = {};
  for (const d of open) {
    const o = own.get(d.questDefId);
    tasks[d.id] = {
      goal: Boolean(goal && o?.goalId === goal.id),
      own: o?.own ?? 0,
      firstStep: o?.firstStep ?? "",
      words: Boolean(o && (o.own || o.goalId)),
      misses: misses.get(d.questDefId) ?? 0,
    };
  }
  return {
    name: p?.name?.trim() || null,
    goal,
    tasks,
    time: said ? { total: p.minutes!, left: Math.max(0, p.minutes! - Math.max(0, focusMinutes - (p.after ?? 0))) } : null,
    usualMinutes: p?.minutes ?? null,
    restDay: Boolean(p?.rest),
    breakLeft: breakEnd ? Math.ceil((breakEnd - now) / 60_000) : 0,
    sleepMinutes: p?.sleep ?? null,
    stuckAgo: stuck?.at ? minutesAgo(stuck.at) : null,
    finished: fin ? { title: fin.title, goal: Boolean(goal && fin.goal_id === goal.id), ago: minutesAgo(fin.at) } : null,
  };
}
