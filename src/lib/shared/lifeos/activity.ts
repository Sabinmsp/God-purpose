/**
 * Turning "which window was in front" into minutes per category.
 *
 * Pure functions only: no database, no network. Window titles and web addresses
 * are used here to pick a category and are then thrown away. Only the category
 * and a short label (the app name, or just the website's domain) are kept.
 */

export const CATEGORIES = [
  "learning",
  "building",
  "employment",
  "career",
  "admin",
  "personal",
  "entertainment",
  "distraction",
  "unknown",
] as const;
export type Category = (typeof CATEGORIES)[number];
export type StoredCategory = Category | "inactive";

export const CATEGORY_LABELS: Record<Category, string> = {
  learning: "Learning",
  building: "Building",
  employment: "Employment",
  career: "Career",
  admin: "Admin",
  personal: "Personal",
  entertainment: "Entertainment",
  distraction: "Distraction",
  unknown: "Unknown",
};

export const PRODUCTIVE: ReadonlySet<StoredCategory> = new Set(["learning", "building", "employment", "career", "admin"]);
/** Counted against the daily budget unless it happened inside a planned break. */
export const AGAINST_BUDGET: ReadonlySet<StoredCategory> = new Set(["entertainment", "distraction"]);

export interface Rule {
  category: Category;
  /** Regular expressions, case-insensitive. A rule needs every field it lists to match. */
  app?: string;
  /** Tested against the website's domain, or against the window title when there is no domain. */
  site?: string;
  title?: string;
}

export interface Interval {
  start: number; // ms
  end: number;
  app: string;
  title: string;
  domain: string | null;
}

/** The browsers whose window titles name the site. */
const BROWSER_APP = "Chrome|Safari|Firefox|Arc|Brave|Edge|Opera|Vivaldi";

/** First match wins, so specific rules sit above general ones. */
export const DEFAULT_RULES: Rule[] = [
  { category: "building", app: "^(Code|Visual Studio Code|Cursor|Xcode|Terminal|iTerm2?|Warp|PyCharm|IntelliJ IDEA|Android Studio|Arduino IDE|Zed|Sublime Text)$" },
  { category: "building", site: "^(www\\.)?(github|gitlab)\\.(com)$" },
  { category: "learning", site: "youtube", title: "tutorial|course|lecture|lesson|explained|how to|walkthrough|documentation|crash course" },
  { category: "learning", site: "(coursera|udemy|khanacademy|freecodecamp|arxiv|wikipedia|stackoverflow|developer\\.mozilla|kaggle|huggingface)\\.|^docs\\." },
  { category: "learning", app: "^(Books|Kindle|Anki|Preview)$" },
  { category: "learning", title: "tutorial|lecture|\\bdocs\\b|documentation|platformio|espressif" },
  { category: "career", site: "(linkedin|seek|indeed|jora)\\." },
  { category: "career", title: "resume|cover letter" },
  { category: "admin", app: "^(Mail|Calendar|Numbers|Pages|Keynote|Notes|Reminders|Microsoft (Word|Excel|PowerPoint))$" },
  { category: "admin", site: "^(mail|calendar|docs|drive)\\.google\\.com$" },
  { category: "distraction", site: "(instagram|tiktok|facebook|reddit|twitter|threads|snapchat)\\.|^(www\\.)?x\\.com$" },
  { category: "entertainment", site: "(youtube|netflix|twitch|primevideo|disneyplus|stan|kayo|hulu)\\." },
  { category: "entertainment", app: "^(Steam|TV)$" },
  // A browser with no web extension (Safari has none) only gives the page title. These match a site's own name
  // where it puts it in the title, not any page that merely mentions the word.
  { category: "distraction", app: BROWSER_APP, title: "^(\\(\\d+\\+?\\) )?(Instagram|Facebook|Reddit|Snapchat|Threads|TikTok)$" },
  { category: "distraction", app: BROWSER_APP, title: "• Instagram( |$)|^Instagram •|^TikTok - Make Your Day|^Reddit - (The heart|Dive into)|: r/\\w+$| / X$" },
  { category: "distraction", app: BROWSER_APP, title: " [-–—|•·] (Instagram|Facebook|Reddit|TikTok|Snapchat|Threads)$" },
  { category: "entertainment", app: BROWSER_APP, title: "(^(\\(\\d+\\+?\\) )?| [-–—|•·] )(YouTube|Netflix|Twitch|Prime Video|Disney\\+)$" },
  { category: "personal", app: "^(Messages|WhatsApp|Discord|Spotify|Music|Telegram|Signal|FaceTime)$" },
];

