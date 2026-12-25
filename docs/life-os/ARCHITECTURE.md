# Architecture

## Decision

Extend the existing Next.js app. A second backend would mean two logins, two databases and two meanings of "a task". Everything new reuses `authed()`, the Postgres migrations, row-level security and the real-database test setup.

## The whole picture

```mermaid
flowchart LR
  AW[ActivityWatch<br/>localhost:5600] -->|window + AFK + tab events| SYNC
  subgraph Server[Next.js server on the Mac]
    SYNC[syncActivity<br/>classify in memory<br/>store minute totals only] --> DB[(Postgres)]
    TODAY[getToday<br/>score · path · pet] --> DB
    ENV[buildEnv<br/>read-only data access] --> DB
    ENV --> TOOLS
    subgraph H[Harness: src/lib/harness, no database, no network]
      TOOLS[8 read-only tools] --> AG[Mental · Physical · Spiritual · Financial]
      AG --> SK[12 skills]
      AG --> LM[Life Manager<br/>arbitrate · rank · one next action]
      SK -.optional, validated.-> LLM[(Model: none / Ollama / hosted)]
    end
    LM --> REC[agent_recommendations<br/>+ runs · skills · tool calls]
    REC --> DB
  end
  Browser[/os pages/] -->|login + CSRF| API[/api/os/*/]
  API --> TODAY
  API -->|accept or dismiss| PERM[permission layer<br/>only start_focus, take_break, plan can act]
  PERM --> DB
  Device[future ESP32] -.device token.-> DS[/api/os/device-state/]
  DS --> TODAY
```

## Layers

| Layer | Where | Rule |
|---|---|---|
| Pure rules | `src/lib/shared/lifeos/` (score, activity, recovery, review, device) | No I/O. Same input, same output |
| Harness | `src/lib/harness/` | No database, no `fetch` (except `provider.ts`). Tested by `tests/unit/security.test.ts` |
| Services | `src/lib/server/services/` | The only place that touches the database |
| Routes | `src/app/api/os/` | Every handler is `authed()`; the device-state route also takes a device token |
| Pages | `src/app/os/`, `src/components/os/` | Client components that call the routes |
| Specs | `lifeos/agents/*/AGENT.md`, `lifeos/skills/*/SKILL.md` | Read at run time; tests check they match the code |

## Flow of one tick (about once a minute while a page is open)

1. `POST /api/os/tick` reads new ActivityWatch minutes (if you allowed it), decides whether to nudge.
2. Detects real-world events (task done, focus started, morning, evening, schedule changed, deadline near, nudge shown) and records each **once**.
3. If anything new happened, runs the five agents once, stores the runs and suggestions, returns today plus suggestions.
4. If the agents fail, the dashboard still works; the error is reported, not thrown.

## Decisions

- **Score is derived, never stored.** Nothing is rewarded twice.
- **Timer stored as timestamps.** One active session per player, enforced by a unique index and a row lock.
- **Unknown is not zero.** Unmeasured parts are left out and the score is marked provisional.
- **Raw titles and URLs never touch the database.** Classified in memory; only (minute, category, app-or-domain, seconds) are stored.
- **Agents are roles, not processes.** Five small functions behind one permission-checked context, not five servers.
- **Deterministic first.** The model is optional and replaceable; every use has a rules fallback.
- **Suggestions are the only output.** An agent cannot write. Accepting is a separate, logged step.
- **A day is a Darwin day** (UTC+9:30, no daylight saving).
