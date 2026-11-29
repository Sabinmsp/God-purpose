import "server-only";
import { STEP_XP } from "@/lib/shared/coach";
import type { Pillar } from "@/lib/shared/pillars";
import { weekdayOf } from "@/lib/shared/time";
import type { Q } from "../db";

/** The quest definition that carries goal steps onto the daily board (one per pillar). */
export const GOAL_STEP_KEY = "goal_step";

export interface StepRow {
  id: string;
  pillar: Pillar;
  goal_id: string;
  title: string;
  minutes: number;
  small_title: string;
  small_minutes: number;
  size: "full" | "small";
  proof_key: string | null;
  status: "next" | "done" | "dropped";
  proof: "in_game" | "confirmed" | null;
  note: string;
  daily_quest_id: string | null;
  created_at: Date;
  completed_at: Date | null;
  completed_on: string | null;
}

export const STEP_COLUMNS = "id, pillar, goal_id, title, minutes, small_title, small_minutes, size, proof_key, status, proof, note, daily_quest_id, created_at, completed_at, completed_on";

export const boardTitle = (s: Pick<StepRow, "size" | "title" | "small_title">) => `🎯 ${s.size === "small" ? s.small_title : s.title}`;

async function stepQuestDef(q: Q, playerId: string, pillar: Pillar, goalId: string): Promise<string> {
  const [def] = await q<{ id: string }[]>`
    select id from quest_definitions
    where player_id = ${playerId} and pillar = ${pillar} and auto_key = ${GOAL_STEP_KEY} and archived_at is null
    order by created_at limit 1
  `;
  if (def) {
    await q`update quest_definitions set goal_id = ${goalId} where id = ${def.id}`;
    return def.id;
  }
  const [made] = await q<{ id: string }[]>`
    insert into quest_definitions (player_id, pillar, title, xp, auto_key, auto_only, on_board, goal_id, sort_order)
    values (${playerId}, ${pillar}, 'Goal step', ${STEP_XP.full}, ${GOAL_STEP_KEY}, false, false, ${goalId}, 5)
    returning id
  `;
  return made.id;
}

/**
 * Puts a step on the board for `date` as a normal daily quest, so finishing it
 * goes through the same rules as every other quest (XP caps, streaks, Four
 * Wins, the Story). Returns the daily quest id, or null when this pillar's
 * goal-step quest is already done that day (XP for goal steps counts once a
 * day per pillar).
 */
export async function ensureStepQuest(q: Q, playerId: string, step: StepRow, date: string): Promise<string | null> {
  const defId = await stepQuestDef(q, playerId, step.pillar, step.goal_id);
  const [row] = await q<{ id: string }[]>`
    insert into daily_quests (player_id, local_date, quest_def_id, pillar, title, xp)
    values (${playerId}, ${date}, ${defId}, ${step.pillar}, ${boardTitle(step)}, ${STEP_XP[step.size]})
    on conflict (player_id, local_date, quest_def_id) do update
      set title = excluded.title, xp = excluded.xp,
          status = case when daily_quests.status in ('skipped', 'moved') then 'open' else daily_quests.status end
      where daily_quests.status <> 'done'
    returning id
  `;
  if (!row) return null;
  await q`update goal_steps set daily_quest_id = ${row.id} where id = ${step.id}`;
  return row.id;
}

/**
 * Each scheduled day, the waiting step of every pillar goal appears on that
 * day's board (called when the state is built, like the board itself).
 */
export async function ensureTodaySteps(q: Q, playerId: string, date: string) {
  const steps = await q<(StepRow & { days_of_week: number[]; quest_date: string | null })[]>`
    select s.id, s.pillar, s.goal_id, s.title, s.minutes, s.small_title, s.small_minutes, s.size, s.proof_key, s.status,
           s.proof, s.note, s.daily_quest_id, s.created_at, s.completed_at, s.completed_on,
           g.days_of_week, dq.local_date as quest_date
    from goal_steps s
    join pillar_goals g on g.player_id = s.player_id and g.pillar = s.pillar
    left join daily_quests dq on dq.id = s.daily_quest_id
    where s.player_id = ${playerId} and s.status = 'next'
  `;
  for (const s of steps) {
    if (s.quest_date === date) continue;
    if (!s.days_of_week.includes(weekdayOf(date))) continue;
    await ensureStepQuest(q, playerId, s, date);
  }
}
