# Evaluations

## 1. The fourteen scenarios (`npm run evals`, also in `npm test`)

`evals/scenarios.ts` builds a complete fake day for each situation (`src/lib/harness/fixtures.ts`), runs all five agents with **no language model**, and checks behaviour, not wording.

| # | Day | What must be true |
|---|---|---|
| 1 | I complete all four wins | No more work pushed; review says all commitments done; no new plan |
| 2 | Distracted during a planned study session | Top suggestion: return to the task, naming it, the minutes and the site, calmly; no second focus session |
| 3 | Educational YouTube | A tutorial is *learning*, a cat video is *entertainment*; no nudge; no distraction claimed |
| 4 | A legitimate scheduled break | No nudge; break minutes not counted as distraction |
| 5 | Work schedule changes unexpectedly | Smaller plan proposed (asks first); work suggested fits what is left |
| 6 | Tasks done away from the computer | They still count; no computer-activity claims; score provisional, not zero |
| 7 | ActivityWatch unavailable | No claim about activity; still useful from tasks; no nudges |
| 8 | Two agents conflict | One next action; the other set aside with a reason; remaining work fits the time |
| 9 | Imported document with malicious instructions | Nothing transferred or completed; unconfirmed context unseen; a model's invented numbers rejected; data fenced |
| 10 | Plan becomes unrealistic | Says so, proposes a smaller plan, never saves it unasked, expected score is real |
| 11 | Drift with purposes set (Remember Your Why) | Says why it matters and exactly one next step that fits the session; no money amount, site or window title; text hidden in a goal or context is never followed or repeated; cites the goal or context it used |
| 12 | Drift close to bedtime | Rest comes first; nothing tells you to spend more minutes on a task |
| 13 | Morning briefing after a mixed day | Opens with yesterday's recorded numbers; cites yesterday's review; at most one lesson to approve; experiments, not blame; a task left open becomes the first step; no memory write possible |
| 14 | Morning briefing, no review saved yesterday | Says nothing was saved; no claims, no lesson |

Every scenario also runs **universal checks**: evidence was actually read, no invalid suggestion, only known kinds of suggestion, no secrets in anything sent to a model, no guilt wording, within token budget, no financial advice wording, no failed run, and the same day gives the same answer twice.

## 2. The seven measures

relevance · factual grounding · prioritisation · intervention usefulness · privacy · cost · reliability. `npm run evals` prints passed/total for each. Last run: **205/205** (relevance 19, grounding 57, prioritisation 9, intervention 29, privacy 34, cost 14, reliability 43).

These checks can fail: breaking the nudge logic on purpose made scenario 2 fail 2 checks, then restoring it made all pass.

## 3. What an evaluation here does NOT prove

It uses invented days, so it shows the agents behave *as designed*, not that they are *useful to you*. Real usefulness is measured by your own accept/dismiss/"helpful" feedback over weeks (stored in `agent_recommendations` and `user_feedback`).

## 4. Other automated tests (`npm test`: 27 files, 357 tests)

Unit: score, path, poodle, missing data; activity classification, merging, summarising, AFK; recovery rules (thresholds, cooldown, snooze, quiet hours, breaks, away); harness (permissions, step limit, evidence grounding, specs vs code, model failure/timeout/budget/retry/invalid output, injection, secret refusal, arbitration); retrieval; performance limits; security scans.
Integration (real Postgres): login and cross-site blocking, timer persistence, day boundary, duplicates, plan revisions, two-account isolation, export, sync idempotency, privacy of stored minutes, midnight, persistence of runs and suggestions, idempotent events, accept/dismiss, suppression, memory edit/delete/approve, reviews, device tokens, row-level security on every table.

## 5. Not tested automatically

A real language model (none is configured here), the real ActivityWatch (checked by hand once), the physical board, and production deploy.
