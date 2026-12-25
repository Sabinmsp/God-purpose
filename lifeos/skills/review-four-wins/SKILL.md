---
name: review-four-wins
purpose: Show which pillars are won and the quickest way to win the rest.
llm: none
permissions:
  - get_today
---
# review-four-wins

## When to invoke
Morning and evening.

## Required inputs
Tasks and pillar wins.

## Permissions
get_today

## Procedure
1. List won pillars.
2. For each missing one, find its quickest open task.

## Output schema
won, missing, summary.

## Validation
Only real tasks.

## Failure behaviour
Empty missing list.

## Examples
'Mental and Physical won. Spiritual: Meditate (10 min).'

## Evaluation cases
All four won gives an empty missing list.
