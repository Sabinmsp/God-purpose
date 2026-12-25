import { z } from "zod";
import { PILLARS } from "../pillars";
import { REASONS, STAGES } from "./follow";

export const CONTEXT_KINDS = [
  "identity",
  "value",
  "long_term_goal",
  "commitment",
  "preference",
  "constraint",
  "routine",
  "situation",
] as const;
export type ContextKind = (typeof CONTEXT_KINDS)[number];

export const CONTEXT_LABELS: Record<ContextKind, string> = {
  identity: "Profile",
  value: "Values",
  long_term_goal: "Long-term goals",
  commitment: "Current commitments",
  preference: "Preferences",
  constraint: "Constraints",
  routine: "Routines",
  situation: "Current situation",
};

export const contextCreateSchema = z.object({ kind: z.enum(CONTEXT_KINDS), body: z.string().trim().min(1).max(1000) });
export const contextPatchSchema = z
  .object({ body: z.string().trim().min(1).max(1000).optional(), verified: z.boolean().optional() })
  .refine((v) => v.body !== undefined || v.verified !== undefined, "Nothing to change");

export const planSchema = z.object({
  focusTargetMinutes: z.number().int().min(0).max(600),
  bedtimeMinute: z.number().int().min(0).max(1439),
  items: z
    .array(z.object({ dailyQuestId: z.uuid(), importance: z.number().int().min(1).max(3), minutes: z.number().int().min(1).max(480) }))
    .max(60),
});

export const taskCreateSchema = z.object({
  pillar: z.enum(PILLARS),
  title: z.string().trim().min(2).max(80),
  everyDay: z.boolean().default(false),
});
export type TaskInput = z.infer<typeof taskCreateSchema>;

export const focusStartSchema = z.object({
  dailyQuestId: z.uuid().nullable().optional(),
  minutes: z.number().int().min(1).max(180).default(25),
});

export const notYetSchema = z.object({ dailyQuestId: z.uuid() });

// ── Follow-through: the income action, promises, "I'm stuck" ─────────────────
export const opportunityCreateSchema = z.object({ title: z.string().trim().min(1).max(80), stage: z.enum(STAGES).default("identified") });
export const opportunityPatchSchema = z
  .object({ title: z.string().trim().min(1).max(80).optional(), stage: z.enum(STAGES).optional() })
  .refine((v) => v.title !== undefined || v.stage !== undefined, "Nothing to change");

export const promiseCreateSchema = z.object({
  title: z.string().trim().min(2).max(80),
  why: z.string().trim().max(200).default(""),
  doneWhen: z.string().trim().max(200).default(""),
  when: z.enum(["today", "tomorrow"]).default("today"),
  atMinute: z.number().int().min(0).max(1439).nullable().optional(),
  minutes: z.number().int().min(5).max(180),
  pillar: z.enum(PILLARS).default("financial"),
  opportunityId: z.uuid().nullable().optional(),
});
export type PromiseInput = z.infer<typeof promiseCreateSchema>;
/** Let it go, or say what is in the way. */
export const promisePatchSchema = z.union([z.object({ action: z.literal("drop") }), z.object({ reason: z.enum(REASONS) })]);

export const stuckSchema = z.object({ taskId: z.uuid().nullable().optional() });

export type PlanInput = z.infer<typeof planSchema>;

import { CATEGORIES } from "./activity";

export const activityRuleSchema = z.object({
  matchType: z.enum(["app", "site"]),
  value: z.string().trim().min(1).max(80),
  category: z.enum(CATEGORIES),
});

export const interventionResponseSchema = z.object({ action: z.enum(["resume", "break", "change", "dismiss"]) });
export const breakSchema = z.object({ minutes: z.number().int().min(1).max(120).default(10) });
export const snoozeSchema = z.object({ minutes: z.number().int().min(1).max(480) });
/** "It is raining here" (or not): you tell the board what the weather is, for a while. "auto" goes back to the forecast. */
export const weatherOverrideSchema = z.object({ rain: z.enum(["none", "light", "heavy", "auto"]), minutes: z.number().int().min(5).max(180).default(60) });
export const deleteActivitySchema = z.object({ scope: z.enum(["today", "all"]) });
