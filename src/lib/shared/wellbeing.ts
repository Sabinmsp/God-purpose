import { z } from "zod";
import { isValidDate } from "./time";

/** One self-reported Brain & Wellbeing check-in. Missing fields were not logged. */
export interface WellbeingView {
  date: string;
  sleepMinutes: number | null;
  energy: number | null;
  mood: number | null;
  focus: number | null;
  distractionMinutes: number | null;
  /** Steps walked that day (from the phone). */
  steps: number | null;
  /** Total phone screen time that day. */
  screenMinutes: number | null;
}

const optionalInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable();

const fields = z
  .object({
    sleepMinutes: optionalInt(0, 1440),
    energy: optionalInt(1, 5),
    mood: optionalInt(1, 5),
    focus: optionalInt(0, 100),
    distractionMinutes: optionalInt(0, 1440),
    steps: optionalInt(0, 200_000),
    screenMinutes: optionalInt(0, 1440),
  })
  .partial();

/** Today's check-in; every field can be left out (null clears it). */
export const wellbeingSchema = fields;

/** Phone data for past days. Only these three fields can be filled in afterwards; mood, energy and focus stay same-day. */
export const PHONE_HISTORY_DAYS = 400;
export const phoneDaysSchema = z.object({
  days: z
    .array(fields.pick({ steps: true, screenMinutes: true, sleepMinutes: true }).extend({ date: z.string().refine(isValidDate, "Invalid date") }))
    .min(1)
    .max(PHONE_HISTORY_DAYS)
    .refine((days) => new Set(days.map((d) => d.date)).size === days.length, "Each day can appear only once"),
});
export type PhoneDay = z.infer<typeof phoneDaysSchema>["days"][number];

export type WellbeingInput = z.infer<typeof wellbeingSchema>;

export const WELLBEING_FIELDS = ["focus", "sleepMinutes", "energy", "mood", "distractionMinutes", "screenMinutes", "steps"] as const;
export type WellbeingField = (typeof WELLBEING_FIELDS)[number];

export const WELLBEING_META: Record<WellbeingField, { label: string; icon: string; color: string; max: number }> = {
  focus: { label: "Focus", icon: "🎯", color: "#5fc4a4", max: 100 },
  sleepMinutes: { label: "Sleep", icon: "🌙", color: "#6aa8ff", max: 9 * 60 },
  energy: { label: "Energy", icon: "⚡", color: "#f2c14e", max: 5 },
  mood: { label: "Mood", icon: "🙂", color: "#e0794f", max: 5 },
  distractionMinutes: { label: "Distractions", icon: "🌀", color: "#8f7cf0", max: 180 },
  screenMinutes: { label: "Screen time", icon: "📱", color: "#c47ad6", max: 6 * 60 },
  steps: { label: "Steps", icon: "👟", color: "#7bc96f", max: 10_000 },
};

export function formatWellbeing(field: WellbeingField, v: number | null): string {
  if (v == null) return "—";
  if (field === "focus") return `${v}%`;
  if (field === "steps") return v.toLocaleString("en-AU");
  if (field === "sleepMinutes" || field === "screenMinutes") return `${Math.round((v / 60) * 10) / 10}h`;
  if (field === "distractionMinutes") return `${v} min`;
  return `${v}/5`;
}

/** Bar fill for a value; sleep counts 9h as full, distractions 3h. */
export function wellbeingFill(field: WellbeingField, v: number | null): number {
  if (v == null) return 0;
  return Math.max(0, Math.min(1, v / WELLBEING_META[field].max));
}
