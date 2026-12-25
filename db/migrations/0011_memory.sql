-- Life OS Phase 4: memory, daily reviews and feedback.
-- Profile memory is context_items (already exists). Working memory is derived from today's state
-- and never stored. This migration adds the layers that persist: episodic, semantic, procedural.

create table memories (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references players(id) on delete cascade,
  layer       text not null check (layer in ('episodic', 'semantic', 'procedural')),
  body        text not null check (char_length(body) between 3 and 600),
  -- user: you wrote or corrected it. review: from a daily review. pattern: found in your history.
  source      text not null check (source in ('user', 'review', 'pattern')),
  -- candidate = suggested and waiting for you. Only 'active' memories are ever shown to an agent.
  status      text not null default 'active' check (status in ('candidate', 'active', 'rejected')),
  evidence    jsonb not null default '[]'::jsonb,   -- dates or record ids this memory is based on
  use_count   integer not null default 0,
  last_used_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (player_id, layer, body)
);
create index memories_idx on memories(player_id, status, layer);

create table daily_reviews (
  player_id        uuid not null references players(id) on delete cascade,
  local_date       date not null,
  score            integer,
  provisional      boolean not null default true,
  score_parts      jsonb not null default '[]'::jsonb,
  accomplishments  jsonb not null default '[]'::jsonb,
  remaining        jsonb not null default '[]'::jsonb,
  time_allocation  jsonb not null default '{}'::jsonb,
  observations     jsonb not null default '[]'::jsonb,   -- each one labelled fact or interpretation
  suggestions      jsonb not null default '[]'::jsonb,
  reflection       text not null default '',
  reflection_source text not null default 'rules' check (reflection_source in ('rules', 'model')),
  tasks_done       integer not null default 0,
  tasks_planned    integer not null default 0,
  focus_minutes    integer not null default 0,
  distraction_minutes integer,                           -- null = not measured
  done_hours       jsonb not null default '[]'::jsonb,   -- local hours at which tasks were finished
  finalised        boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (player_id, local_date)
);

create table user_feedback (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references players(id) on delete cascade,
  target_type text not null check (target_type in ('recommendation', 'review', 'memory')),
  target_id   text not null,
  rating      text not null check (rating in ('helpful', 'not_helpful')),
  note        text not null default '' check (char_length(note) <= 300),
  created_at  timestamptz not null default now()
);
create index user_feedback_idx on user_feedback(player_id, created_at desc);

alter table memories enable row level security;
alter table daily_reviews enable row level security;
alter table user_feedback enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on memories, daily_reviews, user_feedback from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on memories, daily_reviews, user_feedback from authenticated';
  end if;
end $$;
