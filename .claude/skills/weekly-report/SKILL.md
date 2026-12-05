---
name: weekly-report
description: Write the player's Four Wins weekly report from recorded progress. Use when asked for a weekly report, weekly review, or "how was my week".
---

# Weekly report

1. Get the data. In the running app, open **Weekly Review** (📊) or call the state API; in code it is `weeklyReview()` in `src/lib/shared/weekly.ts` over `buildState()`. If the database is empty, say there is nothing to report.
2. Write, in this order, using only recorded numbers:
   - **Headline** (the review's own headline) and active days out of 7.
   - **Wins**: quests, XP, Four Wins days, workouts, streak.
   - **Neglected pillar**: the pillar with the fewest winning days.
   - **Wellbeing**: any pattern in sleep/energy/mood check-ins; skip if none were logged.
   - **One action for tomorrow** aimed at the weakest pillar, doable in under an hour.
3. A quiet week is reported as quiet. Never pad, invent, or shame. Rest days never break a streak.
