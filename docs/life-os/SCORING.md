# Scoring

100 means "I did what I chose for today", not "I worked every hour".

| Part | Default weight | Earned |
|---|---|---|
| Planned tasks | 40 | share done, weighted by importance |
| Four Wins | 30 | 7.5 per pillar with a completed task |
| Focus target | 20 | minutes ÷ target, capped at 1 |
| Digital balance | 10 | distraction vs your budget. **Left out** unless activity is tracked, fresh (< 30 min old) and at least 30 minutes were seen |

`score = earned ÷ measured weight × 100`. You can change the weights in Settings (they must add up to 100). Code: `src/lib/shared/lifeos/score.ts`.

**Unknown is never zero.** When a part cannot be measured the score is marked *provisional* with a coverage percentage. Unclassified computer time, being away from the computer, and a missing tracker cost nothing.

**What counts as distraction:** only entertainment and distraction categories, and only outside planned breaks. Educational YouTube (a tutorial, lecture or course) is *learning*. Your own corrections to apps and sites beat the built-in rules.

**Path to 100** repeatedly picks the step that adds the most points. If the steps need more time than is left before bedtime (minus an hour to wind down), it marks the best points-per-minute ones that fit and says so kindly.

**Energy** (0-100) starts at 50: +15 per task, +10 per completed session, +20 per win, minus up to 30 for distraction over budget.

**Poodle**, first match wins: running focus (grumpy if you are drifting right now, otherwise focused) → celebrating (2 min after a win) → sleeping (23:00-06:00) → grumpy (distraction over budget) → resting (paused) → happy (score 60+) → idle. Being away from the computer never makes it grumpy.

## Things to know

- Until you save a plan, everything on today's board counts.
- Removing or skipping an unfinished task raises your score. That is allowed; saved plans are kept in `plan_revisions`.
- Stopped sessions keep their minutes; only full sessions count as "completed".
- A timer past midnight counts for the day it started.
- The real ESP32 still uses its own on-board score, so the two numbers can differ.
- The score describes a day's plan. It says nothing about health or worth.
