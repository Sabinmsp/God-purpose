---
name: speak-as-mentors
purpose: Turn each specialist's best suggestion into one short line the desk pet says, in that pillar's mentor voice.
llm: optional
permissions:
---
# speak-as-mentors

## When to invoke
Every Life Manager run, after the four specialists have made their suggestions.

## Required inputs
For each pillar that has a suggestion: the pillar, the suggested action and its reason. Nothing else.

## Permissions
None. It only rewords what the specialists already found.

## Procedure
1. Rules: the action itself, shortened at a word to fit the screen.
2. With a model, optionally reword each line in the mentor's voice (Iris mental, Rafa physical, Hana spiritual, Otto financial).
3. Check every reworded line; any line that fails keeps the rules version.

## Output schema
lines: pillar, say (at most 34 characters), source (rules or model).

## Validation
A reworded line is rejected if it is too long, contains a number not in the action or reason, mentions money amounts, percentages, investing, buying, selling, loans or medical words that the action did not, or contains a web address.

## Failure behaviour
The rules line. The pet never goes silent because a model failed.

## Examples
action "Start a focus session on Code for 60 minutes" -> rules "Start a focus session on Code..", model "Iris: one calm hour of code?"

## Evaluation cases
No model: rules lines. Model invents "Save $500": rejected. Model returns a 70-character line: rejected.
