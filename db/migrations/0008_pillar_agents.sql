-- Pillar agents: one goal per pillar that the player chose in chat, the next
-- concrete step toward it, reminders the scheduler delivers while the game is
-- closed, and a log of every action the AI took through a tool.

-- What the player wants to achieve in one pillar and when they can work on it.
-- The goal itself is a normal row in `goals` (so it shows on the Goals panel);
-- this adds the coaching plan around it.
create table pillar_goals (
  player_id        uuid not null references players(id) on delete cascade,
  pillar           text not null check (pillar in ('mental', 'physical', 'spiritual', 'financial')),
  goal_id          uuid not null references goals(id) on delete cascade,
  -- What "finished" means, as checks the player agreed to.
  done_definition  text[] not null default '{}',
  session_minutes  int not null check (session_minutes between 5 and 240),
  -- 0 = Sunday … 6 = Saturday, Darwin time.
  days_of_week     int[] not null,
  -- 'HH:MM' in Darwin time.
  remind_at        text not null check (remind_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (player_id, pillar)
);

-- One concrete action at a time. `small_title` is the same step made smaller,
-- for tired days. A step can be proven by an in-game record (`proof_key`
-- matches a quest auto_key such as 'workout' or 'learning') or confirmed by
-- the player for work done offline.
create table goal_steps (
  id               uuid primary key default gen_random_uuid(),
  player_id        uuid not null references players(id) on delete cascade,
  pillar           text not null check (pillar in ('mental', 'physical', 'spiritual', 'financial')),
  goal_id          uuid not null references goals(id) on delete cascade,
  title            text not null check (char_length(title) between 2 and 120),
  minutes          int not null check (minutes between 5 and 240),
  small_title      text not null check (char_length(small_title) between 2 and 120),
  small_minutes    int not null check (small_minutes between 2 and 240),
  size             text not null default 'full' check (size in ('full', 'small')),
  proof_key        text,
  status           text not null default 'next' check (status in ('next', 'done', 'dropped')),
  proof            text check (proof in ('in_game', 'confirmed')),
  note             text not null default '',
  daily_quest_id   uuid references daily_quests(id) on delete set null,
  created_at       timestamptz not null default now(),
  completed_at     timestamptz,
  completed_on     date
);
create unique index goal_steps_one_next_idx on goal_steps (player_id, pillar) where status = 'next';
create index goal_steps_player_idx on goal_steps (player_id, pillar, created_at desc);
create index goal_steps_quest_idx on goal_steps (daily_quest_id);

-- Reminders the scheduler sends. 'regular' ones follow the pillar's weekly
-- schedule (at most one waiting per pillar); 'once' ones are "remind me later".
create table goal_reminders (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references players(id) on delete cascade,
  pillar      text not null check (pillar in ('mental', 'physical', 'spiritual', 'financial')),
  kind        text not null check (kind in ('regular', 'once')),
  due_at      timestamptz not null,
  status      text not null default 'scheduled' check (status in ('scheduled', 'sending', 'sent', 'skipped', 'cancelled', 'merged')),
  step_id     uuid references goal_steps(id) on delete set null,
  delivered   int not null default 0,
  sent_at     timestamptz,
  created_at  timestamptz not null default now()
);
create unique index goal_reminders_one_regular_idx on goal_reminders (player_id, pillar) where status = 'scheduled' and kind = 'regular';
create index goal_reminders_due_idx on goal_reminders (due_at) where status = 'scheduled';

-- Every tool call the AI made: what it asked for, whether the app allowed it,
-- and what actually happened. The chat shows these, not the model's words.
create table ai_actions (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references players(id) on delete cascade,
  message_id  uuid references ai_messages(id) on delete cascade,
  tool        text not null,
  input       jsonb not null,
  ok          boolean not null,
  summary     text not null,
  result      jsonb not null,
  created_at  timestamptz not null default now()
);
create index ai_actions_player_idx on ai_actions (player_id, created_at desc);
create index ai_actions_message_idx on ai_actions (message_id);

-- Each pillar specialist keeps its own conversation; null is Four Wins AI.
alter table ai_messages add column pillar text check (pillar in ('mental', 'physical', 'spiritual', 'financial'));
create index ai_messages_thread_idx on ai_messages (player_id, pillar, created_at desc);

-- The agents remember the player's skills too.
alter table ai_memories drop constraint if exists ai_memories_category_check;
alter table ai_memories add constraint ai_memories_category_check
  check (category in ('goal', 'routine', 'preference', 'career', 'fitness', 'financial', 'deadline', 'skill', 'other'));

do $$
declare t text;
begin
  foreach t in array array['pillar_goals', 'goal_steps', 'goal_reminders', 'ai_actions'] loop
    execute format('alter table %I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on %I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on %I from authenticated', t);
    end if;
  end loop;
end $$;
