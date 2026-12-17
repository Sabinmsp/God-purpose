# Endless Journey: Little Darwin

The world on the board is a miniature pixel-art **Darwin, Northern Territory**. After 10 seconds without a **button press** the dashboard gives way to a landscape that scrolls past the apricot poodle while it walks, runs, sits, plays, watches birds, chases butterflies, stretches, rests in the shade and sleeps. Nothing is a recorded animation: the scenery is **generated from a seed** while it scrolls, and the dog's behaviour is a small state machine. Press either button and the dashboard returns; that press does nothing else.

This builds on [Living World](./LIVING_WORLD.md) (modes, mini-you, unlocks). Everything in that document still holds; this one describes what moves.

## The seed

The seed is today's date (`device-state.date`). The same day always makes the same landscape, weather and creature timing, on the board and in the simulator. In the simulator you can type any seed (a date or any word) or press "New world".

## Layers (back to front) and how fast they move

| Layer | Speed (1.0 = the dog's pace) | Made from |
|---|---|---|
| Sky, sun / moon, stars | still | time of day |
| Clouds | their own speed (4 to 13 px/s), independent of the dog | `cloudSpec(seed, i)`; more of them when cloudy |
| Far layer: a low tree line (Esplanade), the sea (Mindil), the harbour with a skyline and boats (Waterfront), a tall canopy (Botanic) | 0.10 | `farTop`, `buildingInCell`, `boatInCell`; waves and the sun's golden path on the water |
| Low layer: dunes, shrubs, lawns | 0.25 | `hillTop` |
| Far trees (palms, rain trees, bananas, ferns, bushes) | 0.50, smaller | one per 30 px cell, if the dice say so (`treeInCell`) |
| Ground (lawn, sand with foam, boardwalk planks), flowers, shells, tufts | 1.00 | `detailInCell`, 10 px cells |
| Near trees | 1.00 | one per 38 px cell |
| Park furniture: benches, lamps, shelters, market stalls with string lights, beach umbrellas, driftwood, café tables, bollards, ponds with lily pads, signs, flower beds | 1.00 | `propInCell`, 96 px cells |
| Camp (home, mini-you, chest, books, tree) | 1.00, every 1100 px | where the dog goes home to rest |
| The dog | fixed on screen | the existing poodle sprite (1.0x), unchanged |
| Foreground grass | 1.40 | `hash32` |
| Birds, butterflies, rain | their own motion | seeded timing |

No tree, flower or rock is stored. For any distance the scene asks "what is in this cell?" and gets the same answer every time, which is what a seed means.

## The four places and the two seasons

Each stretch of 1300 px is one place. The places come in **rounds**: a round visits all four exactly once in a seeded random order, and a round never starts with the place the last one ended on, so you never see the same place twice in a row. A 150 px blend changes colours and the shape of the far layer gradually. No place needs an unlock any more.

| Place | What you see |
|---|---|
| Darwin Esplanade | Lawn, a low tree line, tall palms and rain trees, benches, lamps, shelters, a narrow path |
| Mindil Beach | Sand with foam at the water's edge, a wide sea with sailing boats, palms, a beach umbrella, **market stalls with string lights at dusk**, and a big warm sunset over the water |
| Darwin Waterfront | A harbour with a city skyline (windows light up at night), boats and a ferry, a boardwalk, café tables, bollards, palms |
| George Brown Botanic Gardens | Dense canopy, ferns and bananas, ponds with lily pads and lotus, flower beds in frangipani white, hibiscus red and bougainvillea magenta, more butterflies and parrots |

Darwin has two seasons, not four (`seasonOfMonth` in `worldGen.ts`; the board reads the month from the app's date):

| | Wet season (November to April) | Dry season (May to October) |
|---|---|---|
| Land | Lush, saturated greens | Golden grass, dustier leaves |
| Sky | Humid haze, big towering clouds, one extra cloud | Crisper air, sunsets pushed toward deep smoky orange |

The simulator can force Wet or Dry. Rain and storms are not tied to the season: they come from the **real** weather only.

## Real weather (not random)

The world follows the weather outside. The app (Mac) fetches it from [Open-Meteo](https://open-meteo.com) for the configured place (default **Darwin**; `LIFEOS_WEATHER_LAT/LON` in `.env.local`) every 15 minutes, keeps the last good answer in a cache, and puts a small `weather` object in the device state. The board never fetches weather and nothing is requested while drawing. If the internet is gone the cached reading is used and marked **stale** after 45 minutes (the temperature turns amber with a "?"); with no reading at all the world is calm and clear and the header shows "--".

| Real weather | The little world |
|---|---|
| Sunny | Bright colours, sun, birds and butterflies |
| Cloudy | Grey clouds, softer light |
| Light rain | Raindrops, ripples and puddles that grow while it rains and dry out slowly |
| Heavy rain | The dog walks home and sits under a tarp roof |
| Thunderstorm | Dark sky, flashes of lightning, the dog lies in its little house with a lit window |
| Windy | Crowns sway, grass leans, up to 14 leaves blow across, clouds and rain move faster and slant with the wind |
| Sunrise | The dog wakes up and stretches (it sleeps from two hours after sunset until just before sunrise) |
| Sunset | Golden light and slower walking in the hour before sunset |
| Night | Stars, moon with a faint glow, fireflies, a sleeping dog, a lit window |

The place is Darwin and the time zone is `Australia/Darwin` (UTC+9:30, no daylight saving) whenever the configured place is the default; any other place uses the forecast service's own time zone (`LIFEOS_WEATHER_TZ` can name one). Sunrise, sunset and day or night come from the real sun times of the place, not from fixed hours. The sun rises out of and sets into the horizon (at Mindil: into the sea, with a golden path on the water). Changes in the weather **glide** over a few seconds. Trees, birds, butterflies, walking and details stay seeded and random, so the world never looks identical.

### Where each part lives

| Part | TypeScript (simulator) | Board (C++) |
|---|---|---|
| WeatherService + cache | `services/weather.ts` (Mac only) | n/a: the board only reads `weather` |
| WeatherState | `lib/shared/lifeos/weather.ts`, `journey/weatherEnv.ts` | `src/journey/weather_env.h` |
| DayNightCycle | `journey/dayNight.ts` | `src/journey/day_night.h` |
| ParticleSystem (rain, leaves, fireflies) | `journey/particles.ts` | `src/journey/particles.h` |
| PoodleBehaviourController | `journey/dogFsm.ts` (`shelter` input) | `src/journey/dog_fsm.h` |
| EnvironmentRenderer | `worldScene.ts` | `src/world_scene.h` |

Particles are pure functions of (seed, index, time), so there are no particle arrays to allocate. Rain is at most 45 drops, leaves 14, fireflies 8.

### Actual versus simulated

A made-up weather must never pass for the real one. In the simulator a banner above the screen says **ACTUAL weather** (with its age, from Open-Meteo) or **SIMULATED weather**, and on the screen itself (simulator and board) a pretend temperature reads `30C sim` in pink; the real one is blue, an old one amber with "?", none "--". When Open-Meteo cannot be reached the board keeps showing the cached actual reading (marked old after 45 minutes); it never replaces it with a simulation by itself.

### Simulator

The Living World simulator has: place buttons (Esplanade, Mindil Beach, Waterfront, Botanic Gardens, or the automatic journey), a season switch, and **Little Darwin shortcuts**: Current weather snapshot (the real reading), Tropical rain, Thunderstorm, Mindil Beach sunset, Dry season day, Darwin at night. Under them are the "Pretend weather outside" buttons (Sunny, Cloudy, Light rain, Heavy rain, Thunderstorm, Windy), sliders for temperature and wind, wind direction, "data is old" and "no weather data", and time presets. "Use my real data" shows what the board is really getting.

## What the header shows

Only small text: the real local time, the outside temperature, the current or next task (with the countdown during a focus session), and in the right corner two things that alternate every 5 seconds: today's score and **Goal N%**, the progress of your tuition vault toward its target. It is a **percentage only**; the device never receives an amount of money (`world.goal`, see the [device contract](./DEVICE_CONTRACT.md)). With no vault the corner stays on the score.

## The dog (`journey/dogFsm.ts`, board: `src/journey/dog_fsm.h`)

| State | World speed | When |
|---|---|---|
| walk | 14 px/s | most of the time |
| run | 34 px/s | now and then |
| sit | 0 | resting for a few seconds; also **watching birds**: when a flock crosses the sky a walking dog sometimes stops to look |
| rest | 0 | lying in the shade of a beach parasol for 8 to 14 seconds; about three times as likely on a hot, sunny day (30C or more), then a stretch |
| play | 26 px/s | only with the ball unlocked: bounces a ball |
| chase | 30 px/s | a butterfly is close (a small chance each moment) |
| stretch | 0 | after sleeping or now and then |
| sleep | 0 | night: it walks home first, then lies down |
| celebrate | 0 | a task was really completed (confetti, hearts) |

Choices are weighted and timed by a seeded random stream, so it is lively but not jittery. Real life overrides the dice: a running focus session or the night sends the dog **home** (it walks to the next camp, the camera stops exactly there), and it stays calm. A verified distraction still makes the dog playfully grumpy.

## Same world on the board and in the browser

`src/journey/rng.h`, `world_gen.h` and `dog_fsm.h` are integer-only copies of the TypeScript in `src/components/os/journey/`. `tests/unit/journey-vectors.json` holds numbers produced by the TypeScript (hashes, noise, trees, puddles, sky colours for real sun times, weather to scene numbers and smoothing, particles, 3000 steps of the dog's behaviour for several seeds including shelter, birds and heat; props, boats and buildings; the order of the four places). `tests/unit/journey.test.ts` checks the TypeScript against it; `test/host/journey_test.cpp` checks the C++ against the same numbers (1329 checks). If either side drifts, one of them fails.

## Performance on the board (measured, `p` test key)

About 12 ms to draw (the same in every kind of weather) and 14 ms to push to the screen per frame, so the loop is limited by its 50 ms pacing: 20 frames per second, inside the 15 to 25 target. Free memory stays constant (no allocation per frame); everything lives in fixed-size structures. Buttons, the focus timer and USB/Wi-Fi sync are polled between frames, so none of them wait for the animation.

## Test keys (serial, 115200)

`w` world now, `j` travel 450 px ahead, `k` skip to the next camp, `f` force the next dog state (walk, run, sit, play, chase, stretch, sleep, celebrate, rest), `b` birds, `y` butterfly, `W` cycle pretend weather (sunny, cloudy, light rain, heavy rain, storm, windy; the header says "sim"), `S` Wet / Dry / automatic, `T` +2 hours, `B` cycle place (Esplanade, Mindil, Waterfront, Botanic), `u` unlock everything, `d` cycle what mini-you does, `h` +6 hours, `p` print timings, `s` screenshot.

## Honest limits

- The poodle has no separate "stretch" or "sit up" sprite; stretch is the lying pose for a moment, then sitting. Play, chase and run reuse the trot with a hop. New sprites would be a separate step.
- The board's weather and creatures are decorative. Nothing here is a claim about you.
- The dog still has no new sprites. "Watching birds" is the sitting pose while a flock is overhead, and "resting in the shade" is the lying pose under a parasol drawn over it; there is no head-turning animation. Playing with the ball still needs the ball unlock (a real completed focus session), so on a brand-new account the dog never plays with a ball.
- "Resting under shelter" is limited to three honest cases: heavy rain (tarp roof), thunderstorm (its little house) and the new parasol rest. The dog does not walk under the pavilions and stalls in the background; those are scenery.
- Weather and places are decorative. Real Darwin landmarks are suggested by their character (esplanade, beach, harbour skyline, gardens), not copied building by building.
- Open-Meteo's free service is meant for non-commercial use; check its terms if this ever becomes more than a personal project.
