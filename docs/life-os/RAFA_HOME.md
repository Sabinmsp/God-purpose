# Rafa's home screen

> Help people turn meaningful goals into completed real-world actions, one decision at a time. The app should help you spend less time inside it.

The app opens in the pixel village. This screen is at `/os`: Rafa the dog, your main goal with your own reason and one date, **one** task, Start, "I'm stuck", "I finished", and four small pillar dots. Everything else is behind **Menu**.

## Which one opens first

The village, on phone and computer. Set `FW_HOME=rafa` and `/` opens this screen first instead. The old dashboard is at `/os/day`. Migration `0017_rafa_home.sql` only adds columns and one table.

## One rule picks the task

`nextStep()` in `src/lib/shared/lifeos/next-step.ts` is used by the web home, the board (`next`) and the Life Manager, so they cannot disagree.

1. The newest step you wrote for your main goal, then that goal's repeating missions.
2. Otherwise the usual order (time of day, then the path to 100).

The length shrinks to 15 minutes after three days on the list without being finished, to 25 after a night under six hours, and never passes the time you said you have. A step you write (`quest_definitions.carry`) comes back each day until it is finished or you let it go.

The main goal can be any active goal, or a savings vault. Choosing a vault makes one goal for it; the date and the share saved are still read from the vault.

## Who does what

| Behind Rafa | What it contributes | From |
| --- | --- | --- |
| Mental | notices repeated postponing and offers a small first part | days on your list, "I'm stuck" answers |
| Physical | rest near bedtime, on rest days, after a short night | plan, rest days, check-in |
| Spiritual | your reason, in your words only | `goals.reason` |
| Financial | the date and the recorded share, never an amount | goal and ledger |
| Life Manager | puts the same step first among all suggestions | `nextStep()` |

Rafa's sentences are plain rules in `rafa.ts`. No AI is needed, so there is nothing to fall back from.

## Promises (each has a test)

- A finished timer is not a finished task. Rafa asks "What did you actually finish?"; "Not finished yet" is a normal answer.
- Finishing a task never counts as money, and amounts in goal titles are covered on this screen.
- Rest days are not counted as misses. There is no sad or angry Rafa.
- Your faith and family appear only if you typed them.
- The same obstacle on three days in two weeks becomes a memory *suggestion*; you approve it or it is not used.
- What you recorded (`action_log`) can be corrected and deleted under Goals, and is in the export.
