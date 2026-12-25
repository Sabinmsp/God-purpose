---
name: generate-daily-reflection
purpose: Summarise the day from facts.
llm: optional
permissions:
  - get_today
---
# generate-daily-reflection

## When to invoke
Evening review.

## Required inputs
Score, completed tasks, focus, remaining tasks.

## Permissions
get_today

## Procedure
1. Build a factual summary.
2. With a model, optionally rewrite more warmly using only those facts.
3. Validate that the rewrite adds no new facts.

## Output schema
text, source.

## Validation
Model text is rejected if it contains numbers not in the facts.

## Failure behaviour
Factual summary.

## Examples
'You completed 3 of 6 commitments and focused 50 minutes.'

## Evaluation cases
Model failure still returns text.
