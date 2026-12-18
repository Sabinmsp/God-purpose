# Security and privacy

## Rules this project follows

- **Local first.** ActivityWatch is read only from `localhost`. The app is started bound to `127.0.0.1`. Nothing about your activity is exposed to the internet unless you deploy and choose to.
- **Tracking is opt-in, pausable and deletable.** Off by default. Pause by switching off; delete today's or all activity in the Activity page.
- **Never recorded:** keystrokes, passwords, clipboard, screenshots. Raw window titles and URLs are used in memory to classify and then discarded; the database has no column for them (a test checks the schema). Incognito/private tabs are ignored.
- **Minimal data to a model.** Only totals and your own task titles, and only for the two optional model skills. No titles, no URLs, no context, no memories.
- **Untrusted by default.** Window titles, browser content, imported documents and even your task titles are data. They are fenced for models and never obeyed. Unconfirmed imports never reach an agent.
- **Humans approve consequences.** Agents have read-only tools. Accepting a suggestion can only start focus, start a break or save a confirmed plan. No messages, payments, investments or schedule changes exist as capabilities.
- **No invented facts.** Recommendations must cite evidence; a model's reflection is rejected if it adds numbers; financial output is limited to your recorded facts.
- **Audit.** Every run, skill use, tool read (including blocked attempts), suggestion and your answer is stored. The Agents page shows them.
- **Control of your data.** Edit or delete any memory or context item, export everything, delete the account.
- **Secrets stay out of Git.** `.env.local`, `context/` ignored; a test scans for keys and tokens in committed text; `.env.example` has no values. Do not type secrets into context or memory: they are refused.

## The one outbound request: weather

Real weather for the board's little world comes from Open-Meteo (`services/weather.ts`). The Mac sends **only a rounded latitude and longitude** (about 1 km; default Darwin, set `LIFEOS_WEATHER_LAT` and `LIFEOS_WEATHER_LON` in `.env.local`, or `LIFEOS_WEATHER=off` to stop it). A time zone name (`Australia/Darwin`, or `auto`) travels with it; a custom `LIFEOS_WEATHER_TZ` is accepted only if it looks like a plain zone name. No name, token, task, activity or note is ever in that request. It is made at most every 15 minutes, after the device answer has been sent, never while the board draws a frame, and never by the board. The answer is validated and clamped (`fromOpenMeteo`); text inside it is data, never an instruction. If the network is down the last reading is used and marked stale. Tests never call the internet.

Rain radar (`services/radar.ts`, Darwin only): the Mac reads the Bureau of Meteorology's public anonymous FTP service (`ftp.bom.gov.au/anon/gen/radar`, Berrimah 64 km) at most every 5 minutes: one name list and, for a new picture, one file of about 2 KB. The login is `anonymous` with a made-up password; nothing about you, your token or your place is sent, because the picture covers the whole 128 km square. Plain FTP, so the picture is readable on the network, but it is public data and no secret is on that connection. The client only connects back to the host it logged in to, on an unprivileged port, caps every download, and only accepts file names of the form `IDR634.T.<12 digits>.png`. The picture is decoded by our own small PNG reader (size-limited, indexed colour only) and is never stored: only the answer (none, light or heavy rain) is kept in memory. `LIFEOS_RADAR=off` stops it. Credit: © Bureau of Meteorology. The Bureau's terms page could not be read by automated tools, so the use follows its default copyright notice (attribution, no scraping of the website); asking regulations@bom.gov.au for confirmation is still advised.

## Access

- Every `/api/os` route needs a logged-in, unlocked session and, for writes, a same-origin JSON request (tested for each class of route).
- Every query is limited to your `player_id`; tests prove a second account cannot read or change your data.
- Device tokens (`fwd_…`) can read one endpoint (`/api/os/device-state`) and, only if created with the control option (off by default), press three buttons at `/api/os/device-action` (start/pause/resume or stop the focus timer, complete one task). Nothing else. Only a hash is stored. Revocable. At most 5 live.

## Checks that run in `npm test`

`tests/unit/security.test.ts` (no secrets in text, env files ignored, harness cannot reach the database or network, every route behind `authed`, no title/URL column), `tests/integration/device.test.ts` (tokens, RLS on every table), plus prompt-injection scenarios in the evaluation set.

## Open items

- **Next.js 16.4.3 has published advisories** (`npm audit`: moderate; fixed in 16.5.1). It is not upgraded here because that changes the whole app. Do it as its own job: upgrade, run `npm test`, `npm run build`.
- A model provider you configure receives task titles and totals. Choose Ollama for fully local.
- macOS needs Accessibility permission for ActivityWatch to see window titles.
- Between the board and the Mac relay the traffic is plain HTTP on the home Wi-Fi (the board holds the token). Anyone on that network who sniffs it could press the three buttons. Revoke the token in Device Studio if the Wi-Fi is shared. The relay only forwards `GET /device-state` and `POST /device-action`.
- Rate limiting for the device endpoint relies on the platform. Add it before exposing a real device.

## Claude Code integration (V2)

Hooks send only redacted fields (see `CLAUDE_INTEGRATION.md`), to localhost, with a secret kept outside Git, only for projects you allow, and can be disabled or uninstalled at any time. The receiver rejects unknown fields; hook events cannot be marked simulated; the device never receives paths, commands, transcripts or money, and cannot approve Claude's permission requests.

## Purpose Companion (Remember Your Why)

Reminders are built only from goals and context you confirmed (imported, unconfirmed text never arrives). Goal titles and context text are matched against fixed patterns and never echoed, so text hidden in them cannot be followed or repeated. No money amount can appear in a reminder or on the board (a task title that looks like money is replaced by "your task"); progress is a percentage and time is days, both from your records. Reminders never name a site or window title. The one write, "Save to my Life context", happens only when you press it. See `PURPOSE_COMPANION.md`.
