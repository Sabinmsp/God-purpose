---
name: recover-focus
purpose: Write a short, kind reminder of why you are working, and ONE realistic next step.
llm: none
permissions:
---
# recover-focus

## When to invoke
After detect-distraction says nudge. When retrieve-purpose and evaluate-goal-alignment found a purpose, their result goes in.

## Required inputs
Task title, site or app name, minutes lost. Optionally the purpose to stress, how many reminders there have been today, the minutes left before bedtime and the minutes left in the focus session.

## Permissions
None. Pure function of its inputs.

## Procedure
1. With a purpose: say why it matters in one sentence (the wording rotates through the day), then name one next step. The step is the task you set, or a default for that purpose, in at most 25 minutes and never longer than the time left in the session.
2. Within 35 minutes of bedtime the step is to rest and pick it up tomorrow.
3. Without a purpose: state the intention you set and the minutes, factually.
4. Offer: resume, planned break, change task, dismiss.
5. Also write two device lines of at most 34 characters: the reminder, then the next step.

## Output schema
message, options, and when there was a purpose: reminder (factor, why, action, message, sayWhy, sayAction).

## Validation
No blame or shame wording. No money amounts. No window titles. Device lines at most 34 characters.

## Failure behaviour
Generic reminder.

## Examples
'Remember your goal of replacing your evening job. Spend the next 25 minutes on finding a paying client.' Plain: 'You planned to focus on X. About 5 min has gone to reddit.com. Ready to come back?'

## Evaluation cases
Message names no window titles. A task title that looks like money is not repeated. Near bedtime the step is rest.
