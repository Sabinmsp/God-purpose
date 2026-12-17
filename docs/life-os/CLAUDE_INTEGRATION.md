# Claude Code x Little Darwin (V2): status so far

Goal: the board and the dashboard show what your Claude Code sessions are really doing, and later share your goals with Claude. Built in small slices. **Phases 1 and 2 are done; 3 to 5 are not.**

## What exists

| Piece | File | What it does |
|---|---|---|
| Hook script | `scripts/claude-hooks/lg_hook.py` | Claude Code runs it on 11 events. It sends a tiny, redacted event to the local app. Never blocks Claude (always exit 0, 1 s limit, no output). |
| Installer | `scripts/lg-hooks.mjs` | `init`, `allow <folder>`, `install [--project <folder>]`, `uninstall`, `disable`, `enable`, `status`. |
| State machine | `src/lib/shared/lifeos/agentState.ts` | Pure code: events in, session states out (Offline, Idle, Working, Reading, Editing, Testing, Waiting, Error, Reply complete, Verified). |
| Receiver | `POST /api/os/agent-events` | Needs the secret in `~/.life-guardian/hook-secret`; strict schema. |
| Dashboard feed | `GET/POST /api/os/claude` | Login required. Sessions, events, pin a session, simulation. |
| Page | `/os/claude` ("Claude" in the nav) | Mission Control: sessions, health, recent events, virtual device preview, simulation mode. |

## "Verified" is earned, not assumed

A finished reply is **not** proof of success. When Claude stops, the outcome is:
- **verified**: a test command succeeded *after* the last edit;
- **failed**: the last test command failed;
- **unconfirmed**: anything else (shown as "Ready for review", never as success).

"Verified" here means *a check passed*. It does not mean the task is correct. No XP, money or goal progress is awarded yet (Phase 4).

## What leaves Claude Code (data minimisation)

Only: event name, first 8 characters of the session id, project **folder name**, a tool *category* (read, search, web, edit, test, run, agent, mcp, other), the MCP server name, the notification type, and the session title. The schema is `.strict()`: any other field is rejected.

Never sent: prompts, commands (read locally only to spot test runs), file paths, tool output, transcripts, secrets. Tests in `tests/integration/claude-hooks.test.ts` feed the script a prompt, a command, a path and output and check none of them reach the app.

## Security rules

- Local only: the app listens on 127.0.0.1; the hook posts there.
- The secret (`~/.life-guardian/hook-secret`, mode 0600) lives outside Git. Without it, or with a `disabled` file, the hook does nothing and the endpoint answers 503.
- Opt-in per project: the hook only reports projects listed in `~/.life-guardian/projects`.
- Hooks can never pose as simulations; simulated events are flagged and labelled SIMULATED everywhere.
- The device is display-only. Nothing here lets the board approve a permission request or run a command.
- Events are kept in memory (max 200, 12 sessions); restarting the app forgets them.
- `install` edits `~/.claude/settings.json` (or a project's `.claude/settings.local.json`), backs it up once (`*.lg-backup`), and `uninstall` removes only the entries it added. Existing Claude Code settings and permissions are untouched.
- `Stop` and `SessionEnd` hooks are synchronous (otherwise Claude exiting right away drops them); all others are async.

## Turning it on (not done for you)

```
cd four-wins
node scripts/lg-hooks.mjs init
node scripts/lg-hooks.mjs allow ~/path/to/a/project
node scripts/lg-hooks.mjs install        # or: install --project ~/path/to/a/project
node scripts/lg-hooks.mjs status
```
Restart Claude Code sessions that were already open. Off switch: `disable`. Full removal: `uninstall`.

## Verified against real Claude Code (2.1.348)

Headless runs with project-local hooks delivered SessionStart, UserPromptSubmit, PreToolUse/PostToolUse (read, run), PostToolUseFailure, Stop and SessionEnd. **Not yet seen live:** PermissionRequest, Notification, SubagentStart/Stop (covered by unit tests only).

## Not built yet

- Phase 3: `life-guardian` MCP server and the six `.claude/skills`.
- Phase 4: verified accomplishments into Four Wins / daily progress.
- Phase 5: compact `agent` field in the device contract and the board screens (firmware has ~170 KB of program space left). The summary the board would receive is `deviceAgent()`: under 100 bytes, no money, no paths. The dashboard's virtual device is a preview of those planned screens.
- Baseline to compare against after Phase 5: firmware 87.0% (1,140,017 bytes), free heap 167,932 B, 12 to 15 ms draw + 14 ms push (~20 FPS), device-state ~1.4 KB of the 2000 B limit.
