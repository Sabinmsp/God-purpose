import { authed, json } from "@/lib/server/http";
import { getToday } from "@/lib/server/services/lifeos";

export const GET = authed(async (ctx) => json({ ok: true, today: await getToday(ctx) }));
