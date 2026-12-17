---
name: add-life-os-skill
description: Add a new runtime skill to the Life OS agent harness (spec, code, permissions, tests, evaluation). Use when asked to give the Life OS agents a new capability.
---
# Add a Life OS runtime skill

This is a DEVELOPMENT helper for Claude Code. It is not one of the runtime agents.

1. Write `lifeos/skills/<name>/SKILL.md` with frontmatter (`name`, `purpose`, `llm: none|optional`, `permissions:` the read-only tools it needs) and every heading in `SKILL_HEADINGS` (`src/lib/harness/specs.ts`).
2. Add the typed input/output to `SkillIO`, a zod output schema to `SKILL_OUTPUT`, and the function to `SKILLS` in `src/lib/harness/skills.ts`. Prefer plain rules. Use a model only if rules cannot do the job, and then keep a rules fallback and validate the output.
3. List the skill in the `skills:` of each agent that may use it (`lifeos/agents/*/AGENT.md`). Every permission the skill needs must also be in that agent's `tools:`; `tests/unit/harness.test.ts` enforces this.
4. Use it from `src/lib/harness/agents.ts` (`h.skill("name", input)`). Every recommendation must cite evidence ids the agent actually read.
5. Never import a service, the database or `fetch` into `src/lib/harness` (except `provider.ts`). `tests/unit/security.test.ts` enforces it.
6. Add unit tests, then a scenario or a check in `evals/scenarios.ts`. Run `npm test` and `npm run evals`.
