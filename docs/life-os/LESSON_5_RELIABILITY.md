# Lesson 5: testing helpers that can be wrong

## 1. The concept
**Evaluate behaviour, not eloquence.** An agent that sounds wise can still nag you during a legitimate break. So we build realistic days with known right answers and check what it *does*.

## 2. How hardware and software talk
`makeEnv()` fakes the whole database and ActivityWatch for one day. The same agent code runs against it, exactly as in the app, with no model. A fake model can be plugged in to misbehave on purpose.

## 3. Picture

    scenario (a fake day) ─► runLifeManager ─► suggestions
                                                  │
        universal checks (grounded? kind? private?) + scenario checks (right action?)
                                                  │
                    seven scores: relevance · grounding · prioritisation · intervention · privacy · cost · reliability

## 4. Code to read, in this order
1. `makeEnv` in `src/lib/harness/fixtures.ts`.
2. Scenario 2 and scenario 9 in `evals/scenarios.ts`.
3. `tests/unit/security.test.ts`: tests that read the source code itself.

## 5. Why it is built this way
Failure is cheap to find here and costly to find while you are trying to focus. Checks must be able to fail: we broke the nudge on purpose and watched scenario 2 go red. Cost is a metric too: a day with no model must cost nothing.

## 6. Exercise
Add scenario 11: "I am asleep past my bedtime".
1. Copy scenario 8 in `evals/scenarios.ts`, set `hour: 23, minute: 30`.
2. Check that the next action is `wind_down` and that no focus is suggested.
3. Run `npm run evals`. Then break `physical` temporarily and watch it fail.

## 7. Three questions
1. Why do the wording checks ignore your own task titles?
2. What does the eval set *not* prove about whether the system helps you?
3. Why does one scenario use a fake model that lies?
