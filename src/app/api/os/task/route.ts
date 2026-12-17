import { authed, json, readJson } from "@/lib/server/http";
import { addTask, getToday } from "@/lib/server/services/lifeos";
import { taskCreateSchema } from "@/lib/shared/lifeos/schemas";

export const POST = authed(async (ctx) => {
  await addTask(ctx, await readJson(ctx.req, taskCreateSchema));
  return json({ ok: true, today: await getToday(ctx) });
});
