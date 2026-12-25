---
name: prioritise-tasks
purpose: Order open tasks by what they add to today.
llm: none
permissions:
  - get_today
---
# prioritise-tasks

## When to invoke
Whenever a specialist needs to choose a task.

## Required inputs
Today's tasks.

## Permissions
get_today

## Procedure
1. Use the path-to-100 order.
2. Filter to the requested pillar if asked.

## Output schema
Ordered tasks with a one-line why.

## Validation
Only open tasks appear.

## Failure behaviour
Empty list.

## Examples
Mental filter returns the best open Mental task first.

## Evaluation cases
A completed task is never returned.
