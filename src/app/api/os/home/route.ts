import { authed, json } from "@/lib/server/http";
import { getHome } from "@/lib/server/services/rafa";

/** Rafa's screen. Plain rules over your records: it answers the same with no AI. */
export const GET = authed(async (ctx) => json({ ok: true, home: await getHome(ctx) }));
