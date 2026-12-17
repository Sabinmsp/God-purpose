#!/usr/bin/env node
// Little Darwin x Claude Code: set up, turn on/off and remove the Claude Code hooks.
//
//   node scripts/lg-hooks.mjs init                 make ~/.life-guardian/ and the shared secret (readable only by you)
//   node scripts/lg-hooks.mjs allow <folder>       let hooks report from this project (nothing is reported from any other)
//   node scripts/lg-hooks.mjs disallow <folder>
//   node scripts/lg-hooks.mjs install [--project <folder>]   add the hooks to Claude Code settings:
//                                                  default ~/.claude/settings.json (every project), or
//                                                  <folder>/.claude/settings.local.json (that project only)
//   node scripts/lg-hooks.mjs uninstall [--project <folder>]  remove ONLY our hooks, keep everything else
//   node scripts/lg-hooks.mjs disable | enable     one switch: nothing is sent while disabled
//   node scripts/lg-hooks.mjs status
//
// Our hook entries are recognised by "lg_hook.py" in the command, so uninstall never touches yours.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = process.env.LG_HOME ?? join(homedir(), ".life-guardian");
const HOOK = join(dirname(fileURLToPath(import.meta.url)), "claude-hooks", "lg_hook.py");
const EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest", "Notification", "SubagentStart", "SubagentStop", "Stop", "SessionEnd"];
const isOurs = (h) => JSON.stringify(h ?? {}).includes("lg_hook.py");

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };
const settingsPath = () => { const p = flag("--project"); return p ? join(resolve(p), ".claude", "settings.local.json") : join(homedir(), ".claude", "settings.json"); };
const projectsFile = join(HOME, "projects");
const readProjects = () => (existsSync(projectsFile) ? readFileSync(projectsFile, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")) : []);
const writeProjects = (list) => writeFileSync(projectsFile, `# Folders whose Claude Code sessions may report to Little Darwin (one per line)\n${list.join("\n")}\n`, { mode: 0o600 });

function loadSettings(path) {
  if (!existsSync(path)) return {};
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { console.error(`Cannot read ${path} as JSON; not touching it.`); process.exit(1); }
}
function saveSettings(path, obj) {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path) && !existsSync(`${path}.lg-backup`)) copyFileSync(path, `${path}.lg-backup`); // the first change keeps a backup
  writeFileSync(path, `${JSON.stringify(obj, null, 2)}\n`);
}
function strip(settings) {
  for (const ev of Object.keys(settings.hooks ?? {})) {
    settings.hooks[ev] = (settings.hooks[ev] ?? []).map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !isOurs(h)) })).filter((g) => (g.hooks ?? []).length > 0);
    if (settings.hooks[ev].length === 0) delete settings.hooks[ev];
  }
  if (settings.hooks && Object.keys(settings.hooks).length === 0) delete settings.hooks;
  return settings;
}

switch (cmd) {
  case "init": {
    mkdirSync(HOME, { recursive: true, mode: 0o700 });
    const f = join(HOME, "hook-secret");
    if (!existsSync(f)) { writeFileSync(f, randomBytes(32).toString("hex"), { mode: 0o600 }); console.log(`Created ${f} (only you can read it).`); }
    else console.log("The secret already exists.");
    chmodSync(f, 0o600);
    if (!existsSync(projectsFile)) writeProjects([]);
    console.log(`Next: node scripts/lg-hooks.mjs allow <project folder>, then install.`);
    break;
  }
  case "allow": {
    if (!rest[0]) { console.error("Give a project folder."); process.exit(1); }
    mkdirSync(HOME, { recursive: true, mode: 0o700 });
    const dir = realpathSync(resolve(rest[0]));
    writeProjects([...new Set([...readProjects(), dir])]);
    console.log(`Allowed: ${dir}`);
    break;
  }
  case "disallow": {
    const dir = resolve(rest[0] ?? "");
    writeProjects(readProjects().filter((p) => p !== dir && p !== (existsSync(dir) ? realpathSync(dir) : dir)));
    console.log(`Removed: ${dir}`);
    break;
  }
  case "install": {
    if (!existsSync(join(HOME, "hook-secret"))) { console.error("Run `node scripts/lg-hooks.mjs init` first."); process.exit(1); }
    const path = settingsPath();
    const settings = strip(loadSettings(path)); // idempotent: remove ours, then add
    settings.hooks ??= {};
    for (const ev of EVENTS) {
      settings.hooks[ev] ??= [];
      // exec form (no shell) and a 3 second limit (the script itself gives up after 1 second). Busy events run in the
      // background so they can never slow Claude down; the two end-of-work events wait (about 50 ms) because a
      // background hook can be cut off when Claude exits right after them, and "finished" is the event that matters.
      const wait = ev === "Stop" || ev === "SessionEnd";
      settings.hooks[ev].push({ hooks: [{ type: "command", command: "python3", args: [HOOK], timeout: 3, ...(wait ? {} : { async: true }) }] });
    }
    saveSettings(path, settings);
    console.log(`Installed ${EVENTS.length} hooks in ${path}\nAllowed projects: ${readProjects().join(", ") || "none yet (nothing will be reported)"}\nRestart Claude Code sessions (or open /hooks) to load them. Remove with: node scripts/lg-hooks.mjs uninstall${flag("--project") ? ` --project ${flag("--project")}` : ""}`);
    break;
  }
  case "uninstall": {
    const path = settingsPath();
    if (!existsSync(path)) { console.log(`Nothing at ${path}.`); break; }
    saveSettings(path, strip(loadSettings(path)));
    console.log(`Removed our hooks from ${path} (a backup of the original is ${path}.lg-backup).`);
    break;
  }
  case "disable": mkdirSync(HOME, { recursive: true, mode: 0o700 }); writeFileSync(join(HOME, "disabled"), "1"); console.log("Disabled: nothing is sent until `enable`."); break;
  case "enable": rmSync(join(HOME, "disabled"), { force: true }); console.log("Enabled."); break;
  case "status": {
    const user = join(homedir(), ".claude", "settings.json");
    const has = (p) => existsSync(p) && JSON.stringify(loadSettings(p).hooks ?? {}).includes("lg_hook.py");
    console.log(`secret:   ${existsSync(join(HOME, "hook-secret")) ? "yes" : "no (run init)"}`);
    console.log(`switch:   ${existsSync(join(HOME, "disabled")) ? "DISABLED" : "on"}`);
    console.log(`projects: ${readProjects().join(", ") || "none allowed"}`);
    console.log(`hooks in ${user}: ${has(user) ? "installed" : "not installed"}`);
    break;
  }
  default: console.log("Usage: node scripts/lg-hooks.mjs init | allow <folder> | disallow <folder> | install [--project <folder>] | uninstall [--project <folder>] | disable | enable | status");
}
