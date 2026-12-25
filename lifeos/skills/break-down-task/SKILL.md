---
name: break-down-task
purpose: Split a large task into steps that each fit one focus session.
llm: optional
permissions:
  - get_today
---
# break-down-task

## When to invoke
A task is 60 minutes or longer, or you ask.

## Required inputs
Task title and minutes.

## Permissions
get_today

## Procedure
1. With no model: split into blocks of up to 25 minutes with a clear first step.
2. With a model: ask for 2 to 6 steps, then validate.
3. If the model output fails validation, use the rule-based split.

## Output schema
steps (title, minutes), source.

## Validation
Step minutes add up to the task, within 25%. Titles are short.

## Failure behaviour
Rule-based split.

## Examples
'Write report' 90 min becomes four blocks.

## Evaluation cases
Model failure still returns steps.
