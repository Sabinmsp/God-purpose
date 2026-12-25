import { z } from "zod";

export const briefingSchema = z.object({ briefing: z.enum(["morning", "evening", "weekly"]).nullable().optional() });
export const recommendationActionSchema = z.object({ action: z.enum(["accept", "dismiss"]), confirmed: z.boolean().optional() });
export const reviewSchema = z.object({ finalise: z.boolean().optional() });
export const memoryCreateSchema = z.object({ layer: z.enum(["episodic", "semantic", "procedural"]), body: z.string().trim().min(3).max(600) });
export const memoryPatchSchema = z
  .object({ body: z.string().trim().min(3).max(600).optional(), status: z.enum(["active", "rejected"]).optional() })
  .refine((v) => v.body !== undefined || v.status !== undefined, "Nothing to change");
export const feedbackSchema = z.object({
  targetType: z.enum(["recommendation", "review", "memory"]),
  targetId: z.string().min(1).max(200),
  rating: z.enum(["helpful", "not_helpful"]),
  note: z.string().max(300).optional(),
});
