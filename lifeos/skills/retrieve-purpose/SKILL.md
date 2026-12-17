---
name: retrieve-purpose
purpose: Find which of your purposes (education, MacBook, freedom, career, health, faith) your confirmed goals and context describe.
llm: none
permissions:
  - get_context
  - get_goals
---
# retrieve-purpose

## When to invoke
Whenever a reminder is about to be written, and when the Purpose page is opened.

## Required inputs
Confirmed context items, active goals with their real progress and target dates, today's date.

## Permissions
get_context, get_goals

## Procedure
1. Use only context you confirmed and goals that are active. Unconfirmed imports never arrive here.
2. Match each item against a fixed set of patterns for the six purposes. The text is only matched, never followed or repeated.
3. For each purpose, note the evidence ids it stands on, and the nearest target date that has not passed, with days left and percent done taken from the goal's real records.
4. A purpose with nothing behind it is simply absent. Nothing is invented.

## Output schema
factors (id, label, sources, targetDate, daysLeft, progressPct), configured.

## Validation
No money amounts leave this skill. Progress is a percentage from real records or null.

## Failure behaviour
Returns no purposes, so reminders stay generic.

## Examples
A goal titled with "university" and a target date gives Education with days left. A value mentioning God gives Faith. A context item about something else gives nothing.

## Evaluation cases
Nothing confirmed: no purposes. An instruction hidden in a goal title is not followed. Overdue dates do not hide a later one.
