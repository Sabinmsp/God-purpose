import { z } from "zod";

export const weightsSchema = z
  .object({
    tasks: z.number().int().min(0).max(100),
    wins: z.number().int().min(0).max(100),
    focus: z.number().int().min(0).max(100),
    balance: z.number().int().min(0).max(100),
  })
  .refine((w) => w.tasks + w.wins + w.focus + w.balance === 100, "The four weights must add up to 100");

export const settingsPatchSchema = z
  .object({
    trackingEnabled: z.boolean(),
    distractionBudgetMinutes: z.number().int().min(0).max(1440),
    nudgeThresholdMinutes: z.number().int().min(1).max(60),
    nudgeCooldownMinutes: z.number().int().min(1).max(240),
    quietStartMinute: z.number().int().min(0).max(1439),
    quietEndMinute: z.number().int().min(0).max(1439),
    scoreWeights: weightsSchema.nullable(),
    workGoalMinutes: z.number().int().min(30).max(960),
    weeklySavingCents: z.number().int().min(0).max(100_000_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export interface LifeSettings {
  trackingEnabled: boolean;
  distractionBudgetMinutes: number;
  nudgeThresholdMinutes: number;
  nudgeCooldownMinutes: number;
  quietStartMinute: number;
  quietEndMinute: number;
  snoozeUntil: string | null;
  scoreWeights: { tasks: number; wins: number; focus: number; balance: number } | null;
  /** Daily focused-work goal, in minutes (default 8 hours). Separate from the score's plan target. */
  workGoalMinutes: number;
  /** What you can save each week, in cents (default A$200). */
  weeklySavingCents: number;
}

export const DEFAULT_SETTINGS: LifeSettings = {
  trackingEnabled: false,
  distractionBudgetMinutes: 60,
  nudgeThresholdMinutes: 3,
  nudgeCooldownMinutes: 15,
  quietStartMinute: 1350,
  quietEndMinute: 420,
  snoozeUntil: null,
  scoreWeights: null,
  workGoalMinutes: 480,
  weeklySavingCents: 20000,
};
