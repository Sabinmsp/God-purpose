-- Life OS Phase 2: computer activity (derived minutes only), settings, corrections, nudges.
-- Raw window titles and URLs are never stored: they are read from ActivityWatch in memory,
-- classified, and only (minute, category, app-or-website) totals are kept.

create table lifeos_settings (
  player_id               uuid primary key references players(id) on delete cascade,
  tracking_enabled        boolean not null default false,
  distraction_budget_min  integer not null default 60 check (distraction_budget_min between 0 and 1440),
  nudge_threshold_min     integer not null default 3 check (nudge_threshold_min between 1 and 60),
  nudge_cooldown_min      integer not null default 15 check (nudge_cooldown_min between 1 and 240),
  quiet_start_minute      integer not null default 1350 check (quiet_start_minute between 0 and 1439),
  quiet_end_minute        integer not null default 420 check (quiet_end_minute between 0 and 1439),
  snooze_until            timestamptz,
  score_weights           jsonb,
  updated_at              timestamptz not null default now()
);

create table activity_minutes (
  player_id    uuid not null references players(id) on delete cascade,
  minute_start timestamptz not null,
  local_date   date not null,
  category     text not null check (category in
                 ('learning', 'building', 'employment', 'career', 'admin', 'personal', 'entertainment', 'distraction', 'unknown', 'inactive')),
  label        text not null check (char_length(label) between 1 and 80),
  seconds      integer not null check (seconds between 1 and 60),
  primary key (player_id, minute_start, category, label)
);
create index activity_minutes_day_idx on activity_minutes(player_id, local_date, minute_start);

create table activity_state (
  player_id        uuid primary key references players(id) on delete cascade,
  last_sync_at     timestamptz,
  last_success_at  timestamptz,
  last_error       text,
  sources          jsonb not null default '{}'::jsonb
);

-- Your corrections. They win over the built-in rules.
create table activity_rules (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references players(id) on delete cascade,
  match_type  text not null check (match_type in ('app', 'site')),
  value       text not null check (char_length(value) between 1 and 80),
  category    text not null check (category in
                ('learning', 'building', 'employment', 'career', 'admin', 'personal', 'entertainment', 'distraction', 'unknown')),
  created_at  timestamptz not null default now(),
  unique (player_id, match_type, value)
);

create table planned_breaks (
  id         uuid primary key default gen_random_uuid(),
  player_id  uuid not null references players(id) on delete cascade,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null check (ends_at > starts_at),
  created_at timestamptz not null default now()
);
create index planned_breaks_idx on planned_breaks(player_id, starts_at);

create table intervention_events (
  id               uuid primary key default gen_random_uuid(),
  player_id        uuid not null references players(id) on delete cascade,
  kind             text not null check (kind = 'focus_recovery'),
  focus_session_id uuid references focus_sessions(id) on delete set null,
  task_title       text,
  label            text,
  distracted_min   integer not null,
  message          text not null,
  status           text not null default 'pending'
                   check (status in ('pending', 'resumed', 'break', 'changed', 'dismissed', 'recovered', 'expired')),
  created_at       timestamptz not null default now(),
  responded_at     timestamptz
);
create index intervention_events_idx on intervention_events(player_id, created_at desc);

alter table lifeos_settings enable row level security;
alter table activity_minutes enable row level security;
alter table activity_state enable row level security;
alter table activity_rules enable row level security;
alter table planned_breaks enable row level security;
alter table intervention_events enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on lifeos_settings, activity_minutes, activity_state, activity_rules, planned_breaks, intervention_events from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on lifeos_settings, activity_minutes, activity_state, activity_rules, planned_breaks, intervention_events from authenticated';
  end if;
end $$;
