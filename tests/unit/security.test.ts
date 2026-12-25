import { execSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".next", ".git", "test-results", "context"].includes(name)) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const files = walk(ROOT);
const read = (p: string) => readFileSync(p, "utf8");

describe("secrets and private data stay out of the repository", () => {
  const SECRET = [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bey[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/];
  it("no API key, token or private key in any markdown, source or config file", () => {
    const hits = files
      .filter((f) => /\.(md|ts|tsx|json|mjs|sql|css|example)$/.test(f) && !f.endsWith("package-lock.json") && !f.includes("tests/unit/security.test.ts") && !f.includes("tests/unit/harness.test.ts"))
      .filter((f) => SECRET.some((re) => re.test(read(f))));
    expect(hits).toEqual([]);
  });
  it("environment files and personal context are git-ignored", () => {
    const ignore = read(path.join(ROOT, ".gitignore"));
    expect(ignore).toMatch(/^\.env/m);
    expect(ignore).toMatch(/^\/?context\/?$/m);
    const tracked = execSync("git ls-files", { cwd: ROOT, encoding: "utf8" }).split("\n");
    expect(tracked.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".example"))).toEqual([]);
    expect(tracked.filter((f) => f.startsWith("context/"))).toEqual([]);
  });
  it(".env.example lists settings but holds no real values for secrets", () => {
    const ex = read(path.join(ROOT, ".env.example"));
    for (const line of ex.split("\n")) {
      const m = /^(LIFEOS_LLM_API_KEY|AUTH_SECRET|ANTHROPIC_API_KEY)\s*=\s*(.+)$/.exec(line.trim());
      if (m) expect(m[2].trim()).toMatch(/^(|""|<.*>|change-me.*|your-.*)$/);
    }
  });
  it("the agent and skill specs contain no credentials or personal facts", () => {
    for (const f of files.filter((f) => f.includes(`${path.sep}lifeos${path.sep}`) && f.endsWith(".md"))) {
      expect(read(f), f).not.toMatch(/password\s*[:=]|api[_-]?key\s*[:=]\s*\S{8,}/i);
    }
  });
});

describe("the tools agents use cannot change anything", () => {
  const tools = read(path.join(ROOT, "src/lib/harness/tools.ts"));
  it("tools.ts imports no service and issues no write", () => {
    expect(tools).not.toMatch(/from "\.\.\/server|from "@\/lib\/server/);
    expect(tools).not.toMatch(/\b(insert|update|delete|drop|alter)\s+(into|from|table|set)\b/i);
    expect(tools).not.toMatch(/\bfetch\(/);
  });
  it("the whole harness folder never reaches the database or the network except through a model provider", () => {
    for (const f of walk(path.join(ROOT, "src/lib/harness")).filter((f) => f.endsWith(".ts"))) {
      const src = read(f);
      expect(src, f).not.toMatch(/from "postgres"|from "\.\.\/server|from "@\/lib\/server/);
      if (!f.endsWith("provider.ts")) expect(src, f).not.toMatch(/\bfetch\(/);
    }
  });
});

describe("every Life OS API route is behind login and same-origin checks", () => {
  const routes = files.filter((f) => f.includes(`${path.sep}api${path.sep}os${path.sep}`) && f.endsWith("route.ts"));
  it("found the routes", () => expect(routes.length).toBeGreaterThan(20));
  it("each exported handler is wrapped in authed()", () => {
    for (const f of routes) {
      const src = read(f);
      // The device-state route is the one deliberate exception: it also accepts a device token,
      // and falls back to authed() for everything else. Its own test covers the token path.
      if (f.endsWith(`device-action${path.sep}route.ts`)) {
        expect(src).toContain("playerFromBearer");
        expect(src).toContain("canControl");
        expect(src).not.toContain("authed(");
        continue;
      }
      // Claude Code hooks are not a browser: they authenticate with the local shared secret, compared in constant
      // time, and the route refuses to run at all when the secret file is missing (hooks off).
      if (f.endsWith(`agent-events${path.sep}route.ts`)) {
        expect(src).toContain("hookSecret()");
        expect(src).toContain("secretMatches(");
        expect(src).toContain("HOOKS_OFF");
        expect(src).not.toContain("authed(");
        continue;
      }
      if (f.endsWith(`device-state${path.sep}route.ts`)) {
        expect(src).toContain("authed(");
        expect(src).toContain("playerFromBearer");
        continue;
      }
      const handlers = [...src.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\s*=\s*(\w+)/g)];
      expect(handlers.length, f).toBeGreaterThan(0);
      for (const h of handlers) expect(h[2], `${f} ${h[1]}`).toBe("authed");
    }
  });
});

describe("tracking never stores what it must not", () => {
  it("no code path reads the clipboard, keystrokes or screenshots", () => {
    const src = files.filter((f) => /\/(lib|app|components)\//.test(f) && /\.(ts|tsx)$/.test(f) && !f.includes("/tests/")).map(read).join("\n");
    expect(src).not.toMatch(/navigator\.clipboard\.read|addEventListener\(["']key(down|press|up)["'][^)]*\).*activity|desktopCapturer|screencapture|getDisplayMedia/);
  });
  it("the activity table has no column for titles or URLs", () => {
    const sql = read(path.join(ROOT, "db/migrations/0009_activity.sql"));
    const table = /create table activity_minutes \(([\s\S]*?)\);/.exec(sql)?.[1] ?? "";
    expect(table).not.toMatch(/title|url|href/i);
  });
  it("the local activity source is only ever read from localhost", () => {
    expect(read(path.join(ROOT, "src/lib/server/lifeos/activitywatch.ts"))).toMatch(/localhost|127\.0\.0\.1/);
  });
});
