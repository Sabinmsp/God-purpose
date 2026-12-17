---
name: life-os-migration
description: Add a database migration for Life OS safely (additive, row-level security, rehearsed on a copy). Use when a Life OS feature needs a new table or column.
---
# Life OS migration

- Files are `db/migrations/NNNN_name.sql`, applied in order by `npm run db:migrate`. Production runs them on deploy (`vercel-build`), so a migration is effectively a release. Never run one against production or the user's `fourwins_dev` without asking.
- Additive only: new tables and columns. No drops, no rewrites of existing player data.
- Every table: `player_id uuid references players(id) on delete cascade`, `enable row level security`, and the `revoke ... from anon, authenticated` block copied from `0010_harness.sql`.
- Add the table to the `tables` list in `src/lib/server/services/export.ts` (unless it holds secret hashes) and to the table list in `tests/integration/device.test.ts`.
- Rehearse: create a temp database, copy `fourwins_dev` into it (`createdb -T`), run the migration, run `npm test`, drop the temp database.
