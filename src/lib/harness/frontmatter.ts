/**
 * A tiny reader for the front of AGENT.md / SKILL.md files:
 *
 *   ---
 *   name: plan-day
 *   tools:
 *     - get_today
 *   ---
 *
 * Only "key: value" lines and "- item" lists are supported, which is all these files need.
 */
export function parseFrontmatter(text: string): { data: Record<string, string | string[]>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { data: {}, body: text };
  const data: Record<string, string | string[]> = {};
  let list: string[] | null = null;
  for (const line of m[1].split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && list) {
      list.push(item[1].trim());
      continue;
    }
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    if (kv[2] === "") {
      list = [];
      data[kv[1]] = list;
    } else {
      list = null;
      data[kv[1]] = kv[2].trim();
    }
  }
  return { data, body: m[2] };
}
