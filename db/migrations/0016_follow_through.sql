-- Follow-through: the daily income action, promise memory and "I'm stuck".

-- People you could earn from, and how far along each one is. Only you see the name: it never goes to the board.
-- Moving to "paid" records nothing in Money: you add a payment there yourself.
create table opportunities (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references players(id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 80),
  stage       text not null check (stage in ('identified', 'contacted', 'interested', 'demo', 'proposal', 'accepted', 'paid', 'closed')),
  created_at  timestamptz not null,
  updated_at  timestamptz not null
);
create index opportunities_player_idx on opportunities(player_id, updated_at desc);

-- The one thing you promised to do. It stays open across days (and board restarts) until you finish or drop it.
-- reason: what you said is stopping you, after it has been carried over a few days.
create table promises (
  id              uuid primary key default gen_random_uuid(),
  player_id       uuid not null references players(id) on delete cascade,
  opportunity_id  uuid references opportunities(id) on delete set null,
  title           text not null check (char_length(title) between 2 and 80),
  why             text not null default '' check (char_length(why) <= 200),
  done_when       text not null default '' check (char_length(done_when) <= 200),
  for_date        date not null,
  at_minute       int check (at_minute between 0 and 1439),
  minutes         int not null check (minutes between 5 and 180),
  pillar          text not null default 'financial' check (pillar in ('mental', 'physical', 'spiritual', 'financial')),
  status          text not null default 'open' check (status in ('open', 'done', 'dropped')),
  reason          text check (reason in ('too_hard', 'too_big', 'no_time', 'low_energy', 'fear', 'unclear', 'not_important')),
  created_at      timestamptz not null,
  closed_at       timestamptz
);
-- One promise at a time: one meaningful commitment.
create unique index promises_one_open_idx on promises(player_id) where status = 'open';

-- Which tasks belong to a promise: its own task on each day it is carried, or a smaller step from "I'm stuck".
-- A step is a task of its own, so finishing it never finishes the bigger one.
create table follow_tasks (
  daily_quest_id   uuid primary key references daily_quests(id) on delete cascade,
  player_id        uuid not null references players(id) on delete cascade,
  kind             text not null check (kind in ('promise', 'step')),
  promise_id       uuid references promises(id) on delete cascade,
  parent_quest_id  uuid references daily_quests(id) on delete set null,
  local_date       date not null,
  created_at       timestamptz not null,
  check (kind = 'step' or promise_id is not null)
);
create unique index follow_tasks_promise_day_idx on follow_tasks(promise_id, local_date) where kind = 'promise';
create index follow_tasks_player_idx on follow_tasks(player_id, local_date);

alter table opportunities enable row level security;
alter table promises enable row level security;
alter table follow_tasks enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on opportunities, promises, follow_tasks from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on opportunities, promises, follow_tasks from authenticated';
  end if;
end $$;
