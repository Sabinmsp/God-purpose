---
name: update-personal-context
purpose: Check a proposed change to your context before anything is stored.
llm: none
permissions:
  - get_context
---
# update-personal-context

## When to invoke
You or an agent proposes a new fact.

## Required inputs
Kind and text.

## Permissions
get_context

## Procedure
1. Reject text that looks like a password, key or secret.
2. Return a proposal that needs your approval.

## Output schema
ok, reason, proposal.

## Validation
Secrets are never stored.

## Failure behaviour
Rejects.

## Examples
'sk-live-…' is rejected.

## Evaluation cases
Passwords and API keys are always rejected.
