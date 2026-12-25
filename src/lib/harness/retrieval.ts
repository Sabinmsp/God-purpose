/**
 * Which memories are worth showing an agent right now. Pure, so it is easy to test.
 * Score = how well the words match + how recent + how trustworthy the source is.
 * Things you wrote or corrected yourself beat things the system worked out.
 */
export interface Retrievable {
  id: string;
  body: string;
  source: "user" | "review" | "pattern";
  updatedAt: number;
  useCount: number;
}

const STOP = new Set(["the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "i", "my", "is", "it", "me", "that", "this", "with", "at", "be", "so", "do"]);
export const tokens = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{2,}/g)?.filter((w) => !STOP.has(w)) ?? []);

export const SOURCE_QUALITY = { user: 1, review: 0.6, pattern: 0.5 } as const;

export function scoreMemory(m: Retrievable, query: string, now: number): number {
  const q = tokens(query);
  const b = tokens(m.body);
  const overlap = q.size ? [...q].filter((w) => b.has(w)).length / q.size : 0;
  const ageDays = Math.max(0, (now - m.updatedAt) / 86_400_000);
  const recency = Math.exp(-ageDays / 30);
  const use = Math.min(0.2, m.useCount * 0.02);
  // With an empty query, everything is equally relevant and recency and trust decide.
  return (q.size ? overlap * 3 : 1) + recency * 1.5 + SOURCE_QUALITY[m.source] + use;
}

export function rank<T extends Retrievable>(items: T[], query: string, limit: number, now: number): T[] {
  return items
    .map((m) => ({ m, s: scoreMemory(m, query, now), hit: tokens(query).size === 0 || [...tokens(query)].some((w) => tokens(m.body).has(w)) }))
    .filter((x) => x.hit)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.m);
}