export interface UserRule {
  matchType: "app" | "site";
  value: string;
  category: Category;
}

const compiled = new Map<string, RegExp>();
function re(source: string) {
  let r = compiled.get(source);
  if (!r) {
    try {
      r = new RegExp(source, "i");
    } catch {
      r = /(?!)/; // a broken pattern matches nothing
    }
    compiled.set(source, r);
  }
  return r;
}

const siteMatches = (value: string, domain: string | null, title: string) => {
  const v = value.toLowerCase();
  return domain ? domain === v || domain.endsWith(`.${v}`) : title.toLowerCase().includes(v);
};

/** Your corrections first, then any local rules, then the defaults. Unknown stays neutral. */
export function classify(iv: Pick<Interval, "app" | "title" | "domain">, userRules: UserRule[] = [], rules: Rule[] = DEFAULT_RULES): Category {
  for (const u of userRules) {
    if (u.matchType === "app" ? iv.app.toLowerCase() === u.value.toLowerCase() : siteMatches(u.value, iv.domain, iv.title)) return u.category;
  }
  for (const r of rules) {
    if (r.app && !re(r.app).test(iv.app)) continue;
    if (r.site && !re(r.site).test(iv.domain ?? iv.title)) continue;
    if (r.title && !re(r.title).test(iv.title)) continue;
    return r.category;
  }
  return "unknown";
}

/**
 * Window events say which app was in front. Browser events say which tab. Where both
 * cover the same time, the tab replaces the window for that stretch, so a minute is
 * never counted twice.
 */
export function mergeTimeline(windows: Interval[], web: Interval[]): Interval[] {
  const tabs = [...web].sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const w of [...windows].sort((a, b) => a.start - b.start)) {
    let cursor = w.start;
    for (const t of tabs) {
      if (t.end <= cursor || t.start >= w.end) continue;
      const s = Math.max(t.start, cursor);
      const e = Math.min(t.end, w.end);
      if (s > cursor) out.push({ ...w, start: cursor, end: s });
      out.push({ start: s, end: e, app: w.app, title: t.title, domain: t.domain });
      cursor = e;
    }
    if (cursor < w.end) out.push({ ...w, start: cursor, end: w.end });
  }
  return out.filter((i) => i.end > i.start);
}

export interface MinuteRow {
  minuteStart: number; // ms, on a whole minute
  category: StoredCategory;
  label: string;
  seconds: number;
}

const MINUTE = 60_000;

/** Splits intervals at minute boundaries and totals seconds per (minute, category, label). */
export function toMinuteRows(intervals: Interval[], classifyFn: (i: Interval) => StoredCategory): MinuteRow[] {
  const rows = new Map<string, MinuteRow>();
  for (const iv of intervals) {
    const category = classifyFn(iv);
    const label = (iv.domain ?? iv.app).slice(0, 80) || "Unknown";
    for (let t = Math.floor(iv.start / MINUTE) * MINUTE; t < iv.end; t += MINUTE) {
      const seconds = Math.round((Math.min(iv.end, t + MINUTE) - Math.max(iv.start, t)) / 1000);
      if (seconds <= 0) continue;
      const key = `${t}|${category}|${label}`;
      const row = rows.get(key);
      if (row) row.seconds = Math.min(60, row.seconds + seconds);
      else rows.set(key, { minuteStart: t, category, label, seconds });
    }
  }
  return [...rows.values()].sort((a, b) => a.minuteStart - b.minuteStart);
}

