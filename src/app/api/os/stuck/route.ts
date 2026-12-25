import { authed, json, readJson } from "@/lib/server/http";
import { getToday, imStuck } from "@/lib/server/services/lifeos";
import { smallStepSchema } from "@/lib/shared/lifeos/schemas";

/** "I'm stuck" from the website: the same as the board's menu item. A smaller step and a 5 minute timer. */
export const POST = authed(async (ctx) => {
  const { taskId } = await readJson(ctx.req, smallStepSchema);
  const step = await imStuck(ctx, taskId ?? null);
  return json({ ok: true, step, today: await getToday(ctx) });
});
