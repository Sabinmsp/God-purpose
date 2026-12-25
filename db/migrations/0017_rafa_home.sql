-- One goal, one task, one honest answer (the Rafa home screen).
-- Additive only: no existing row is changed, and nothing here awards XP or counts as money.

-- What turns a goal into something you can act on. All optional; empty means "not said yet" and is never guessed.
alter table goals
  add column reason            text not null default '' check (char_length(reason) <= 300),            -- why it matters, in your words
  add column done_when         text not null default '' check (char_length(done_when) <= 300),         -- how you will know it is finished
  add column weekly_commitment text not null default '' check (char_length(weekly_commitment) <= 200), -- the part you control
  add column delay_cost        text not null default '' check (char_length(delay_cost) <= 300),        -- what waiting costs, when known
  add column review_date       date,
  add column is_primary        boolean not null default false;
-- The database itself guarantees one main goal per player.
create unique index goals_one_primary_idx on goals(player_id) where is_primary;

-- A step you wrote for a goal: it stays on the board until it is finished or you let it go.
alter table quest_definitions
  add column carry       boolean not null default false,
  add column first_step  text not null default '' check (char_length(first_step) <= 140),
  add column est_minutes integer check (est_minutes between 1 and 180);

-- The time you said you have. It only counts on the day you said it; later it is just a hint for the next question.
alter table lifeos_settings
  add column available_minutes integer check (available_minutes between 5 and 720),
  add column available_on      date,
  add column available_after   integer not null default 0 check (available_after >= 0); -- focus minutes already done when you said it

-- What actually happened: finished, not finished, or stuck and why. Your words, yours to correct and delete.
create table action_log (
  id               uuid primary key default gen_random_uuid(),
  player_id        uuid not null references players(id) on delete cascade,
  local_date       date not null,
  kind             text not null check (kind in ('finished', 'unfinished', 'stuck')),
  task_title       text not null default '' check (char_length(task_title) <= 200),
  daily_quest_id   uuid references daily_quests(id) on delete set null,
  quest_def_id     uuid references quest_definitions(id) on delete set null,
  goal_id          uuid references goals(id) on delete set null,
  focus_session_id uuid references focus_sessions(id) on delete set null,
  obstacle         text check (obstacle in ('start', 'too_big', 'distracted', 'low_energy', 'afraid', 'other')),
  note             text not null default '' check (char_length(note) <= 500),
  link             text not null default '' check (char_length(link) <= 500),
  created_at       timestamptz not null default now(),
  check ((kind = 'stuck') = (obstacle is not null))
);
create index action_log_player_idx on action_log(player_id, local_date desc);
create index action_log_goal_idx on action_log(goal_id) where goal_id is not null;
-- One answer per timer, even when two tabs answer at once.
create unique index action_log_session_idx on action_log(focus_session_id) where kind <> 'stuck' and focus_session_id is not null;

alter table action_log enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on action_log from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on action_log from authenticated';
  end if;
end $$;
