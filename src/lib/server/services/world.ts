import "server-only";
import type { Q } from "../db";
import { localDate, startOfLocalDay } from "@/lib/shared/time";
import type { WorldFacts } from "@/lib/shared/lifeos/world";

/** Count the real things behind the world's unlocks. Read-only. */
export async function worldFacts(q: Q, playerId: string, now: Date): Promise<WorldFacts> {
  const date = localDate(now);
  const [xp] = await q<{ n: number }[]>`
    select coalesce(sum(xp_awarded), 0)::int as n from daily_quests where player_id = ${playerId} and local_date = ${date} and status = 'done'
  `;
  const [focus] = await q<{ n: number }[]>`select count(*)::int as n from focus_sessions where player_id = ${playerId} and status = 'completed'`;
  const days = await q<{ local_date: string; pillars: string[] }[]>`
    select local_date::text, array_agg(distinct pillar) as pillars
    from daily_quests where player_id = ${playerId} and status = 'done' group by local_date
  `;
  const weekAgo = localDate(new Date(startOfLocalDay(date).getTime() - 6 * 86_400_000));
  const [money] = await q<{ saved: number; tuition_target: number | null; tuition_saved: number | null; deposit_today: boolean }[]>`
    select
      coalesce((select sum(amount_cents) from savings_ledger where player_id = ${playerId}), 0)::bigint::float8 as saved,
      (select g.target_cents from savings_goals g where g.player_id = ${playerId} and g.name ilike '%tuition%' limit 1)::float8 as tuition_target,
      (select coalesce(sum(l.amount_cents), 0) from savings_goals g left join savings_ledger l on l.goal_id = g.id
         where g.player_id = ${playerId} and g.name ilike '%tuition%')::float8 as tuition_saved,
      exists (select 1 from savings_ledger where player_id = ${playerId} and kind = 'deposit' and occurred_on = ${date}) as deposit_today
  `;
  // The goals that upgrade the world are the real vaults, each on its own (never the total of all savings).
  const vaults = await q<{ key: string; target: number; saved: number }[]>`
    select g.key, g.target_cents::float8 as target, coalesce(sum(l.amount_cents), 0)::float8 as saved
    from savings_goals g left join savings_ledger l on l.goal_id = g.id
    where g.player_id = ${playerId} and g.key in ('macbook', 'car') group by g.id
  `;
  const reached = (key: string) => vaults.some((v) => v.key === key && v.target > 0 && v.saved >= v.target);
  return {
    xpToday: xp.n,
    focusCompleted: focus.n,
    fourWinsDays: days.filter((d) => ["mental", "physical", "spiritual", "financial"].every((p) => d.pillars.includes(p))).length,
    mentalWinDays: days.filter((d) => d.pillars.includes("mental")).length,
    activeDaysLast7: days.filter((d) => d.local_date >= weekAgo && d.local_date <= date).length,
    savedCents: Math.max(0, money.saved),
    tuitionReached: money.tuition_target !== null && (money.tuition_saved ?? 0) >= money.tuition_target,
    tuitionPct: money.tuition_target && money.tuition_target > 0 ? ((money.tuition_saved ?? 0) / money.tuition_target) * 100 : null,
    depositToday: money.deposit_today,
    macbookReached: reached("macbook"),
    carReached: reached("car"),
  };
}
