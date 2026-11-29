import { describe, expect, it } from "vitest";
import { TOOL_SPECS } from "@/lib/server/ai/tools";
import { darwinHm, darwinInstant, missedScheduledDays, nextDueAt, pickFocus, suggestSize, withinReminderHours } from "@/lib/shared/coach";

const WEEKDAYS = [1, 2, 3, 4, 5];

describe("reminder times (Darwin, UTC+09:30, no daylight saving)", () => {
  it("turns a Darwin date and time into the right instant", () => {
    expect(darwinInstant("2026-11-30", "19:30").toISOString()).toBe("2026-11-30T10:00:00.000Z");
    expect(darwinInstant("2026-11-30", "06:00").toISOString()).toBe("2026-11-29T20:30:00.000Z");
    expect(darwinHm(new Date("2026-11-30T10:00:00Z"))).toBe("19:30");
  });

  it("finds the next scheduled weekday after now", () => {
    const sched = { daysOfWeek: WEEKDAYS, remindAt: "19:30" };
    // Monday noon → Monday 19:30
    expect(nextDueAt(sched, darwinInstant("2026-11-30", "12:00"))!.toISOString()).toBe(darwinInstant("2026-11-30", "19:30").toISOString());
    // Monday 19:30 exactly → Tuesday (strictly after)
    expect(nextDueAt(sched, darwinInstant("2026-11-30", "19:30"))!.toISOString()).toBe(darwinInstant("2026-12-01", "19:30").toISOString());
    // Friday evening → skips the weekend to Monday
    expect(nextDueAt(sched, darwinInstant("2026-12-04", "21:00"))!.toISOString()).toBe(darwinInstant("2026-12-07", "19:30").toISOString());
    expect(nextDueAt({ daysOfWeek: [], remindAt: "19:30" }, new Date())).toBeNull();
  });

  it("only allows reminders between 06:00 and 22:30", () => {
    expect(withinReminderHours("06:00")).toBe(true);
    expect(withinReminderHours("22:30")).toBe(true);
    expect(withinReminderHours("22:31")).toBe(false);
    expect(withinReminderHours("05:59")).toBe(false);
  });
});

describe("resuming after missed days", () => {
  it("counts scheduled days with nothing done, not weekends or today", () => {
    // Last step Monday; today Thursday → Tue and Wed were missed.
    expect(missedScheduledDays(WEEKDAYS, "2026-11-30", "2026-11-30", "2026-12-03")).toBe(2);
    // Last step Friday; today Monday → the weekend wasn't scheduled.
    expect(missedScheduledDays(WEEKDAYS, "2026-12-04", "2026-11-30", "2026-12-07")).toBe(0);
    // Nothing done yet: count from the day the goal was set.
    expect(missedScheduledDays(WEEKDAYS, null, "2026-11-30", "2026-12-02")).toBe(2);
  });
});

describe("matching the step to the day", () => {
  it("offers the smaller step on low energy or low focus", () => {
    expect(suggestSize(null)).toBe("full");
    expect(suggestSize({ energy: 4, focus: 80 })).toBe("full");
    expect(suggestSize({ energy: 2, focus: null })).toBe("small");
    expect(suggestSize({ energy: null, focus: 30 })).toBe("small");
  });

  it("puts first the pillar not won today, then the one left longest", () => {
    expect(
      pickFocus([
        { pillar: "mental", lastDone: "2026-11-29", wonToday: false },
        { pillar: "physical", lastDone: null, wonToday: true },
        { pillar: "financial", lastDone: "2026-11-20", wonToday: false },
      ]),
    ).toBe("financial");
    expect(pickFocus([])).toBeNull();
  });
});

describe("tool definitions sent to the model", () => {
  it("are strict-compatible JSON schemas: closed objects, every field required, no unsupported limits", () => {
    expect(TOOL_SPECS.map((t) => t.name)).toEqual(["read_pillar", "save_goal", "set_next_step", "schedule_reminder", "record_completion", "suggest_mission", "remember"]);
    for (const t of TOOL_SPECS) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.inputSchema.additionalProperties).toBe(false);
      expect([...t.inputSchema.required].sort()).toEqual(Object.keys(t.inputSchema.properties).sort());
      expect(JSON.stringify(t.inputSchema)).not.toMatch(/"(minimum|maximum|minLength|maxLength|pattern|minItems|maxItems|\$schema)"/);
      expect(t.description.length).toBeGreaterThan(40);
    }
  });
});
