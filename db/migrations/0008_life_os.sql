-- Life OS (Phase 1): personal context, the day's chosen commitments, focus sessions.
-- Additive only: no existing table is changed.

-- What the player says about themselves. Every item has a source and a verification status.
create table context_items (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references players(id) on delete cascade,
  kind        text not null check (kind in ('identity', 'value', 'long_term_goal', 'commitment', 'preference', 'constraint', 'routine', 'situation')),
  body        text not null check (char_length(body) between 1 and 1000),
  source      text not null check (source in ('user', 'import')),
  verified    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (player_id, kind, body)
);

-- The plan for one local day: how much focus, and when the day ends.
create table day_plans (
  player_id            uuid not null references players(id) on delete cascade,
  local_date           date not null,
  focus_target_minutes int not null check (focus_target_minutes between 0 and 600),
  bedtime_minute       int not null check (bedtime_minute between 0 and 1439),
  updated_at           timestamptz not null default now(),
  primary key (player_id, local_date)
);

-- Which of today's quests are commitments, how important, and how long (an estimate).
create table day_plan_items (
  daily_quest_id  uuid primary key references daily_quests(id) on delete cascade,
  player_id       uuid not null references players(id) on delete cascade,
  local_date      date not null,
  importance      int not null check (importance between 1 and 3),
  minutes         int not null check (minutes between 1 and 480)
);
create index day_plan_items_day_idx on day_plan_items(player_id, local_date);

-- Audit trail: every time the plan changes, what it became.
create table plan_revisions (
  id          bigserial primary key,
  player_id   uuid not null references players(id) on delete cascade,
  local_date  date not null,
  snapshot    jsonb not null,
  created_at  timestamptz not null default now()
);

-- A focus timer that lives on the server, so it survives reloads and restarts.
create table focus_sessions (
  id              uuid primary key default gen_random_uuid(),
  player_id       uuid not null references players(id) on delete cascade,
  daily_quest_id  uuid references daily_quests(id) on delete set null,
  local_date      date not null,
  planned_seconds int not null check (planned_seconds between 60 and 10800),
  started_at      timestamptz not null,
  paused_at       timestamptz,
  paused_seconds  int not null default 0,
  ended_at        timestamptz,
  focused_seconds int,
  status          text not null check (status in ('running', 'paused', 'completed', 'stopped'))
);
-- The database itself guarantees one active timer per player.
create unique index focus_sessions_one_active_idx on focus_sessions(player_id) where status in ('running', 'paused');
create index focus_sessions_day_idx on focus_sessions(player_id, local_date);

alter table context_items enable row level security;
alter table day_plans enable row level security;
alter table day_plan_items enable row level security;
alter table plan_revisions enable row level security;
alter table focus_sessions enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on context_items, day_plans, day_plan_items, plan_revisions, focus_sessions from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on context_items, day_plans, day_plan_items, plan_revisions, focus_sessions from authenticated';
  end if;
end $$;
