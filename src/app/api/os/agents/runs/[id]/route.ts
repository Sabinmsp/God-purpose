import { authed, idParam, json } from "@/lib/server/http";
import { runDetail } from "@/lib/server/services/harness";

export const GET = authed(async (ctx) => json({ ok: true, run: await runDetail(ctx.sql, ctx.playerId, idParam(ctx.params)) }));
