# Development log

## 2026-12-15 · Phase 1

- Built on branch `life-os` from `codex/village-adventure`.
- Tests: 194 passed (166 existing, 28 new). Type-check and lint clean.
- Clicked through in headless Chrome against a temporary database: complete a task, save a plan, start a timer, reload, stop with the virtual button, add context, phone width. No console errors.
- Rehearsed migrations 0006-0008 on a temporary copy of the local dev database.
- `next build` generates all pages, but sometimes exits 1 on Next's security notice. The "DATABASE_URL is not configured" lines in a build without that variable also happen without the Life OS routes.
- Fixed during testing: a timer running past midnight counted towards the new day; "Next" suggested generic focus instead of a real task.
- Added: create your own tasks from `/os` (missing from the first Phase 1 pass). One-offs are archived at once so they don't repeat or use the per-pillar limit. 198 tests passed; checked in Chrome on a throwaway database.

## 2026-12-16 · Phases 2 to 6

- **Phase 2:** ActivityWatch installed (`brew install --cask activitywatch`). Sync, classification, recovery, settings, Activity and Settings pages. Migration 0009.
- **Phase 3:** harness (tools, skills, runtime, five agents, Life Manager arbitration), persistence, events, permission layer, Agents page, suggestions on Today. Migration 0010.
- **Phase 4:** daily reviews, memory layers, retrieval, pattern candidates, feedback, Memory / Daily review / Goals pages. Migration 0011.
- **Phase 5:** evaluation set (10 scenarios, 145 checks), security, performance and device tests.
- **Phase 6 (contract only):** `device-state` v1 module, device tokens, Device Studio. Migration 0012. No hardware touched.
- Tests: 357 passed in 27 files. Type-check and lint clean. `next build` generates 73 pages (it stops once on Next's security notice and passes on the retry).
- Browser check (headless Chrome, throwaway database, since dropped): Today suggestions, accepting a plan and a focus suggestion, nudge card shown and dismissed, Goals, Daily review, Agents (inspect shows evidence), Memory (secret refused), Device Studio (token works as a bearer, is refused on `/today`), all pages at phone width without overflow.
- Migrations 0009-0012 rehearsed on a copy of `fourwins_dev`, then applied to it. Additive only.
- Found while testing: the nudge card is `role="status"`, so a "region" lookup missed it (test fix, not an app bug). A first version of one eval flagged a quoted task title as "transfer wording"; wording checks now ignore the user's own task titles because they are quoted data.
- Fixed in config: `outputFileTracingIncludes` so the `lifeos/` Markdown specs are deployed with the functions.
- Not done on purpose: no commit, push or deploy; no Next.js upgrade.

## 2026-12-16 · Board buttons control the app

- Migration 0013 adds `device_tokens.can_control` (default false). `POST /api/os/device-action`: bearer-only, three actions (toggle, stop, complete), 403 for read-only tokens, 401 for cookies. `task.id` added to the device state.
- Device Studio has a "let the buttons control the app" option when making a token.
- The relay now forwards exactly two paths. The board firmware (`whatidid`) was cut down to poodle + score + timer + task, with right tap / right hold / left hold wired to the app.
- 7 new tests (17 in `device.test.ts`). Checked on the real board: right tap started a focus session in the app (a 76 second session was recorded on "Meditate for 10."), second tap paused it, left hold stopped it. "Complete" was only tested in the automated tests, so no real task was marked done.
- Follow-up: the device state now carries `tasks` (today's list, open first, at most 5; size limit raised to 1200 bytes). The board shows the list, the button hints at the bottom, and left tap chooses a task. Checked on the board: list visible, choice survives the 30 s refresh, long names are shortened to fit.

## 2026-12-16 · The pet speaks for the four agents

- New skill `speak-as-mentors` (rules, or a model when configured): one line per specialist, in the mentor's voice (Iris, Rafa, Hana, Otto), checked for invented numbers, money or medical talk, links and length. This is the third skill allowed to use a model; the test that guards that list and the docs were updated on purpose.
- The Life Manager keeps the lines in its run (`decisions.voices`); the device answer adds `agents` (four entries) and shows a line only while its suggestion is open.
- Device polls wake the agents (at most once a minute, after the answer) so they run with no browser tab open.
- Board: the agents take turns every 7 s with a name tag, the collar in their colour and a speech box; the list shows 4 rows and scrolls.
- 373 tests pass (8 new), evals 145/145, typecheck and lint clean. Seen on the board: Rafa, Hana and Otto took turns. Model wording not tried yet: no API key is configured.

## 2026-12-17 · Living World

- Device state gets `world` (activity, XP, unlock mask, home level, coin). Facts are counted in `services/world.ts`; the rules live in `shared/lifeos/world.ts` (pure, unit tested, including "nothing is invented").
- Device Studio: Living World simulator (canvas port of the board scene, controls for every state and event, the 10 second rule demonstrated).
- Board: `world_scene.h` and `world_mode.h` (state machine with host tests). Poodle gained a 1.0x flipped render.
- Checked on the board: automatic switch after 10 s, a press only wakes (a left tap in the world did not move the selection), all six poses, sky changes, unlocks.
- 383 tests, evals 145/145. Two device tests were time-of-day dependent (they relied on the evening event); they now run the agents directly.

## 2026-12-17 · Endless Journey

- The static world became a procedural, scrolling one: seeded generation (`components/os/journey/rng.ts`, `worldGen.ts`), the dog as a state machine (`dogFsm.ts`), and `worldScene.ts` as a renderer only (parallax layers, weather, birds, butterflies, camps). Two new unlocks: autumn (128: 30 active days) and snow (256: Four Wins on 3 days); `WorldFacts.activeDaysTotal` added.
- Simulator: seed, weather, environment, force a dog state, birds, butterfly.
- Board: `src/journey/*.h` (integer-only twins of the TypeScript, no Arduino code) and a new `world_scene.h`. Tested against the web app's numbers: `tests/unit/journey-vectors.json` is checked by Vitest and by `test/host/journey_test.cpp` (537 checks).
- Measured on the board: 12 ms draw + 14 ms push, 20 FPS (paced), free heap constant. Seen on the board: scrolling, three environments, weather, birds and butterflies.
- Not done on purpose: no new sprites (stretch and sit-up are approximated), no commit/push/deploy.

## 2026-12-17 · Real weather

- The random weather is gone. `services/weather.ts` fetches Open-Meteo for the configured place (default Darwin, `LIFEOS_WEATHER_*` in `.env.local`) at most every 15 minutes, after the answer is sent, with an in-memory cache, stale marking after 45 minutes and a 2 minute retry pause when offline. Only a rounded latitude and longitude leave the Mac. The answer is validated (`fromOpenMeteo`) and treated as data.
- Device state gains `weather` (null when off or never fetched). Tests run with `LIFEOS_WEATHER=off`; the service is tested with a fake fetch (17 tests).
- World: sky follows the real sunrise and sunset; rain with puddles and ripples, thunderstorms with lightning and the dog in its house, heavy rain with a roof, wind (swaying crowns, leaning grass, blown leaves, faster slanted rain), golden-hour slow walking, fireflies, dog wakes at sunrise. Header: time, temperature (amber "?" when old, "--" when none), score, task.
- Simulator: pretend-weather controls. Board: new `day_night.h`, `weather_env.h`, `particles.h`; shared test vectors now 1041 checks.
- Seen on the board with the real reading from Open-Meteo (Darwin: 31C, cloud 98%, light rain). 12 ms draw in every weather.

## 2026-12-17 · Little Darwin

- Endless Journey became a miniature pixel-art Darwin: Esplanade, Mindil Beach, Waterfront and Botanic Gardens in seeded rounds (each place once per round, never the same twice in a row). Palms, rain trees, bananas, ferns, boats, a skyline with lit windows, market stalls, ponds, benches and more (`journey/worldGen.ts`, `worldScene.ts`).
- Wet and Dry season (from the month) change grass, haze, clouds and sunset colour. Weather timezone is `Australia/Darwin` for the default place.
- Dog: new `rest` state (parasol, likelier when hot) and watching birds; birds are gulls, lorikeets and cockatoos by place.
- Header: time, temperature, task, and the score alternating with `Goal N%` (`world.goal`, a percentage of the tuition vault; no amounts). Pretend weather is labelled `sim`; the simulator shows an ACTUAL / SIMULATED banner and has Little Darwin shortcuts.
- Removed the autumn and snow unlocks (and `activeDaysTotal`): the places are scenery now, not rewards. Unlock bits 128 and 256 are retired.
- Board: `world_gen.h`, `dog_fsm.h`, `world_scene.h`, `whatidid.cpp` ported; shared vectors regenerated, 1329 C++ checks; 419 web tests. On the board: 12 to 15 ms draw + 14 ms push (20 FPS), heap constant, all four places seen with the real Darwin reading.
- Not done on purpose: no new dog sprites; no commit, push or deploy.

## 2026-12-17 · Claude Code x Little Darwin V2, phases 1 and 2

- Phase 1: hook script, installer, pure agent-state machine, strict receiver, 14 new tests (privacy of the hook payload, auth, no-op when disabled). Checked with real Claude Code 2.1.348 in headless runs.
- Found while testing: an async `Stop` hook is lost when Claude exits right after, so `Stop` and `SessionEnd` are synchronous.
- Phase 2: `/os/claude` Mission Control with a virtual device preview and a clearly labelled simulation mode.
- Not done on purpose: hooks are not installed in your real Claude settings; no MCP server, skills, accomplishments or board changes yet; no commit, push or deploy. Details: `CLAUDE_INTEGRATION.md`.

## 2026-12-18 · Purpose Companion (Remember Your Why)

- When you drift from a running focus session, the reminder now says why it matters (one of six purposes: education, MacBook, freedom, career, health, faith) and names ONE realistic next step, instead of a generic nudge. Pure rules in `shared/lifeos/purpose.ts`; no new agent, framework or table.
- Skills: new `retrieve-purpose`, `evaluate-goal-alignment`, `celebrate-progress`; `detect-distraction` and `recover-focus` upgraded (their SKILL.md rewritten); the Mental agent runs all five. The harness tests enforce spec/code agreement; evaluations grew to 12 scenarios (175 checks).
- Poodle: grumpy for 90 seconds after a reminder, then encouraging (focused), happy for 3 minutes after you return. No new pet states, so the board needs no firmware change.
- Board: the reminder rides on Iris's line (34 characters, no name, no amounts). Contract v1 unchanged; payload stays under 2000 bytes.
- Web: Today shows "Remember your why" with next step, resume, planned break, change task, snooze 30 min, dismiss. New Purpose page: the six purposes (set or not), the rules, and a SIMULATED preview with four planned screens.
- Reused as they were: thresholds, cooldown, snooze, quiet hours, planned breaks, "away is never a distraction".
- Found while testing: the seeded goals already state purposes (tuition, engineering, health, mindfulness), so education, career, health and faith work immediately; MacBook and freedom need you to press "Save to my Life context" once. The Spiritual agent quotes a confirmed Values item verbatim (existing behaviour, not changed).
- Not done on purpose: no firmware change, no dedicated board screens, no commit/push/deploy, no migration.

## 2026-12-18 · Morning briefing with yesterday's lessons

- The morning briefing now looks back first: yesterday's saved review (commitments done, focus against target, screen distraction against budget only if it was tracked), what went well, what to try differently (as experiments, never blame), the first step (a task left open yesterday and still open today), and at most ONE lesson in your own voice with the day it came from.
- New read-only tool `get_yesterday`, new skill `learn-from-yesterday` (pure, `shared/lifeos/yesterday.ts`), used by the Life Manager in the morning briefing. No new table or migration: it reads the daily review the evening event already saves.
- A lesson is only remembered when you press "Save as a lesson" on the Today card (it goes into Memory as a procedural lesson you can edit or delete). Saved lessons come back as a reminder and are not offered twice.
- If no review was saved for yesterday the briefing says so and claims nothing; it never rebuilds a day from guesses.
- Tests: 11 unit, 4 database (including "only your own review"), evaluation scenarios 13 and 14 (205 checks), 488 tests overall.
- Not done on purpose: no device screen for it (the board is unchanged), nothing pushed.

## 2026-12-18 · The morning briefing on the board

- Device state gained an optional `brief` (at most 3 lines, 34 characters each), morning only (06:00 to 12:00), dropped when the briefing is dismissed, filtered for money. Contract v1 otherwise unchanged; payload still under 2000 bytes (tested).
- Firmware (`whatidid`): the lines appear as a "Morning" speaker in the dashboard, 7 s per line, and the dashboard is held for 22 s so the world mode does not cover them (`worldmode::BRIEF_HOLD_MS`, host-tested). Flash 87.0% (1,140,685 bytes, +668 B), RAM 22.9%. A new briefing is detected by a signature, so the same text is shown once, not on every 30-second poll. Serial key `M` plays a demo briefing.
- Tests: unit (brief lines and payload size), 2 database tests (morning-only, dismiss, nothing without a review), 4 host tests for the hold. 496 tests and 205 checks pass.
- Not done: the new firmware is built but not flashed (board not connected); nothing pushed.

## 2026-12-18 · Matching the real rain

- Found: at 10:30 Darwin time the forecast models disagreed (the default model and GFS said dry, ECMWF and JMA said drizzle, ICON had 0.4 to 0.7 mm in the previous hours). Free forecast data is a model estimate, not a rain gauge or radar, so it can miss a local shower.
- Added a manual "Weather at the board" control in Device Studio and `GET/POST /api/os/weather` (login required, CSRF-checked like the other routes): rain none, light, heavy or back to the forecast, for 60 minutes, in memory only, no payload change.
- Not done: automatic radar or official observations (the Bureau of Meteorology's data has its own terms; needs your decision), no multi-model vote (Open-Meteo gives only one model for `current`).
- Tests: 2 new unit tests (override then forecast returns; no override without a reading).

## 2026-12-18 · The forecast data in the world

- The weather request now also asks for this hour's own forecast row (rain and weather code) and the next 10 days (weather word, rain total, chance, high). Same call, same rounded latitude and longitude, still at most every 15 minutes.
- `rain` on the board is the wetter of the instant reading and this hour's row (so a drizzle hour is not missed by an instant "dry"). Later hours are never used: the board shows now, not the future.
- Device Studio, "Weather at the board": a 10-day outlook (day, weather word, high, total mm, chance). It is not part of the device payload.
- Checked at 10:45 Darwin: the model's own rows were dry for this hour (drizzle returns around 12:00; thunderstorms every day from 20 December, about 90 mm on 23 December), so the board correctly stayed dry. The manual "It is raining" button remains for a shower the model misses.
- Tests: 4 new unit tests (this hour's rain, dry hour ignores later hours, no hourly data, outlook).

## 2026-12-18 · Bureau of Meteorology radar

- New `services/radar.ts` (anonymous FTP, own small FTP client) and `shared/lifeos/radar.ts` (PNG reader, pixel mapping, rain at a place). See [Rain radar](RAIN_RADAR.md).
- Order for the board's `rain`: you, then a fresh radar picture, then the forecast. Device Studio shows the radar status and the credit "© Bureau of Meteorology".
- Found live: Berrimah pictures were 65 minutes old (stopped at 00:19 UTC while other radars were current), so the radar was correctly not used and the forecast stayed in charge. The anonymous FTP carries real pictures only when the radar is publishing.
- Not done: the Bureau's terms page was unreadable to automated tools (HTTP 403), so the legal confirmation is open; no other radar sites; no radar picture shown in the app.

## 2026-12-18 · The living vision board (web simulator first)

- The pet's world now shows your purposes as scenery, now and then, in the low haze: a university, a developer workspace, your own business, your future home, a gym and trail, a quiet sunrise. One short reminder at the bottom ("Remember why you started." between the others; faith lines only if faith is one of your purposes; rest lines at night). When a Remember Your Why reminder is open, a card shows the purpose picture, its name and the line the board speaks. See [Vision board](VISION_BOARD.md).
- Reuses `retrievePurpose`, the reminder and the world scene. No new agent, score, dashboard, table or migration. Device state gains an optional `vision` (two small numbers).
- Verified by drawing the real scene in headless Chrome (all six pictures; day, evening, night; reminder cards; no-faith case; no-vision case unchanged).
- Tests: 14 unit, 1 database test; one existing key-list test now expects `vision` (the seeded goals are real purposes).
- Not done: the firmware port (the board ignores the field), the memory and frame-time check on the board, any push.

