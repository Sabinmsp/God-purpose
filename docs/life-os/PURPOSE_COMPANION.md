# Purpose and Discipline Companion ("Remember Your Why")

Goal: when you drift away from work you planned, the companion should say **what to work on, why it matters, and what your next step is**, not just "work harder".

## What happens

```
focus session RUNNING ──► detect-distraction ──► (threshold, cooldown, snooze, quiet hours, breaks, away)
                                   │ nudge due
                                   ▼
        retrieve-purpose  (confirmed context + active goals -> six purposes)
                                   ▼
        evaluate-goal-alignment (which purpose needs attention; does your task serve one)
                                   ▼
        recover-focus  (one sentence of why + ONE next step, plus two 34-character device lines)
                                   ▼
   web: "Remember your why" card      board: Iris's line + poodle grumpy 90 s, then encouraging
                                   ▼
        you return ──► celebrate-progress ("welcome back", poodle happy for 3 minutes)
        day complete ─► celebrate-progress ("You did it! Be grateful. Rest well.")
```

Code: `src/lib/shared/lifeos/purpose.ts` (all rules, pure), `src/lib/harness/skills.ts` (the registry), `lifeos/skills/*/SKILL.md` (the five written specs), `src/lib/server/services/purpose.ts` (reads your data, composes the reminder), `/os/purpose` (page) and `/api/os/purpose`.

## The six purposes

Education, MacBook, Freedom (replace the evening job with technology income), Career (AI engineer), Health, Faith. A purpose is **set** when one of your *confirmed* context items or active goals describes it (fixed word patterns; a spiritual goal counts for Faith, a physical goal for Health). Dates, days left and percent done come from the goal's real records. The Purpose page shows which are set and offers a one-click "Save to my Life context" with a suggested sentence for the others. The suggestions contain no amounts.

## Choosing and wording

- The purpose that needs attention is chosen from facts: a near target date, a low percent done, your task serving it, the evening for the evening-job goal. As the day's reminders pass it rotates through the top three, and the opening phrase rotates too, so it does not repeat one quote.
- The next step is the task you set (at most 25 minutes and never longer than the time left in the session) or a default for the purpose ("finding a paying client"). Within 35 minutes of bedtime the step is to **rest**.
- Example: "Sabin, remember your goal of replacing your evening job. Spend the next 20 minutes on finding a paying client."

## What it never does

- Never shows a money amount, on the web or the board. Progress is a percentage; time is days.
- Never names a site or window title. Never repeats goal or context text (so hidden instructions in it cannot be followed or repeated).
- Never counts sleep, meals, exercise, time with people, planned breaks, snooze, quiet hours, time away from the computer, or unknown activity as distraction. A reminder needs a running focus session you started.
- Never blames. Never pushes more work after a completed mission or near bedtime.

## Rules you can change

Threshold (default 3 minutes), cooldown (15), quiet hours, tracking on/off and the daily distraction budget are in Settings; snooze (30 min on the reminder, 60 in Activity) and planned breaks (10 min on the reminder) are one click. Reminders stop while snoozed.

## The board

No firmware change. The contract is untouched: Iris's line (34 characters) carries the reminder, then a warm word, and the existing `pet` field carries the mood (`grumpy`, then `focused`, then `happy`). The four screens on the Purpose page (on track, distracted, your purpose, mission complete) are **previews of planned dedicated screens**; the board shows the same words as Iris's line until those are built.

## Testing it

`/os/purpose` -> "Try it" pretends you drifted (labelled SIMULATED, nothing stored) using your real purposes and your real task. Automated: `tests/unit/purpose.test.ts` (30 tests), `tests/integration/activity.test.ts` ("Remember Your Why", 6 tests, real Postgres), evaluation scenarios 11 and 12.

## Open items

- A dedicated board screen (needs firmware room; about 170 KB of program space is left).
- Which purposes a spiritual or physical goal maps to is a simple rule; unusual goal wording may need a context sentence from the Purpose page.
- Classification of activity still depends on your activity rules (a site you want treated as work or rest can be corrected in Activity).
