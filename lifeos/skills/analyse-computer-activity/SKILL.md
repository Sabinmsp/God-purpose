---
name: analyse-computer-activity
purpose: Describe computer activity from totals only.
llm: none
permissions:
  - get_activity_summary
---
# analyse-computer-activity

## When to invoke
Before commenting on how screen time went.

## Required inputs
Activity summary (minutes per category).

## Permissions
get_activity_summary

## Procedure
1. Check tracking is on and fresh.
2. Report productive, distraction and unknown minutes.
3. Mark the result unreliable when data is stale or thin.

## Output schema
headline, reliable, categories.

## Validation
Never mentions a window title or address.

## Failure behaviour
Says tracking is unavailable.

## Examples
'80 productive, 12 distraction of 60 allowed.'

## Evaluation cases
Stale data is labelled unreliable.
