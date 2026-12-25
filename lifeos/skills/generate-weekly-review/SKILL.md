---
name: generate-weekly-review
purpose: Find patterns across the last seven days.
llm: none
permissions:
  - get_recent_reviews
---
# generate-weekly-review

## When to invoke
Weekly or on request.

## Required inputs
Daily reviews.

## Permissions
get_recent_reviews

## Procedure
1. Average score and focus.
2. Best and weakest day.
3. Candidate lessons for you to approve.

## Output schema
headline, stats, patterns.

## Validation
Patterns need at least three days of data.

## Failure behaviour
Says there is not enough data.

## Examples
'Your best days start with focus before noon.'

## Evaluation cases
Two days of data gives no patterns.
