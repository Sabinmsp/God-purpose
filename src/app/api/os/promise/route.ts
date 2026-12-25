import { authed, json, readJson } from "@/lib/server/http";
import { answerWhy, dropPromise, makePromise } from "@/lib/server/services/follow";
import { getToday } from "@/lib/server/services/lifeos";
import { promiseCreateSchema, promisePatchSchema } from "@/lib/shared/lifeos/schemas";

/** Make your one promise (for today or tomorrow). */
export const POST = authed(async (ctx) => {
  await makePromise(ctx, await readJson(ctx.req, promiseCreateSchema));
  return json({ ok: true, today: await getToday(ctx) });
});

/** Let it go, or say what is in the way (it then gets smaller or shorter). */
export const PATCH = authed(async (ctx) => {
  const input = await readJson(ctx.req, promisePatchSchema);
  const say = "reason" in input ? await answerWhy(ctx, input.reason) : (await dropPromise(ctx), "Let go. Choose what matters now.");
  return json({ ok: true, say, today: await getToday(ctx) });
});
