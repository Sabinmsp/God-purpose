# Four Wins Life OS

A second set of screens inside Four Wins, at `/os`. It answers: where am I today, what have I done, what matters next, and what is quietly getting in the way.

**Phases 1 to 5 are built. Phase 6 (the physical board) is a written contract only.** Nothing here needs the ESP32, a paid AI account, or the internet.

## Run it on the Mac

    npm run db:migrate       # adds the Life OS tables to your local database (additive)
    npm run context:import   # optional: loads context/me.md as unconfirmed context
    npm run dev -- -H 127.0.0.1 -p 3000     # then open http://localhost:3000/os

Log in with your local Four Wins account. Forgot the password: `npm run setup`.
`FW_HOME=dashboard` in `.env.local` makes `/` open the dashboard; the game stays at `/?game=1`.
`.env.local` and `context/me.md` are ignored by Git.

If `next dev` or `next build` stops and prints a "known security vulnerability" notice, run the same command again; it continues. The notice is real (Next.js 16.4.3, fixed in 16.5.1): see [Security](SECURITY.md).

## Pages

| Page | What it is for |
|---|---|
| Today | Score, path to 100, next action, timer, commitments, suggestions from the helpers, the virtual poodle screen |
| Goals | Your real goals and the daily missions linked to them (read-only, edit in the game) |
| Daily review | The day from facts: accomplished, remaining, where time went, facts vs interpretations, ideas for tomorrow |
| Agents | The five helpers: what each can read, what it suggested and why, every run, tokens and cost |
| Activity | Computer time by category (ActivityWatch, local), corrections, pause and delete |
| Memory | Everything remembered about you, in layers. Edit, delete, approve, export |
| Life context | Facts you confirm about yourself |
| Purpose | The six reasons you work, the reminder rules, a simulated preview |
| Device Studio | The future ESP32's contract, a bigger virtual board, device tokens |
| Settings | Distraction budget, nudge timing, quiet hours, score weights |

## What works

- Score out of 100, calculated from facts, with how each part was measured ([Scoring](SCORING.md))
- Focus timer stored as timestamps; survives reloads and closed laptops
- **Activity**: ActivityWatch minutes classified into learning / building / career / admin / personal / entertainment / distraction / unknown. Off until you switch it on. Unknown is never a penalty.
- **Focus recovery**: only during a running focus session, a calm nudge with Resume / Planned break / Change task / Dismiss. The poodle goes grumpy while you drift and wags when you are back.
- **Five agents** (Life Manager, Mental, Physical, Spiritual, Financial) that read your data through read-only tools and *suggest*. Nothing changes until you accept ([Agent harness](AGENT_HARNESS.md))
- Runs on plain rules with no model. A model is optional and used for three small jobs only (task steps, the evening reflection, the desk pet's tips)
- **Memory** in five layers, daily reviews, weekly pattern candidates that you approve, feedback that mutes what you keep dismissing
- **Evaluations**: ten realistic days scored on seven measures ([Evaluations](EVALUATIONS.md))

## Not yet, or honestly limited

- The physical ESP32 (contract and tokens only; nothing flashed or connected)
- Browser tab names need the ActivityWatch browser extension. Without it, browsers count as "a browser"
- Daily reviews can only be written for the current day; earlier days are the ones already stored
- Weekly and monthly objectives are not in the data model; goals use target dates and milestones
- Agents do not send messages, spend money, or change schedules. There are no such tools on purpose
- Nothing is deployed. All of this is on the local `life-os` branch

## Docs

[Architecture](ARCHITECTURE.md) · [Data model](DATA_MODEL.md) · [Agent harness](AGENT_HARNESS.md) · [Scoring](SCORING.md) · [Security](SECURITY.md) · [Evaluations](EVALUATIONS.md) · [Device contract](DEVICE_CONTRACT.md) · [Rafa's home screen](RAFA_HOME.md) · [Roadmap](ROADMAP.md) · [Development log](DEVELOPMENT_LOG.md)

Lessons (with exercises): [1 Derived state](LESSON.md) · [2 Activity](LESSON_2_ACTIVITY.md) · [3 Harness](LESSON_3_HARNESS.md) · [4 Memory](LESSON_4_MEMORY.md) · [5 Reliability](LESSON_5_RELIABILITY.md)
