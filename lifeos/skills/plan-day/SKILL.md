---
name: plan-day
purpose: Turn today's board into a realistic plan that fits before bedtime.
llm: none
permissions:
  - get_today
---
# plan-day

## When to invoke
Morning, when no plan is saved, or when the plan stops being realistic.

## Required inputs
Today's tasks, focus minutes and target, minutes left before bedtime.

## Permissions
get_today

## Procedure
1. Rank open tasks by the points they add (path to 100).
2. Keep the steps that fit in the time left.
3. Return items with importance and minutes, plus the score the plan can reach.

## Output schema
items (taskId, importance, minutes), focusTargetMinutes, realistic, expectedScore, notes.

## Validation
Every taskId exists on today's board. Minutes are between 1 and 480.

## Failure behaviour
Returns an empty plan with a note.

## Examples
Eight open tasks, 3 hours left: keeps the best points per minute and notes what was left out.

## Evaluation cases
Unrealistic day gives a smaller plan, never a longer one.
