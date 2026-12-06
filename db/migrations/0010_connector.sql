-- A personal connector link lets the player's own Claude (claude.ai custom
-- connector, MCP) read their records. Only a hash of the secret is stored; the
-- player can replace or revoke it at any time.
create table connector_tokens (
  player_id     uuid primary key references players(id) on delete cascade,
  token_hash    text not null unique,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);

alter table connector_tokens enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on connector_tokens from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on connector_tokens from authenticated';
  end if;
end $$;
