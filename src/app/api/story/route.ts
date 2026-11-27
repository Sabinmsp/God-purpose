import { storyQuerySchema } from "@/lib/shared/story";
import { AppError } from "@/lib/server/errors";
import { authed, json } from "@/lib/server/http";
import { getStory } from "@/lib/server/services/story";

/** GET /api/story?before=YYYY-MM-DD&days=14 — what the player really did, day by day. */
export const GET = authed(async (ctx) => {
  const q = ctx.req.nextUrl.searchParams;
  const parsed = storyQuerySchema.safeParse({ before: q.get("before") ?? undefined, days: q.get("days") ?? undefined });
  if (!parsed.success) throw new AppError(400, parsed.error.issues[0].message, "VALIDATION");
  return json({ ok: true, story: await getStory(ctx, parsed.data) });
});
