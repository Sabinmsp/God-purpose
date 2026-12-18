# The living vision board

The pet's world shows the future you are working towards. Same poodle, same procedural Darwin, same real weather and day/night cycle; now your purposes also stand in the background now and then, and one short reminder sits at the bottom.

**Built in the web simulator first (Device Studio, "Living World simulator").** It is now also ported to the board (`whatidid` firmware): the same pictures, rules and lines run on the ESP32. A board without the port simply ignores the field.

![The simulator](images/vision-board-simulator.png)

Top-left: the six pictures. Then: day, evening, night with a rest line, two reminder cards, and a world with only two purposes (no faith line).

## What you see (80% living world, 10% purpose, 10% guidance)

| Your confirmed purpose | The picture in the world |
|---|---|
| Education (degree, fees) | a university building |
| MacBook / laptop | a developer workspace |
| Career (AI engineering, your own business) | your own business (a small shop) |
| Freedom (replacing evening work, independence) | your future home |
| Health and strength | a gym and an outdoor trail marker |
| Faith | a quiet sunrise over a hill |

- **Only your own purposes.** A picture appears only for a purpose you have really set (an active goal or confirmed context), read the same way as the Remember Your Why reminders. No purposes, no pictures: the world stays plain Darwin.
- **Occasionally, in the haze.** One picture per 330 layer pixels, taking turns (the world's seed decides who is first), in the low background layer. About half of the time none is on screen. On land it stands on the horizon, at the harbour on the waterfront like the skyline. It follows the weather tint and its windows light up at night.
- **One short reminder at the bottom**, changing every 12 seconds. Your own words: "Remember why you started." (the central message, between all the others), "Stay disciplined.", "Make today worthwhile.", "Be grateful. Keep going.", and, only if faith is one of your purposes, "God sees my effort.", "Faith and action.", "Build the future you pray for.", "God is watching. Work with purpose." At night or when the dog sleeps the lines are about rest ("Rest is part of the work.").
- **When you drift** (a Remember Your Why reminder is open) the dog stays put (a running session keeps it at camp), and a card shows the picture of the purpose it is about, its name ("Your MacBook"), and the one line the board speaks right then (why first, then the next step). It goes away with the reminder.
- **The top of the screen is unchanged:** clock, temperature, score or goal progress, task.

## What is not there

- No new dashboard, agent, skill, score or table. It reuses `retrievePurpose`, the existing reminder, and the existing world scene.
- No money: pictures are only pictures; progress is the existing percentage; the lines are checked for amounts.
- No guilt: rest is part of the plan, and nothing says you failed.

## Device contract

`vision` is optional on `GET /api/os/device-state` and omitted when you have no confirmed purposes:

    "vision": { "goals": 63, "focus": 1 }

`goals` is a bit mask over the six purposes in the order education, macbook, freedom, career, health, faith (bit 0 is education). `focus` is the index of the purpose an open reminder is about, or null. Two small numbers: never a goal's text and never an amount. The reminder wording already travels on Iris's line. The payload stays under 2000 bytes (tested).

## Files

- `shared/lifeos/vision.ts`: pure rules (mask, safe parsing, reminder lines, wrapping, which picture goes where).
- `components/os/visionArt.ts`: the six pictures (rectangles, discs, triangles only, so each has a twin in firmware).
- `components/os/worldScene.ts`: draws them in the low layer, the reminder card and the bottom line.
- `services/device-view.ts`: `visionOf` (purposes you really have, and the reminder's purpose).
- Simulator: switches for which purposes are on, which one the pretend reminder is about, and why / next step.

## Honest limits

- The pictures are small and simple on purpose; a few are partly hidden by trees or hills, which is the point of a world you glance at.
- The faith lines are worded as you wrote them. "God is watching" can feel like being watched; it is first-person alternatives ("God sees my effort") that are the gentler ones, and any line can be removed in `vision.ts`.
- On the board the dark panels (card 82%, bottom strip 42%) are an even dark fill and a blended strip, the card text uses the board's 6 px font (11 characters per row, bottom lines 21), and the home's tree pokes about 3 px past the 38 px box. Cost on the board: flash +10 KB (87.0% to 87.8%), RAM unchanged, draw +0.4 ms with the bottom line and +4 ms with the card (about 19 ms to 23 ms; the push stays 14 ms).

## Next

Nothing is blocking. Ideas: a seventh purpose (Family), and showing the card on the dashboard screen too.

## Tests

`tests/unit/vision.test.ts` (mask, safe parsing, reminder rules: faith only with faith, rest at night, no money or guilt words, fits two rows, deterministic; scenery turns; the device answer) and two database tests (your real purposes appear as two numbers; the reminder's purpose and the same line the board speaks).
