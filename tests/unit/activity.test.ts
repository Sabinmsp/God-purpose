import { describe, expect, it } from "vitest";
import {
  classify,
  domainOf,
  intersect,
  mergeTimeline,
  summarise,
  toMinuteRows,
  type Interval,
  type MinuteRow,
} from "@/lib/shared/lifeos/activity";
import { detectDistraction, type RecoveryInput } from "@/lib/shared/lifeos/recovery";
import { computeScore, petState, type PetInput, type ScoreInput } from "@/lib/shared/lifeos/score";

const MIN = 60_000;
const T0 = Date.parse("2026-12-15T01:00:00Z");
const iv = (startMin: number, endMin: number, app: string, title = "", domain: string | null = null): Interval => ({
  start: T0 + startMin * MIN,
  end: T0 + endMin * MIN,
  app,
  title,
  domain,
});

describe("classify", () => {
  it("puts coding apps first, even when the project name looks like learning", () => {
    expect(classify({ app: "Code", title: "esp32 tutorial", domain: null })).toBe("building");
  });

  it("does not treat all YouTube as a distraction", () => {
    expect(classify({ app: "Google Chrome", title: "Python tutorial for beginners", domain: "youtube.com" })).toBe("learning");
    expect(classify({ app: "Google Chrome", title: "Funny cats", domain: "youtube.com" })).toBe("entertainment");
    // Without the browser add-on there is no domain, only the window title.
    expect(classify({ app: "Safari", title: "Lecture 3: Agents - YouTube", domain: null })).toBe("learning");
  });

  it("leaves unknown things neutral", () => {
    expect(classify({ app: "SomethingNew", title: "", domain: null })).toBe("unknown");
  });

  it("lets your corrections win", () => {
    const mine = [{ matchType: "site" as const, value: "reddit.com", category: "learning" as const }];
    expect(classify({ app: "Chrome", title: "r/MachineLearning", domain: "reddit.com" }, mine)).toBe("learning");
    expect(classify({ app: "Chrome", title: "", domain: "old.reddit.com" }, mine)).toBe("learning");
    expect(classify({ app: "Chrome", title: "", domain: "reddit.com" })).toBe("distraction");
    expect(classify({ app: "Slack", title: "", domain: null }, [{ matchType: "app", value: "slack", category: "employment" }])).toBe("employment");
  });

  it("survives a broken pattern", () => {
    expect(classify({ app: "x", title: "y", domain: null }, [], [{ category: "career", app: "(" }])).toBe("unknown");
  });
});

