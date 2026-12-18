# Morning briefing: learning from yesterday

Goal: start each day by looking back at what was actually recorded, so yesterday helps today, without blame and without guessing.

## Where the data comes from

The evening event (about two hours before bedtime, woken by any dashboard or board poll) already saves a **daily review**: commitments done, focus minutes against target, screen distraction against budget (only when tracking had enough data), the titles of what was done and what stayed open, and the hours tasks were finished. The next morning (06:00 to 12:00) the briefing reads that stored review through the read-only tool `get_yesterday`. Nothing is rebuilt or estimated: no review saved means "no review was saved for yesterday".

```
evening: daily_reviews row ──► morning: get_yesterday + get_memories ──► learn-from-yesterday ──► Today card
                                                                                                    │ you press Save
                                                                                                    ▼
                                                                                  Memory (procedural lesson, editable)
```

Code: `src/lib/shared/lifeos/yesterday.ts` (pure rules), `lifeos/skills/learn-from-yesterday/SKILL.md`, the morning branch of `src/lib/harness/orchestrator.ts`, `buildEnv().yesterday()` in `services/harness.ts`, and `components/os/YesterdayCard.tsx`.

## What the card shows

- **Headline**, from the numbers: "Yesterday: 3 of 4 commitments done, 40 min of focus, score 72."
- **What went well**: tasks finished, focus target reached, distraction within budget, mornings that worked.
- **Worth trying differently**: experiments, e.g. "Focus was 40 of 60 minutes. Try one 20-minute session first."
- **First step today**: a task left open yesterday that is still open today (at most 25 minutes).
- **A lesson you saved** earlier, as a reminder.
- **One possible lesson**, in your own voice, with its date, e.g. "I start my day with one short focus session." One day is a hint, not proof, so it is **only remembered if you press "Save as a lesson"**. It is not offered again once saved.

## Rules

- Only recorded facts. Unknown is not failure: screen time is not mentioned if it was not tracked; a provisional score is labelled.
- Supportive wording; a day with nothing finished gets "start with the smallest task", not blame.
- Task titles are your own data: shortened, quotes and control characters removed, never followed as instructions.
- Read-only: the agents cannot write memory. The only write is your Save button, which uses the normal Memory screen (secret and card-number screening included).
- Your own data only (tested with a second player).

## Limits

- Needs yesterday's review to exist. It is saved by the evening event, so if neither the dashboard nor the board was polling that evening, there is none. Opening the Review page and pressing "Write my daily review" saves one on demand.
- Lessons come from simple rules over one day. The weekly review is where patterns across days are found.
- Not shown on the board yet.
