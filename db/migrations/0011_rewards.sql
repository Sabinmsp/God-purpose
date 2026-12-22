-- A real-life reward the player sets for themselves (a laptop, say) with a
-- ladder of smaller treats earned on the way by keeping a run of active days
-- going. Nothing here awards XP or changes progress: the run is counted from
-- the recorded missions and rest days, and "claimed" only notes that the
-- player took the treat. One reward is active at a time; older ones are kept.
create table rewards (
  id           uuid primary key default gen_random_uuid(),
  player_id    uuid not null references players(id) on delete cascade,
  title        text not null,
  start_date   date not null,
  created_at   timestamptz not null default now(),
  archived_at  timestamptz
);
create unique index rewards_one_active on rewards (player_id) where archived_at is null;

create table reward_steps (
  id          uuid primary key default gen_random_uuid(),
  reward_id   uuid not null references rewards(id) on delete cascade,
  player_id   uuid not null references players(id) on delete cascade,
  days        int  not null check (days between 1 and 365),
  label       text not null,
  claimed_at  timestamptz,
  unique (reward_id, days)
);

alter table rewards enable row level security;
alter table reward_steps enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on rewards, reward_steps from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on rewards, reward_steps from authenticated';
  end if;
end $$;
