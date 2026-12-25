# Data model

Migrations `0008` to `0012`. Every table has `player_id`, cascades when the account is deleted, has row-level security on, and no access for the public roles.

```mermaid
erDiagram
  players ||--o{ context_items : has
  players ||--o{ day_plans : has
  day_plans ||--o{ day_plan_items : lists
  daily_quests ||--o| day_plan_items : "is planned as"
  players ||--o{ focus_sessions : runs
  players ||--|| lifeos_settings : configures
  players ||--o{ activity_minutes : "minute totals"
  players ||--o{ planned_breaks : takes
  players ||--o{ intervention_events : "nudges"
  players ||--o{ harness_events : "things that happened"
  agent_runs ||--o{ skill_executions : used
  agent_runs ||--o{ tool_calls : made
  agent_runs ||--o{ agent_recommendations : produced
  players ||--o{ memories : remembers
  players ||--o{ daily_reviews : reviews
  players ||--o{ user_feedback : rates
  players ||--o{ device_tokens : "future devices"
```

| Table | Holds | Notes |
|---|---|---|
| `context_items` (0008) | Identity, values, goals, commitments, constraints | Imported = unconfirmed; only confirmed items ever reach an agent |
| `day_plans`, `day_plan_items`, `plan_revisions` | Focus target, bedtime, chosen tasks, every saved version | Revisions are the audit trail of plan changes |
| `focus_sessions` | Timestamps, paused seconds, status, `not_yet_at` (you answered "not yet" to "Done?") | Unique index: one running/paused session per player |
| `lifeos_settings` (0009) | Tracking on/off (default **off**), budget, nudge timing, quiet hours, snooze, custom weights | |
| `activity_minutes` | (minute, category, label, seconds) | **No title or URL column.** The label is an app name or a domain |
| `activity_state`, `activity_rules` | Last sync; your corrections | Your rules beat the built-in ones |
| `planned_breaks`, `intervention_events` | Breaks you took; nudges and how you answered | |
| `harness_events` (0010) | One row per real event, unique key | Idempotency: the same event can never run twice |
| `agent_runs` | Status, mode (rules/model), steps, evidence read, tokens, cost, decisions | Unique per (agent, trigger) so re-running is safe |
| `agent_recommendations` | Action, reason, evidence ids, goal, minutes, priority, confidence, status, expiry | pending / accepted / dismissed / expired / superseded / deferred |
| `skill_executions`, `tool_calls` | Every skill and tool use, including blocked attempts | |
| `memories` (0011) | Episodic, semantic, procedural lines | `candidate` until you approve; only `active` reaches an agent |
| `daily_reviews` | The day's facts, observations (fact / interpretation), suggestions, reflection | |
| `user_feedback` | helpful / not helpful on suggestions, reviews, memories | |
| `action_log` (0017) | What you finished, did not finish, or were stuck on, in your words | One answer per timer; yours to correct and delete |
| `goals` (0017 columns) | `reason`, `done_when`, `weekly_commitment`, `delay_cost`, `review_date`, `is_primary` | Unique index: one main goal per player |
| `device_tokens` (0012) | Hash of a revocable token for one future device | The token itself is never stored |

Memory layers: **profile** = confirmed `context_items`. **Working** = today's state, read live, never stored. **Episodic / semantic / procedural** = `memories`.

All of it is in the export (`/api/export`) except token hashes.
