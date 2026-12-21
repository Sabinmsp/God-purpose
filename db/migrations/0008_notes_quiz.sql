-- Second brain (notes) and quiz flashcards. Nothing here awards XP: studying
-- is self-directed, and a finished quiz can be logged as a "learning" journal
-- entry by the player if they choose.
create table notes (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references players(id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 80),
  body        text not null default '' check (char_length(body) <= 4000),
  tags        text[] not null default '{}' check (cardinality(tags) <= 8),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index notes_player_idx on notes (player_id, updated_at desc);

create table flashcards (
  id           uuid primary key default gen_random_uuid(),
  player_id    uuid not null references players(id) on delete cascade,
  note_id      uuid references notes(id) on delete set null,
  front        text not null check (char_length(front) between 1 and 300),
  back         text not null check (char_length(back) between 1 and 600),
  -- Leitner box 0-4: a right answer moves it up, a wrong one back to 0.
  box          smallint not null default 0 check (box between 0 and 4),
  due_on       date not null,
  times_right  integer not null default 0,
  times_wrong  integer not null default 0,
  created_at   timestamptz not null default now()
);
create index flashcards_player_idx on flashcards (player_id, due_on);

alter table notes enable row level security;
alter table flashcards enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on notes, flashcards from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on notes, flashcards from authenticated';
  end if;
end $$;
