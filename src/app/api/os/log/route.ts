import { authed, json } from "@/lib/server/http";
import { listLog } from "@/lib/server/services/rafa";

/** What you finished, what you did not, and what got in the way. Yours to read, correct and delete. */
export const GET = authed(async (ctx) => json({ ok: true, log: await listLog(ctx.sql, ctx.playerId) }));
