---
name: celebrate-progress
purpose: Say something warm when you are on track, when you return after drifting, and when the day's mission is complete.
llm: none
permissions:
---
# celebrate-progress

## When to invoke
While a focus session runs with no distraction (on track), after you resume or return by yourself, and when the day's score reaches 100.

## Required inputs
Which of the three moments it is, how many reminders there have been today, the purpose of the task you returned to if known.

## Permissions
None. Pure function of its inputs.

## Procedure
1. On track: a short encouragement. Returned: welcome back, and the purpose the step serves. Mission complete: congratulate, then be grateful and rest.
2. Rotate the wording so it is not the same line every time.
3. Also write one device line of at most 34 characters, and the poodle's mood: focused, happy or celebrating.

## Output schema
kind, message, say, pet.

## Validation
No money amounts. Never claims progress that was not recorded. Never urges more work after a completed mission.

## Failure behaviour
No celebration is shown.

## Examples
Returned: 'Welcome back. That is how a future gets built.' Mission complete: 'You did it! Be grateful. Rest well.'

## Evaluation cases
On track is shown only while tracking is fresh and a session is running. Mission complete tells you to rest, not to do more.
