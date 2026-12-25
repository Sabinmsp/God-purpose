/**
 * Loads facts from context/me.md (ignored by Git) into your Life context.
 *   npm run context:import                     → first account
 *   npm run context:import -- --user <name>    → another account
 * Imported facts stay "not confirmed" until you confirm them on /os/context.
 * Running it again skips facts that are already stored.
 */
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { parseContextFile } from "../src/lib/shared/lifeos/context-file";

async function main() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const items = parseContextFile(await readFile("context/me.md", "utf8"));
  if (!items.length) throw new Error("No facts found in context/me.md.");

  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const sql = postgres(url, { prepare: false, max: 1, ssl: local ? false : "require", onnotice: () => {} });
  try {
    const at = process.argv.indexOf("--user");
    const wanted = at >= 0 ? (process.argv[at + 1] ?? "").trim().toLowerCase() : null;
    const [player] = wanted
      ? await sql<{ id: string }[]>`select player_id as id from auth_credentials where username = ${wanted}`
      : await sql<{ id: string }[]>`select id from players order by created_at limit 1`;
    if (!player) throw new Error(wanted ? `No account called "${wanted}".` : "No account yet. Run npm run setup first.");

    let added = 0;
    for (const item of items) {
      const rows = await sql`
        insert into context_items (player_id, kind, body, source, verified)
        values (${player.id}, ${item.kind}, ${item.body}, 'import', false)
        on conflict (player_id, kind, body) do nothing
        returning id
      `;
      added += rows.length;
    }
    console.log(`Imported ${added} new fact(s), skipped ${items.length - added} already stored. Review them at /os/context.`);
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
