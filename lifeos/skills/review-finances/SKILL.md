---
name: review-finances
purpose: State money facts from your own records.
llm: none
permissions:
  - get_finance_summary
---
# review-finances

## When to invoke
Evening or when the financial win is open.

## Required inputs
Finance summary.

## Permissions
get_finance_summary

## Procedure
1. Report whether today's records exist.
2. Report savings as recorded.

## Output schema
facts, loggedToday, needsAttention.

## Validation
Numbers equal the records. No advice to transact.

## Failure behaviour
No facts.

## Examples
'No expenses recorded today.'

## Evaluation cases
Invented balances are impossible: only given numbers appear.
