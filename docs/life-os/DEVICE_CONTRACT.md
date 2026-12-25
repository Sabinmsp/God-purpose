# Device contract (Phase 6: contract only)

Nothing here requires, flashes or connects the ESP32. The firmware in the `esp32` project is untouched. This is the agreement the board will use later.

## Request

    GET /api/os/device-state
    Authorization: Bearer fwd_…        (create one in Device Studio)

A browser session also works (that is how Device Studio shows it). Poll at most every 30 seconds. Use HTTPS if the server is not on your own network.

## Response, version 1 (about 370 bytes)

```json
{
  "version": 1,
  "generatedAt": "2026-12-16T01:10:00.000Z",
  "date": "2026-12-16",
  "time": { "hour": 10, "minute": 40 },
  "score": 62,
  "provisional": true,
  "energy": 75,
  "pet": "focused",
  "focus": { "status": "running", "remainingSeconds": 840, "plannedSeconds": 1500 },
  "focusSessions": 1,
  "focusMinutes": 25,
  "world": { "act": "coding", "xp": 50, "unlocks": 67, "home": 0, "coin": false, "goal": 15 },
  "weather": { "tempC": 31, "cloud": 98, "rain": 1, "storm": false, "windKmh": 7, "windDir": 351, "sunrise": 376, "sunset": 1148, "ageMin": 7, "stale": false },
  "agents": [{ "pillar": "mental", "name": "Iris", "say": "Next: Code for 60 minutes" }, …],
  "tasks": [{ "id": "…uuid…", "title": "Meditate for 10 minutes", "done": false, "min": 10 }],
  "task": { "id": "…uuid…", "title": "Study TypeScript for 25 min", "pillar": "mental" },
  "wins": [true, false, false, true],
  "vision": { "goals": 63, "focus": null },
  "brief": ["Yesterday: 3/4 done, 45m focus", "Try: a break, then one short focus", "Start: Study TypeScript"],
  "ask": { "id": "…uuid…", "title": "Code", "min": 60 },
  "rafa": { "mood": "waiting", "say": "Let's finish one thing." }
}
```

`pet` is one of `idle focused happy celebrating grumpy resting sleeping`. `wins` is Mental, Physical, Spiritual, Financial. `score` may be `null`. `focus` may be `null`. `world` drives the Living World ([Living World](LIVING_WORLD.md)): `act` is idle, coding, reading, exercise, reflect or sleep; `xp` is today's XP; `unlocks` is a bit mask (ball 1, accessory 2, books 4, tree 8, macbook 16 = the MacBook vault is full, graduation 32, chest 64, desk 128 = 20 focus sessions done, car 256 = the Car vault is full); `home` is 0 (tent), 1 (cabin, A$500 saved) or 2 (bigger house, half of tuition saved; older firmware shows the cabin); `coin` is true when a savings deposit was made today; `goal` is the progress of the tuition vault toward its target as a whole percentage 0 to 100 (null with no vault). It carries no amounts of money: `goal` is a share, never a sum. `weather` is the real weather at the configured place (default Darwin), fetched by the app from Open-Meteo at most every 15 minutes and cached (the same call carries the model's hourly rain, so `rain` also follows this hour's own forecast row, and the 10-day outlook shown in Device Studio; the outlook is never sent to the board): `tempC` whole degrees, `cloud` 0 to 100, `rain` 0 none / 1 light / 2 heavy, `storm` thunderstorm, `windKmh` and `windDir` (the direction it blows FROM, degrees), `sunrise` and `sunset` as local minutes after midnight, `ageMin` how old the reading is and `stale` true after 45 minutes. It is `null` when real weather is switched off or has never been fetched. It is an estimate from a weather model, not a measurement at your window. The board never fetches weather itself. `rain` is decided in this order: what you set by hand, then a FRESH Bureau of Meteorology radar picture (20 minutes old or less, [Rain radar](RAIN_RADAR.md)), then the forecast. A forecast model can miss a local shower, so Device Studio has a "Weather at the board" control (`POST /api/os/weather`, login required): "It is raining", "Heavy rain", "Not raining" or "Use the forecast". It changes only `rain` (and clears `storm`) for 60 minutes, is kept in memory and never stored; nothing new is added to the payload. `agents` is always four entries (Iris mental, Rafa physical, Hana spiritual, Otto financial), each with one line of at most 34 plain characters: the agent's current open suggestion (worded by a model when one is configured, see [Agent harness](AGENT_HARNESS.md)), or a plain fact from today. While a Remember Your Why reminder is open (or right after you return, or when the day's mission is complete) Iris's line carries it instead, see [Purpose Companion](PURPOSE_COMPANION.md): still at most 34 characters, no name, no amount of money. `brief` is optional: only present from 06:00 to 12:00 local. It starts with your promise when you made it on an earlier day ("You promised: Build client demo", "Done: Build one working feature", "Next: Make it work end to end"), then the look back at yesterday while today's Morning briefing is open and a review of yesterday exists. At most three lines of at most 34 plain characters (yesterday's result, one lesson, the first step), never an amount of money, see [Morning briefing](MORNING_BRIEFING.md). Boards that do not know the field ignore it. Each poll also wakes the agents, at most once a minute, after the answer is sent. The whole answer stays under 3000 bytes, well inside the board's 4000-character line limit on Bluetooth and the cable (about 1.6 to 2.1 KB in practice with eight tasks, two deadlines, a morning briefing and a question; tested). `vision` is optional, the living vision board ([Vision board](VISION_BOARD.md)): `goals` is a bit mask of the purposes you confirmed (education, macbook, freedom, career, health, faith from bit 0) and `focus` the index of the purpose an open reminder is about, or null. Two small numbers, no text, no amounts; omitted without purposes. `ask` is optional, the "Done?" question: your ended timers gave this task its full time today (shorter timers add up) and you have not answered yet. `title` is at most 25 characters (cut at a word) and `min` is the minutes those timers ran. It is absent while a timer is running or paused, and nothing is ever ticked without an answer. `goals` is optional, your deadlines: savings vaults that have a target date, nearest first, at most 3. Each has `n` a short name (at most 10 characters, "Tuition Vault" is "Tuition"), `t` a tag of at most 4 characters for the top bar ("Mac", "Uni"), `p` the purpose picture (index into education, macbook, freedom, career, health, faith, or -1), `pct` the whole percent saved (rounded down, so 100 only when reached), `days` the days left (negative once the date has passed) and `ok` true when the saved share keeps up with the time that has passed since the vault's start date. It never carries an amount of money; the Today page shows the amounts and what to save each week. `next` is optional, your one next step: `id` and `title` (at most 28 characters, cut at a word) of the task to start now, `min` its timer length (0 = no timer, hold to tick it off) and `why` one line of at most 34 characters with no amount of money. It follows the day's path to 100, with God and the mind first in the morning and the evening wrap-up (expenses, reflection) from 19:00, and is absent while a timer runs or a "Done?" question waits. Your promise comes before any of that and is never outranked by points: an open smaller step first ("A smaller step. Just start."), then the promise itself with its next unfinished step as the `why` ("Next: Make it work end to end"). Neither ever carries a client's name or your notes. `tasks` is today's list (in the app's own order, so a finished task keeps its place and the board crosses it out; at most 8, title up to 24 characters, cut at a word; the task being timed, the `next` task and the `ask` task always get a place) so the board can show it and let you choose; `min` is how long `toggle` would time that task (its stated or planned minutes), and 0 for food, logging and other check-offs, which get no timer and are only marked done. `task.id` is the id of the task a button press would be about; `task.title` is at most 40 characters.