describe("timeline", () => {
  it("keeps only the domain of a web address", () => {
    expect(domainOf("https://www.youtube.com/watch?v=abc&t=3#x")).toBe("youtube.com");
    expect(domainOf("file:///Users/me/secret.txt")).toBeNull();
    expect(domainOf("not a url")).toBeNull();
  });

  it("never counts a minute twice when a tab sits inside a browser window", () => {
    const merged = mergeTimeline([iv(0, 10, "Google Chrome", "x")], [iv(2, 5, "", "Funny cats", "youtube.com")]);
    const total = merged.reduce((n, i) => n + (i.end - i.start), 0);
    expect(total).toBe(10 * MIN);
    expect(merged.map((m) => m.domain)).toEqual([null, "youtube.com", null]);
    for (let i = 1; i < merged.length; i++) expect(merged[i].start).toBeGreaterThanOrEqual(merged[i - 1].end);
  });

  it("removes time you were away", () => {
    const active = intersect([iv(0, 10, "Code")], [{ start: T0 + 2 * MIN, end: T0 + 6 * MIN }]);
    expect(active).toHaveLength(1);
    expect(active[0].end - active[0].start).toBe(4 * MIN);
  });

  it("splits events at minute boundaries and caps a minute at 60 seconds", () => {
    const rows = toMinuteRows([{ ...iv(0, 0, "Code"), start: T0 + 30_000, end: T0 + 90_000 }, iv(1, 2, "Code")], () => "building");
    expect(rows.map((r) => [r.minuteStart - T0, r.seconds])).toEqual([[0, 30], [60_000, 60]]);
  });

  it("handles a full day of events quickly", () => {
    const many: Interval[] = Array.from({ length: 40_000 }, (_, i) => ({ start: T0 + i * 2000, end: T0 + i * 2000 + 2000, app: `App${i % 7}`, title: "t", domain: null }));
    const started = performance.now();
    const rows = toMinuteRows(many, (i) => classify(i));
    expect(rows.length).toBeGreaterThan(1000);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

const row = (minute: number, category: MinuteRow["category"], label = "x", seconds = 60): MinuteRow => ({ minuteStart: T0 + minute * MIN, category, label, seconds });

describe("summarise", () => {
  it("counts distraction only outside planned breaks", () => {
    const rows = [row(0, "building"), row(1, "distraction"), row(2, "entertainment"), row(3, "entertainment"), row(4, "inactive")];
    const breaks = [{ start: T0 + 3 * MIN, end: T0 + 4 * MIN }];
    expect(summarise(rows, breaks)).toMatchObject({
      trackedMinutes: 4,
      productiveMinutes: 1,
      distractionMinutes: 2,
      plannedBreakMinutes: 1,
      inactiveMinutes: 1,
    });
  });

  it("counts app switches between neighbouring minutes", () => {
    const s = summarise([row(0, "building", "Code"), row(1, "building", "Terminal"), row(2, "building", "Terminal"), row(3, "building", "Code")]);
    expect(s.switches).toBe(2);
  });
});

const settings = { trackingEnabled: true, thresholdMinutes: 3, cooldownMinutes: 15, quietStartMinute: 1350, quietEndMinute: 420, snoozeUntil: null };
const base = (over: Partial<RecoveryInput> = {}): RecoveryInput => ({
  now: T0 + 10 * MIN,
  localMinute: 12 * 60,
  settings,
  focus: { status: "running", startedAt: T0, taskTitle: "Read about agents" },
  rows: [row(6, "distraction", "reddit.com"), row(7, "distraction", "reddit.com"), row(8, "distraction", "reddit.com"), row(9, "distraction", "reddit.com")],
  breaks: [],
  lastNudgeAt: null,
  lastSyncAt: T0 + 10 * MIN - 30_000,
  ...over,
});

describe("focus recovery", () => {
  it("nudges after the threshold, with a kind message that names the site but no titles", () => {
    const r = detectDistraction(base());
    expect(r).toMatchObject({ distractedNow: true, nudge: true, label: "reddit.com" });
    expect(r.message).toContain("Read about agents");
    expect(r.message).not.toMatch(/shame|lazy|fail/i);
  });

  it.each([
    ["tracking is off", { settings: { ...settings, trackingEnabled: false } }],
    ["no focus session", { focus: null }],
    ["focus session is paused", { focus: { status: "paused" as const, startedAt: T0, taskTitle: null } }],
    ["activity data is stale", { lastSyncAt: T0 }],
    ["planned break", { breaks: [{ start: T0 + 5 * MIN, end: T0 + 20 * MIN }] }],
  ])("stays quiet when: %s", (reason, over) => {
    const r = detectDistraction(base(over));
    expect(r.nudge).toBe(false);
    expect(r.reason).toBe(reason);
  });

  it("doesn't nag: threshold, cooldown, snooze and quiet hours", () => {
    expect(detectDistraction(base({ rows: [row(8, "distraction"), row(9, "distraction")] })).reason).toBe("below threshold");
    expect(detectDistraction(base({ lastNudgeAt: T0 + 5 * MIN })).reason).toBe("cooldown");
    expect(detectDistraction(base({ settings: { ...settings, snoozeUntil: T0 + 30 * MIN } })).reason).toBe("snoozed");
    expect(detectDistraction(base({ localMinute: 23 * 60 })).reason).toBe("quiet hours");
    expect(detectDistraction(base({ localMinute: 6 * 60 })).reason).toBe("quiet hours");
  });

  it("is back on track the minute you return to work, and never penalises time away", () => {
    const back = base({ rows: [row(7, "distraction"), row(8, "distraction"), row(9, "building", "Code")] });
    expect(detectDistraction(back)).toMatchObject({ distractedNow: false, reason: "back on track" });
    const away = base({ rows: [row(6, "distraction"), row(7, "distraction"), row(8, "inactive", "Away")] });
    expect(detectDistraction(away)).toMatchObject({ distractedNow: false, reason: "away from the computer" });
  });
});

describe("score and poodle with real activity", () => {
  const input = (over: Partial<ScoreInput> = {}): ScoreInput => ({ tasks: [], focusMinutes: 0, focusTargetMinutes: 0, balance: null, ...over });

  it("uses your weights, and a measured balance removes the provisional flag", () => {
    const task = { id: "a", title: "t", pillar: "mental" as const, done: true, planned: true, importance: 2, minutes: 15, autoOnly: false };
    const s = computeScore(input({ tasks: [task], balance: { distractionMinutes: 0, budgetMinutes: 60 }, weights: { tasks: 10, wins: 10, focus: 0, balance: 80 } }));
    expect(s.provisional).toBe(false);
    expect(s.score).toBe(93); // 10 + 2.5 + 80 = 92.5 of 100, rounded
    expect(computeScore(input({ tasks: [task], balance: { distractionMinutes: 120, budgetMinutes: 60 } })).parts.find((p) => p.key === "balance")?.earned).toBe(0);
  });

  it("turns grumpy while distracted during focus, and wags again when back", () => {
    const pet = (over: Partial<PetInput>): PetInput => ({ hour: 12, focus: "running", secondsSinceLastWin: null, score: computeScore(input()), tasksDone: 0, focusSessions: 0, balance: null, ...over });
    expect(petState(pet({ distractedNow: true }))).toBe("grumpy");
    expect(petState(pet({ distractedNow: false }))).toBe("focused");
  });
});
