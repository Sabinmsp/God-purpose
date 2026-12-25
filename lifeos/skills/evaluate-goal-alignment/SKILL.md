---
name: evaluate-goal-alignment
purpose: Decide which purpose needs attention now, and whether the task you planned serves one.
llm: none
permissions:
  - get_context
  - get_goals
---
# evaluate-goal-alignment

## When to invoke
After retrieve-purpose, before recover-focus.

## Required inputs
The purposes found, the task you are meant to be doing, how many reminders there have been today, the time of day.

## Permissions
get_context, get_goals

## Procedure
1. See whether the task's title or pillar serves one of your purposes (aligned), or none we know of (not linked: a gentle suggestion to link it, never a judgement).
2. Score each purpose from facts only: a near target date, a low percent done, your task serving it, the evening for the evening-job goal.
3. Rotate through the top three as the day's reminders pass, so the wording does not repeat.
4. Record the reason in plain facts.

## Output schema
alignment (aligned, not_linked, no_purpose), taskFactor, focus, reason.

## Validation
Never says you are off track. Unknown stays unknown. Same input, same output.

## Failure behaviour
No purpose: the plain reminder is used.

## Examples
A study task, a dated education goal at 20 percent: aligned, Education. A task unrelated to any goal: not linked, and the dated goal is the focus.

## Evaluation cases
Never penalises: not linked is not a fault. No claim about progress that is not in the records.
