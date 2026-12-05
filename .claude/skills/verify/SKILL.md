---
name: verify
description: Run the full Four Wins checks (types, lint, unit/integration tests, e2e) before pushing.
---

Run in order and stop at the first failure, reporting its output:

1. `npm run typecheck`
2. `npm run lint`
3. `npm test` (needs Postgres: `service postgresql start` if it is down)
4. `npm run test:e2e` (use a temp Playwright config with `executablePath: "/opt/pw-browsers/chromium"` in cloud sessions; pass `--trace off`)

Report what passed, what failed, and what was skipped.
