# Lesson: facts in, rules applied, nothing stored twice

## 1. The concept
**Derived state.** The score is not saved anywhere. It is worked out from facts (tasks done, minutes focused) each time you ask. Like a shop receipt total: you add up the items rather than keeping a separate running number that can drift.

## 2. How hardware and software talk
No hardware yet. The "device" is a drawing in the browser. Later the ESP32 will ask over Wi-Fi: `GET /api/os/device-state`, get about half a kilobyte of JSON, and draw it. The board never needs your whole life story, only what fits on its screen.

## 3. Picture

    tap "Done" ─► /api/quests/complete ─► database marks the task done
                                                  │
    screen asks ─► /api/os/today ─► read facts ─► computeScore() ─► new number, happy poodle

## 4. Code to read, in this order
1. `computeScore` in `src/lib/shared/lifeos/score.ts`: plain input, plain output.
2. `elapsedSeconds` in `src/lib/server/services/lifeos.ts`: the whole timer is a subtraction between timestamps.
3. `src/app/api/os/focus/[action]/route.ts`: a route is just check, do, answer.

## 5. Why it is built this way
A counter that ticks dies when the laptop sleeps. A start time does not. A stored score can be added twice by a double click. A calculated one cannot.

## 6. Exercise (do this one yourself)
Make a task with "walk" in its name default to 30 minutes.
1. Add a test for `estimateMinutes("Evening walk")` in `tests/unit/lifeos.test.ts`.
2. Run `npx vitest run tests/unit/lifeos.test.ts` and watch it fail.
3. Change `estimateMinutes` until it passes.

## 7. Three questions
1. You start a 25-minute timer, shut the laptop for an hour, and open it. What does the server calculate, and why is nothing lost?
2. Why is "no activity tracker" left out of the score instead of counted as 0 out of 10?
3. Why does the route check who you are even though the page already redirects to login?
