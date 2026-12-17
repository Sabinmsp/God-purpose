import { authed, json, readJson } from "@/lib/server/http";
import { deleteActivityData } from "@/lib/server/services/activity";
import { deleteActivitySchema } from "@/lib/shared/lifeos/schemas";

export const POST = authed(async (ctx) => {
  await deleteActivityData(ctx, (await readJson(ctx.req, deleteActivitySchema)).scope);
  return json({ ok: true });
});
