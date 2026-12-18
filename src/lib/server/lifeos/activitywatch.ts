import "server-only";
import { domainOf, intersect, isBrowser, mergeTimeline, type Interval, type Span } from "@/lib/shared/lifeos/activity";

/**
 * Reads ActivityWatch's local API (http://localhost:5600). Everything it returns is
 * untrusted data: titles are only ever matched against rules, never obeyed or stored.
 */
export class ActivityUnavailable extends Error {}

const BASE = () => process.env.AW_API ?? "http://localhost:5600/api/0";

interface AwEvent {
  timestamp: string;
  duration: number;
  data: Record<string, unknown>;
}

async function awGet<T>(path: string): Promise<T> {
  try {
    const res = await fetch(`${BASE()}${path}`, { signal: AbortSignal.timeout(5000), cache: "no-store" });
    if (!res.ok) throw new ActivityUnavailable(`ActivityWatch answered ${res.status}`);
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ActivityUnavailable) throw err;
    throw new ActivityUnavailable("ActivityWatch isn't running on this Mac (nothing answered on port 5600).");
  }
}

const text = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : "");

export interface Fetched {
  windows: Interval[];
  afk: Span[];
  sources: { window: boolean; afk: boolean; web: boolean };
}

export async function fetchActivity(range: { start: Date; end: Date }): Promise<Fetched> {
  const buckets = Object.keys(await awGet<Record<string, unknown>>("/buckets/"));
  // ActivityWatch names a bucket after the computer's name, which macOS changes from network to network.
  // So one Mac can have several of each kind: read them all, or today's data is missed.
  const find = (prefix: string) => buckets.filter((b) => b.startsWith(prefix));
  const windowBuckets = find("aw-watcher-window");
  if (!windowBuckets.length) {
    throw new ActivityUnavailable(
      "ActivityWatch has no window data yet. Allow aw-watcher-window in System Settings → Privacy & Security → Accessibility, then wait a minute.",
    );
  }
  const afkBuckets = find("aw-watcher-afk");
  const webBuckets = find("aw-watcher-web");
  const q = `?start=${encodeURIComponent(range.start.toISOString())}&end=${encodeURIComponent(range.end.toISOString())}&limit=-1`;
  const span = (e: AwEvent): Span => ({ start: Date.parse(e.timestamp), end: Date.parse(e.timestamp) + e.duration * 1000 });

  const events = async (ids: string[]) =>
    (await Promise.all(ids.map((id) => awGet<AwEvent[]>(`/buckets/${encodeURIComponent(id)}/events${q}`)))).flat();
  const [winEvents, afkEvents, webEvents] = await Promise.all([events(windowBuckets), events(afkBuckets), events(webBuckets)]);

  const afk = afkEvents.filter((e) => e.data.status === "afk").map(span);
  const active = afkBuckets.length ? afkEvents.filter((e) => e.data.status === "not-afk").map(span) : null;

  let windows: Interval[] = winEvents.map((e) => ({ ...span(e), app: text(e.data.app, 80) || "Unknown", title: text(e.data.title), domain: null }));
  // Away from the keyboard isn't "using" anything.
  if (active) windows = intersect(windows, active);
  windows = windows.filter((w) => w.end > w.start && w.start < range.end.getTime());

  // Tabs only count while a browser is the window in front, and never for private windows.
  const web: Interval[] = webEvents
    .filter((e) => e.data.incognito !== true)
    .map((e) => ({ ...span(e), app: "", title: text(e.data.title), domain: domainOf(text(e.data.url, 2000)) }))
    .filter((w) => w.domain);
  const tabs = intersect(web, windows.filter((w) => isBrowser(w.app)));

  return { windows: mergeTimeline(windows, tabs), afk, sources: { window: true, afk: afkBuckets.length > 0, web: webBuckets.length > 0 } };
}
