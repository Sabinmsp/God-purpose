-- Life OS Phase 6 (contract only): a limited, revocable token for a future physical device.
-- A token can read ONE endpoint (the small device-state answer) and nothing else.
-- Only a hash is stored; the token itself is shown once, when it is created.

create table device_tokens (
  id           uuid primary key default gen_random_uuid(),
  player_id    uuid not null references players(id) on delete cascade,
  label        text not null check (char_length(label) between 1 and 40),
  token_hash   text not null unique,
  prefix       text not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index device_tokens_player_idx on device_tokens(player_id);

alter table device_tokens enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on device_tokens from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on device_tokens from authenticated';
  end if;
end $$;