/** Time away from the keyboard, as its own category, one row per minute. */
export function inactiveRows(afk: { start: number; end: number }[]): MinuteRow[] {
  return toMinuteRows(
    afk.map((a) => ({ ...a, app: "Away", title: "", domain: null })),
    () => "inactive",
  );
}

export interface Span {
  start: number;
  end: number;
}
const inBreak = (minuteStart: number, breaks: Span[]) => breaks.some((b) => minuteStart + MINUTE > b.start && minuteStart < b.end);

export interface ActivitySummary {
  trackedMinutes: number;
  minutesByCategory: Partial<Record<StoredCategory, number>>;
  productiveMinutes: number;
  /** Entertainment and distraction outside planned breaks. */
  distractionMinutes: number;
  plannedBreakMinutes: number;
  inactiveMinutes: number;
  topLabels: { label: string; category: StoredCategory; minutes: number }[];
  switches: number;
}

export function summarise(rows: MinuteRow[], breaks: Span[] = []): ActivitySummary {
  const by: Partial<Record<StoredCategory, number>> = {};
  const labels = new Map<string, { label: string; category: StoredCategory; seconds: number }>();
  let distraction = 0;
  let planned = 0;
  let productive = 0;
  let tracked = 0;
  let inactive = 0;
  for (const r of rows) {
    by[r.category] = (by[r.category] ?? 0) + r.seconds;
    if (r.category === "inactive") {
      inactive += r.seconds;
      continue;
    }
    tracked += r.seconds;
    if (PRODUCTIVE.has(r.category)) productive += r.seconds;
    if (AGAINST_BUDGET.has(r.category)) {
      if (inBreak(r.minuteStart, breaks)) planned += r.seconds;
      else distraction += r.seconds;
    }
    const key = `${r.category}|${r.label}`;
    const l = labels.get(key) ?? { label: r.label, category: r.category, seconds: 0 };
    l.seconds += r.seconds;
    labels.set(key, l);
  }
  // A switch is the dominant label changing between neighbouring active minutes.
  const dominant = new Map<number, { label: string; seconds: number }>();
  for (const r of rows) {
    if (r.category === "inactive") continue;
    const d = dominant.get(r.minuteStart);
    if (!d || r.seconds > d.seconds) dominant.set(r.minuteStart, { label: r.label, seconds: r.seconds });
  }
  const mins = [...dominant.keys()].sort((a, b) => a - b);
  let switches = 0;
  for (let i = 1; i < mins.length; i++) {
    if (mins[i] - mins[i - 1] === MINUTE && dominant.get(mins[i])!.label !== dominant.get(mins[i - 1])!.label) switches++;
  }
  const toMin = (s: number) => Math.floor(s / 60);
  return {
    trackedMinutes: toMin(tracked),
    minutesByCategory: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, toMin(v as number)])),
    productiveMinutes: toMin(productive),
    distractionMinutes: toMin(distraction),
    plannedBreakMinutes: toMin(planned),
    inactiveMinutes: toMin(inactive),
    topLabels: [...labels.values()]
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 8)
      .map((l) => ({ label: l.label, category: l.category, minutes: toMin(l.seconds) })),
    switches,
  };
}

/** Under this much tracked time the day isn't observed well enough to judge digital balance. */
export const MIN_TRACKED_MINUTES = 30;
/** A source that hasn't synced for this long is stale. */
export const STALE_AFTER_MIN = 30;

/** The parts of `items` that fall inside `spans` (e.g. window time while you were not away). */
export function intersect<T extends Span>(items: T[], spans: Span[]): T[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const out: T[] = [];
  for (const item of items) {
    for (const s of sorted) {
      if (s.end <= item.start) continue;
      if (s.start >= item.end) break;
      out.push({ ...item, start: Math.max(item.start, s.start), end: Math.min(item.end, s.end) });
    }
  }
  return out;
}

const BROWSER = new RegExp(BROWSER_APP, "i");
export const isBrowser = (app: string) => BROWSER.test(app);

/** "https://www.youtube.com/watch?v=…" → "youtube.com". Nothing else of the address is kept. */
export function domainOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.hostname.toLowerCase().replace(/^www\./, "") || null : null;
  } catch {
    return null;
  }
}
