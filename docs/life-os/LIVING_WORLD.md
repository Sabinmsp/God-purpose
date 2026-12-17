# Living World

> The world now scrolls and is generated from a seed: see [Endless Journey](./ENDLESS_JOURNEY.md). This page still describes the modes, mini-you and the unlock rules.

A miniature world on the board that grows with your real life. After 10 seconds without a **button press** the dashboard gives way to it. Press either button and the dashboard returns; that press does nothing else (it will not start, pause, stop or complete anything). The 10 seconds count only physical presses on the device. What the Mac is doing is never an input, so being away from the computer is never read as distraction.

## Modes (`src/fourwins/world_mode.h`, tested in `test/host/world_mode_test.cpp`)

| Mode | When |
|---|---|
| Dashboard | You pressed a button in the last 10 seconds (and after boot, until the first answer arrives) |
| World | 10 seconds idle |
| Focus | Idle with a focus session running: the same world, calm (the dog stays put) and the timer at the top |
| Celebration | 6 seconds after a task is finished (by the board, the app or Claude) |
| Sleep | Night (after the bedtime in your plan, or before 05:00): the world goes dark and both sleep |

## What is on screen

Top: a small clock, today's XP, and the current or next task. Everything else is the world: sky that changes slowly through dawn, day, dusk and night (stars, moon, sun, drifting clouds, butterflies), the apricot poodle (the existing sprite, at 1.0x), and mini-you.

## What mini-you does (only from evidence)

| Shown | Because |
|---|---|
| Coding at a laptop | A focus session is **running** on a task (default) |
| Reading | Running session on a Mental task whose title says read, study, learn, book, course or notes |
| Lifting | Running session on a Physical task |
| Sitting peacefully, eyes closed | Running session on a Spiritual task |
| Standing, blinking, a small wave | Nothing is running (decoration, not a claim about you) |
| In bed | Night |

A paused or stopped session shows the standing pose. The dog goes playfully grumpy and shows "back to: <task>" only when the existing focus-recovery rules say a **verified** distraction happened during a running session.

## What unlocks (each one is counted from your records)

| Unlock | Real condition (`RULES` in `src/lib/shared/lifeos/world.ts`) |
|---|---|
| Ball | At least one completed focus session, ever |
| Red bandana | At least one day with all four pillars done |
| Books by the desk | Mental done on 5 or more days |
| A tree | Something done on 5 of the last 7 days |
| Treasure chest | Any savings recorded. A coin drops in when a deposit was made today |
| Cabin instead of a tent | A$500 saved across your vaults |
| MacBook on the desk | A$3,500 saved across your vaults |
| Graduation cap and confetti | Your tuition vault has reached its target |

The four places of [Little Darwin](./ENDLESS_JOURNEY.md) are always available; they are scenery, not rewards. Nothing is ever shown that your records do not support. The board only receives yes/no flags, never amounts. The thresholds are interpretations of your brief and are easy to change in one place.

## Simulator

Device Studio has a "Living World simulator": the same scene on a canvas with switches for the time of day, what mini-you is doing, the dog's mood, completing a task, saving money, and every unlock. "Use my real data" shows what the board is getting. The two Left/Right buttons demonstrate the 10 second rule. The scene code is `src/components/os/worldScene.ts`; the board's copy is `src/world_scene.h`. They are written to match one-to-one.

## Not built yet

Desk upgrades beyond books and the MacBook, the dog walking over to mini-you, new dog sprites for stretching and sitting up, and dimming the backlight while asleep. (Environments, weather and a moving dog are built: see Endless Journey.)
