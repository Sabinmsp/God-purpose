import "server-only";
import type { Q } from "../db";

/** Full JSON backup of the player's records. Credentials and sessions are never included. */
export async function exportPlayerData(q: Q, playerId: string) {
  const tables = [
    "goals",
    "quest_definitions",
    "daily_quests",
    "xp_transactions",
    "rest_days",
    "achievements",
    "unlocks",
    "journal_entries",
    "workouts",
    "workout_sets",
    "body_measurements",
    "finance_entries",
    "savings_goals",
    "savings_ledger",
    "campaigns",
    "ai_memories",
    "ai_messages",
    "ai_proposals",
    "wellbeing_checkins",
    "notes",
    "flashcards",
    "nudges",
    "rewards",
    "reward_steps",
    "context_items",
    "memories",
    "daily_reviews",
    "user_feedback",
    "day_plans",
    "day_plan_items",
    "plan_revisions",
    "focus_sessions",
    "action_log",
    "lifeos_settings",
    "activity_minutes",
    "activity_state",
    "activity_rules",
    "planned_breaks",
    "intervention_events",
    "harness_events",
    "agent_runs",
    "agent_recommendations",
    "skill_executions",
    "tool_calls",
  ] as const;
  const [player] = await q`
    select id, display_name, character_class, starting_age, created_at, pos_scene, pos_x, pos_y, facing, equipped, settings
    from players where id = ${playerId}
  `;
  const data: Record<string, unknown> = { player };
  for (const table of tables) {
    data[table] = await q`select * from ${q(table)} where player_id = ${playerId}`;
  }
  return { app: "four-wins", version: 1, exportedAt: new Date().toISOString(), data };
}
