import { CONTEXT_KINDS, type ContextKind } from "./schemas";

/**
 * Reads a plain text context file: a "## kind" heading, then "- one fact" lines.
 * Anything else is ignored. The text is only ever stored as data.
 */
export function parseContextFile(text: string): { kind: ContextKind; body: string }[] {
  const items: { kind: ContextKind; body: string }[] = [];
  let kind: ContextKind | null = null;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^##\s+(\S+)\s*$/.exec(line);
    if (heading) {
      kind = CONTEXT_KINDS.find((k) => k === heading[1]) ?? null;
      continue;
    }
    const bullet = /^-\s+(.+)$/.exec(line);
    if (kind && bullet) items.push({ kind, body: bullet[1].trim().slice(0, 1000) });
  }
  return items;
}
