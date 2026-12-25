---
name: evaluate-progress
purpose: Say whether the day's plan is on track.
llm: none
permissions:
  - get_today
---
# evaluate-progress

## When to invoke
Any time; after each completed task.

## Required inputs
Score, path to 100, minutes left.

## Permissions
get_today

## Procedure
1. Compare work needed with time left.
2. Classify: done, on track, tight, unrealistic.

## Output schema
status, summary.

## Validation
Never calls a morning score a failure.

## Failure behaviour
Status unknown.

## Examples
'Tight: 140 min of work, 120 min left.'

## Evaluation cases
Low morning score with evening tasks is not failure.
