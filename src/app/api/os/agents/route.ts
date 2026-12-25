import { authed, json } from "@/lib/server/http";
import { agentsOverview } from "@/lib/server/services/harness";

export const GET = authed(async (ctx) => json({ ok: true, ...(await agentsOverview(ctx)) }));
