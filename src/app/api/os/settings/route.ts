import { authed, json, readJson } from "@/lib/server/http";
import { getSettings, updateSettings } from "@/lib/server/services/activity";
import { settingsPatchSchema } from "@/lib/shared/lifeos/settings";

export const GET = authed(async (ctx) => json({ ok: true, settings: await getSettings(ctx.sql, ctx.playerId) }));

export const PATCH = authed(async (ctx) => {
  await updateSettings(ctx, await readJson(ctx.req, settingsPatchSchema));
  return json({ ok: true, settings: await getSettings(ctx.sql, ctx.playerId) });
});