## Rafa (optional field, no reflash needed)

`rafa` is Rafa's `mood` (`waiting`, `focused`, `happy`, `celebrating`, `concerned`, `supportive`, `resting`) and one line, `say`, of at most 34 characters. It never holds your name, your goal, your reason or an amount. Older firmware ignores it.

Firmware already on the board shows the calmer words too, through fields it knows: `work.say` is Rafa's line, `work.behind` is always 0 and `work.plan` is no longer sent, and `work.goal` is the time you said you have today (else the goal you set, else your focus target) instead of eight hours. `next` is the same task and length as the web home, and `toggle` starts exactly that length. See [Rafa's home screen](RAFA_HOME.md).

## Rules

- The device never receives context, memories, finances, window titles, reviews or full task lists. A test checks the exact key list and size.
- A device ignores a `version` it does not know. A meaning change means a new version number.
- A device token reads this one endpoint only. Using it anywhere else returns 401.
- Buttons (added later, opt-in): a token created with "let the buttons control the app" may call `POST /device-action` with `{ "action": "toggle" | "stop" | "complete" | "not_yet" | "stuck", "taskId"?: uuid }`.
  - `toggle` starts a 25 minute focus session on `taskId` when none is running, pauses a running one, resumes a paused one.
  - `stop` ends the session and keeps the minutes. `complete` marks `taskId` done, with the app's normal rules (auto-verified tasks refuse: "log it in the app").
  - While `ask` is shown, the right button sends `complete` and the left sends `not_yet`, both with the id in `ask`. `not_yet` keeps the task open, and it is not asked about again until you give it more time.
  - `stuck` is the menu's "I'm stuck" (both buttons held for a second, then the right button). It makes a smaller step of the task being timed, else of `taskId`: the next unfinished step of your promise, or a smaller version of the task's words ("Go to the gym" is "Get dressed and pack your bag"). The step is a one-off task of its own with a 5 minute timer, which starts at once (a running timer is stopped first; its minutes count). Finishing the step never finishes the bigger task. Pressed on a step it only starts 5 more minutes on it. See [Follow-through](FOLLOW_THROUGH.md).
  - The reply is the normal state plus `"result"` (`started`, `paused`, `resumed`, `stopped`, `done`, `already done`, `kept open`, `log it in the app`, `nothing to stop`, `smaller step: 5 min`, `pick an open task`).
  - Bearer token only (a login cookie is refused, so no web page can trigger it). A read-only token gets 403. Nothing else can be written: no task is created except the one small step `stuck` adds, nothing is deleted, no plans, no memory, no money.
  - These are the only writes, and each is what you could do by tapping the screen; none sends anything outside the app.

## Left for the hardware phase

Per-device rate limits, offline behaviour on the board, Wi-Fi provisioning. See [Roadmap](ROADMAP.md).
