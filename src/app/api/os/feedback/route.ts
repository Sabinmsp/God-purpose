import { authed, json, readJson } from "@/lib/server/http";
import { addFeedback } from "@/lib/server/services/memory";
import { feedbackSchema } from "@/lib/shared/lifeos/harness-schemas";

export const POST = authed(async (ctx) => {
  const f = await readJson(ctx.req, feedbackSchema);
  await addFeedback(ctx, f.targetType, f.targetId, f.rating, f.note ?? "");
  return json({ ok: true });
});
