---
name: detect-distraction
purpose: Decide whether you have drifted from a running focus session, and never mistake work or rest for it.
llm: none
permissions:
  - get_activity_summary
---
# detect-distraction

## When to invoke
On activity changes during a running focus session, and when the Mental agent runs.

## Required inputs
Recent activity minutes (category and app or site name only), focus state, settings (threshold, cooldown, quiet hours, snooze), planned breaks, when the activity data was last synced.

## Permissions
get_activity_summary

## Procedure
1. Do nothing unless tracking is on, the data is fresh and a focus session is RUNNING (not paused).
2. Ignore planned breaks, minutes away from the computer, quiet hours and snooze.
3. Count only minutes classed as distraction or entertainment (at least 20 seconds in the minute). Learning, building and work are never counted. Unknown activity is never counted.
4. Stop if the latest minute is not a distraction: you are back on track.
5. Apply the threshold (default 3 minutes) and the cooldown (default 15 minutes) before saying a nudge is due.

## Output schema
distractedNow, distractedMinutes, label, nudge, reason, message.

## Validation
Same input gives the same output. The reason always says why there is or is not a nudge.

## Failure behaviour
Returns no nudge.

## Examples
Eight minutes on a video site during a running session, threshold 3: nudge. The same minutes during a planned break, or while the session is paused: no nudge. A tutorial on YouTube is learning: no nudge.

## Evaluation cases
Educational YouTube is not distraction. A planned break is respected. Sleep, meals, exercise, time with people and stepping away are never penalised: they are not classed as distraction, and being away from the computer never counts.
