import { authed, json, readJson } from "@/lib/server/http";
import { addMemory, listMemories } from "@/lib/server/services/memory";
import { listContext } from "@/lib/server/services/lifeos";
import { memoryCreateSchema } from "@/lib/shared/lifeos/harness-schemas";

/** Memory in layers. Profile = your confirmed context; the rest is stored here. Working memory is just today's state and is never stored. */
const view = async (ctx: { sql: Parameters<typeof listMemories>[0]; playerId: string }) => ({
  memories: await listMemories(ctx.sql, ctx.playerId),
  profile: (await listContext(ctx.sql, ctx.playerId)).filter((c) => c.verified).map((c) => ({ id: c.id, kind: c.kind, body: c.body })),
});

export const GET = authed(async (ctx) => json({ ok: true, ...(await view(ctx)) }));

export const POST = authed(async (ctx) => {
  const { layer, body } = await readJson(ctx.req, memoryCreateSchema);
  await addMemory(ctx, layer, body);
  return json({ ok: true, ...(await view(ctx)) });
});
