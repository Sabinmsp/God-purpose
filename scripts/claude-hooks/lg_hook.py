#!/usr/bin/env python3
"""Claude Code hook -> Little Darwin / Four Wins (Life Guardian).

Registered for Claude Code hook events by `node scripts/lg-hooks.mjs install`. Claude Code runs this script
with the event as JSON on stdin. It reduces it to the few facts the dashboard needs and posts them to the app
on THIS Mac (127.0.0.1) with a one-second limit.

What it sends:   event name, session id, the project FOLDER NAME, a tool CATEGORY (read, edit, test, run ...),
                 the MCP server name for MCP tools, a notification type, and the session title if Claude gave one.
What it never sends: your prompts, shell commands, file paths, tool arguments or output, transcripts, anything
                 from the conversation. (The command is read here only to tell "a test" from "some command".)

It can never interrupt Claude: it always exits 0, prints nothing, and gives up quickly when the app is not
running. It does nothing unless ALL of these hold:
  - ~/.life-guardian/hook-secret exists (made by `lg-hooks.mjs init`) and ~/.life-guardian/disabled does not
  - the project folder is listed in ~/.life-guardian/projects (`lg-hooks.mjs allow <folder>`)
Environment: LG_HOME (default ~/.life-guardian), LG_URL (default http://127.0.0.1:3000/api/os/agent-events)
"""
import json, os, re, sys, urllib.request

HOME = os.environ.get("LG_HOME") or os.path.join(os.path.expanduser("~"), ".life-guardian")
URL = os.environ.get("LG_URL", "http://127.0.0.1:3000/api/os/agent-events")
EVENTS = {"SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest",
          "Notification", "SubagentStart", "SubagentStop", "Stop", "SessionEnd"}
TEST = re.compile(r"(?:^|[\s;&|(])(?:vitest|jest|pytest|mocha|tsc|eslint|ruff|mypy|go\s+test|cargo\s+(?:test|check|clippy)|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|lint|typecheck|check|evals?)|npx\s+(?:vitest|jest|tsc|eslint)|pio\s+(?:test|run)|bash\s+\S*test\S*|zsh\s+\S*test\S*)\b")

def category(data):
    tool = data.get("tool_name") or ""
    if tool in ("Read", "NotebookRead"): return "read", None
    if tool in ("Grep", "Glob", "LS"): return "search", None
    if tool in ("WebFetch", "WebSearch"): return "web", None
    if tool in ("Edit", "Write", "NotebookEdit", "MultiEdit"): return "edit", None
    if tool in ("Task", "Agent"): return "agent", None
    if tool.startswith("mcp__"):
        return "mcp", (tool.split("__") + ["", ""])[1][:40] or None
    if tool == "Bash":
        cmd = ((data.get("tool_input") or {}).get("command") or "")[:2000]   # read here, never sent
        return ("test" if TEST.search(cmd) else "run"), None
    return ("other" if tool else None), None

def allowed(project_dir):
    try:
        for line in open(os.path.join(HOME, "projects"), encoding="utf-8"):
            p = line.strip()
            if p and not p.startswith("#"):
                p = os.path.realpath(os.path.expanduser(p))
                if project_dir == p or project_dir.startswith(p.rstrip("/") + "/"):
                    return True
    except OSError:
        pass
    return False

def main():
    if os.path.exists(os.path.join(HOME, "disabled")): return
    try:
        secret = open(os.path.join(HOME, "hook-secret"), encoding="utf-8").read().strip()
    except OSError:
        return
    if len(secret) < 32: return
    try:
        data = json.load(sys.stdin)
    except ValueError:
        return
    name = data.get("hook_event_name")
    if name not in EVENTS: return
    project_dir = os.path.realpath(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or "")
    if not project_dir or not allowed(project_dir): return
    out = {"event": name, "session": str(data.get("session_id") or "unknown")[:80], "project": (os.path.basename(project_dir) or "project")[:40]}
    cat, server = category(data)
    if cat and name in ("PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest"):
        out["category"] = cat
        if server: out["tool"] = server
    if name == "Notification" and data.get("notification_type"):
        out["note"] = re.sub(r"[^a-z_]", "", str(data["notification_type"]).lower())[:40]
    title = data.get("session_title")
    if isinstance(title, str) and title.strip():
        out["title"] = title.strip()[:60]
    req = urllib.request.Request(URL, data=json.dumps(out).encode(), method="POST",
                                 headers={"Authorization": "Bearer " + secret, "Content-Type": "application/json", "Origin": "http://127.0.0.1:3000"})
    urllib.request.urlopen(req, timeout=1).read(64)

if __name__ == "__main__":
    try:
        main()
    except BaseException:   # telemetry must never be able to hurt Claude Code
        pass
    sys.exit(0)
