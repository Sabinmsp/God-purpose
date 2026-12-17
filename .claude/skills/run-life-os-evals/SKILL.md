---
name: run-life-os-evals
description: Run the Life OS agent evaluation set and explain any failing check. Use after changing agents, skills, tools, the orchestrator or scoring.
---
# Run the evaluations

1. `npm run evals` prints each of the ten scenarios with passed/total checks and a per-metric summary (relevance, grounding, prioritisation, intervention, privacy, cost, reliability).
2. For a failing check, read the scenario in `evals/scenarios.ts`, reproduce it with `makeEnv(fixture)` from `src/lib/harness/fixtures.ts`, and inspect `runLifeManager(...)`'s `recommendations`, `deferred`, `suppressed` and `conflicts`.
3. Fix the behaviour, not the check, unless the check is wrong. If a check is wrong, say why in the commit.
4. Finish with `npm test` (the same scenarios run there) and `npm run typecheck`.
