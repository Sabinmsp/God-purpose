-- Life OS Phase 3: the agent harness. Every run, recommendation, skill and tool call is recorded.

create table harness_events (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references players(id) on delete cascade,
  key         text not null,          -- idempotency: the same real-world event is only ever recorded once
  type        text not null,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  processed_at timestamptz,
  unique (player_id, key)
);

create table agent_runs (
  id            uuid primary key default gen_random_uuid(),
  player_id     uuid not null references players(id) on delete cascade,
  agent_id      text not null check (agent_id in ('life-manager', 'mental', 'physical', 'spiritual', 'financial')),
  trigger_type  text not null,
  trigger_key   text not null,
  status        text not null check (status in ('running', 'succeeded', 'degraded', 'failed')),
  mode          text not null default 'deterministic' check (mode in ('deterministic', 'llm')),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  steps         integer not null default 0,
  evidence      jsonb not null default '[]'::jsonb,
  decisions     jsonb not null default '{}'::jsonb,   -- what the Life Manager dropped, deferred or settled, and why
  model         text,
  tokens_in     integer not null default 0,
  tokens_out    integer not null default 0,
  cost_micros   bigint not null default 0,
  retries       integer not null default 0,
  error         text,
  unique (player_id, agent_id, trigger_key)
);
create index agent_runs_idx on agent_runs(player_id, started_at desc);

create table agent_recommendations (
  id                    uuid primary key default gen_random_uuid(),
  player_id             uuid not null references players(id) on delete cascade,
  run_id                uuid references agent_runs(id) on delete set null,
  agent_id              text not null,
  rec_key               text not null,
  kind                  text not null,
  action                text not null,
  reason                text not null,
  evidence_ids          jsonb not null,
  goal                  text not null,
  estimated_minutes     integer not null,
  priority              text not null check (priority in ('low', 'normal', 'high')),
  confidence            real not null check (confidence between 0 and 1),
  requires_confirmation boolean not null,
  task_id               uuid,
  payload               jsonb,
  rank                  integer not null default 0,
  status                text not null default 'pending'
                        check (status in ('pending', 'accepted', 'dismissed', 'expired', 'superseded', 'deferred')),
  defer_reason          text,
  expires_at            timestamptz not null,
  created_at            timestamptz not null default now(),
  resolved_at           timestamptz,
  unique (player_id, rec_key)
);
create index agent_recs_idx on agent_recommendations(player_id, status, created_at desc);

create table skill_executions (
  id          uuid primary key default gen_random_uuid(),
  run_id      uuid not null references agent_runs(id) on delete cascade,
  player_id   uuid not null references players(id) on delete cascade,
  skill       text not null,
  ok          boolean not null,
  denied      boolean not null default false,
  ms          integer not null default 0,
  summary     text,
  error       text,
  created_at  timestamptz not null default now()
);

create table tool_calls (
  id          uuid primary key default gen_random_uuid(),
  run_id      uuid not null references agent_runs(id) on delete cascade,
  player_id   uuid not null references players(id) on delete cascade,
  tool        text not null,
  args        jsonb not null default '{}'::jsonb,
  ok          boolean not null,
  denied      boolean not null default false,
  ms          integer not null default 0,
  error       text,
  created_at  timestamptz not null default now()
);

alter table harness_events enable row level security;
alter table agent_runs enable row level security;
alter table agent_recommendations enable row level security;
alter table skill_executions enable row level security;
alter table tool_calls enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on harness_events, agent_runs, agent_recommendations, skill_executions, tool_calls from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on harness_events, agent_runs, agent_recommendations, skill_executions, tool_calls from authenticated';
  end if;
end $$;
