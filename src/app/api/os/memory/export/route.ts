import { authed } from "@/lib/server/http";
import { listMemories } from "@/lib/server/services/memory";
import { listContext } from "@/lib/server/services/lifeos";

/** Everything the system remembers about you, as a file. */
export const GET = authed(async (ctx) => {
  const body = JSON.stringify(
    { exportedAt: ctx.now.toISOString(), profile: await listContext(ctx.sql, ctx.playerId), memories: await listMemories(ctx.sql, ctx.playerId) },
    null,
    2,
  );
  return new Response(body, { headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="life-os-memory.json"', "cache-control": "no-store" } });
});
