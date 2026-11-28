"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/client/api";
import { useGame } from "@/client/store";
import { play } from "@/game/audio";
import { PILLARS, PILLAR_META, type Pillar } from "@/lib/shared/pillars";
import { countLabel, storyTotals, type Story, type StoryDay, type StoryItem, type StoryKind } from "@/lib/shared/story";
import { APP_TIMEZONE, addDays } from "@/lib/shared/time";
import { Sheet } from "./ui";

const PAGE_DAYS = 14;

async function fetchStory(before: string | undefined, days: number) {
  const q = new URLSearchParams({ days: String(days) });
  if (before) q.set("before", before);
  return (await api<{ story: Story }>(`/api/story?${q}`)).story;
}

/**
 * Loads the player's story page by page. The newest page reloads whenever the
 * game state changes (a quest won, a note saved), so the feed stays live.
 */
function useStory() {
  const { state } = useGame();
  const [pages, setPages] = useState<Story[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchStory(undefined, PAGE_DAYS)
      .then((first) => {
        if (!live) return;
        setPages((p) => [first, ...p.slice(1)]);
        setError(null);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "Couldn't load your story"))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [state]);

  const last = pages[pages.length - 1];
  const loadMore = useCallback(async () => {
    if (!last?.next) return;
    setLoading(true);
    try {
      const older = await fetchStory(last.next, PAGE_DAYS);
      setPages((p) => (p.some((x) => x.from === older.from) ? p : [...p, older]));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load more");
    } finally {
      setLoading(false);
    }
  }, [last]);

  const days = useMemo(() => pages.flatMap((p) => p.days), [pages]);
  return { days, loaded: pages.length > 0, loading, error, hasMore: Boolean(last?.next), loadMore, from: last?.from };
}

const timeFmt = new Intl.DateTimeFormat("en-AU", { hour: "numeric", minute: "2-digit", timeZone: APP_TIMEZONE });

export function dayLabel(date: string, today: string) {
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

type Filter = "all" | Pillar;

function matches(item: StoryItem, filter: Filter) {
  return filter === "all" || item.pillar === filter;
}

/** The full feed: filters, headline numbers, and every recorded day. */
export function StoryFeed({ today }: { today: string }) {
  const { days, loaded, loading, error, hasMore, loadMore, from } = useStory();
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<Set<string>>(() => new Set([today]));

  const shown = useMemo(
    () =>
      days
        .map((d) => {
          if (filter === "all") return d;
          const items = d.items.filter((i) => matches(i, filter));
          // A pillar filter counts only that pillar's quest XP.
          return { ...d, items, xp: items.reduce((a, i) => a + (i.xp ?? 0), 0) };
        })
        .filter((d) => d.items.length > 0),
    [days, filter],
  );
  const totals = storyTotals(shown);
  const best = shown.reduce<StoryDay | null>((b, d) => (!b || d.pillars.length > b.pillars.length || (d.pillars.length === b.pillars.length && d.xp > b.xp) ? d : b), null);

  const toggle = (date: string) => {
    play("click");
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(date)) n.delete(date);
      else n.add(date);
      return n;
    });
  };

  return (
    <div className="space-y-4" data-testid="story-feed">
      <div className="scrollbar-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter by life area">
        <FilterChip active={filter === "all"} onClick={() => setFilter("all")} label="Everything" />
        {PILLARS.map((p) => (
          <FilterChip key={p} active={filter === p} onClick={() => setFilter(p)} label={`${PILLAR_META[p].icon} ${PILLAR_META[p].name}`} color={PILLAR_META[p].color} />
        ))}
      </div>

      {loaded && shown.length > 0 && (
        <section className="grid grid-cols-4 gap-2 text-center" aria-label="Totals for the days shown">
          {(
            [
              [totals.activeDays, "active days"],
              [totals.quests, "quests won"],
              [totals.workouts + totals.notes, "logs & notes"],
              [totals.xp, "XP earned"],
            ] as const
          ).map(([v, l]) => (
            <div key={l} className="card px-1 py-2.5">
              <div className="font-pixel text-xl tabular-nums">{v}</div>
              <div className="text-[10px] leading-tight text-cream-faint">{l}</div>
            </div>
          ))}
        </section>
      )}

      {best && best.pillars.length > 0 && (
        <button className="card flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[.03]" onClick={() => (open.has(best.date) || toggle(best.date), document.getElementById(`story-${best.date}`)?.scrollIntoView({ behavior: "smooth", block: "start" }))}>
          <span className="text-2xl" aria-hidden>
            {best.fourWins ? "🌟" : "⭐"}
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="block font-semibold">Best day so far: {dayLabel(best.date, today)}</span>
            <span className="text-cream-faint">
              {best.pillars.length}/4 pillars won{best.xp > 0 && ` · +${best.xp} XP`}
            </span>
          </span>
          <span className="text-xs text-cream-faint">See it →</span>
        </button>
      )}

      {error && (
        <p className="card px-4 py-3 text-sm text-physical" role="alert">
          {error}
        </p>
      )}

      {loaded && shown.length === 0 && !error && (
        <section className="card px-5 py-8 text-center">
          <div className="text-3xl">📖</div>
          <h2 className="mt-2 font-semibold">{filter === "all" ? "Your story starts with your first win." : `Nothing in ${PILLAR_META[filter].name} yet.`}</h2>
          <p className="mt-1 text-sm text-cream-dim">Win a quest, log a workout or write a note and it shows up here, exactly as you did it.</p>
        </section>
      )}

      <ol className="space-y-3">
        {shown.map((d) => (
          <li key={d.date} id={`story-${d.date}`} className="scroll-mt-4">
            <DayCard day={d} today={today} open={open.has(d.date)} onToggle={() => toggle(d.date)} />
          </li>
        ))}
      </ol>

      {loaded && (
        <div className="pt-1 text-center">
          {hasMore ? (
            <button className="px-btn secondary" disabled={loading} onClick={() => (play("click"), void loadMore())} data-testid="story-more">
              {loading ? "Loading…" : "Show earlier days"}
            </button>
          ) : (
            <p className="text-xs text-cream-faint">{from ? `That's everything, back to the day you started.` : ""}</p>
          )}
        </div>
      )}
      {!loaded && <p className="py-8 text-center text-sm text-cream-faint anim-shimmer">Reading your records…</p>}
    </div>
  );
}

function FilterChip({ label, active, onClick, color }: { label: string; active: boolean; onClick: () => void; color?: string }) {
  return (
    <button
      className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${active ? "text-navy-950" : "border-white/10 text-cream-dim hover:text-cream"}`}
      style={active ? { background: color ?? "var(--gold)", borderColor: color ?? "var(--gold)" } : undefined}
      aria-pressed={active}
      onClick={() => (play("click"), onClick())}
    >
      {label}
    </button>
  );
}

function PillarDots({ pillars }: { pillars: Pillar[] }) {
  return (
    <span className="flex gap-1" aria-label={`${pillars.length} of 4 pillars won`}>
      {PILLARS.map((p) => (
        <span key={p} className="h-2 w-2 rounded-full" style={{ background: pillars.includes(p) ? PILLAR_META[p].color : "rgb(255 255 255 / .12)" }} />
      ))}
    </span>
  );
}

function summarise(items: StoryItem[]) {
  const counts = new Map<StoryKind, number>();
  for (const i of items) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
  const order: StoryKind[] = ["quest", "workout", "measurement", "journal", "saving", "money", "trophy", "rest"];
  return order.filter((k) => counts.has(k)).map((k) => countLabel(k, counts.get(k)!)).join(" · ");
}

function DayCard({ day, today, open, onToggle }: { day: StoryDay; today: string; open: boolean; onToggle: () => void }) {
  return (
    <section className={`card overflow-hidden ${day.fourWins ? "border-gold/50" : ""}`} data-testid="story-day">
      <button className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[.03]" onClick={onToggle} aria-expanded={open}>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="font-semibold">{dayLabel(day.date, today)}</span>
            {day.fourWins && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-gold">Four Wins</span>}
            {day.rest && <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-cream-faint">Rest</span>}
          </span>
          <span className="mt-1 block truncate text-xs text-cream-faint">{summarise(day.items)}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <PillarDots pillars={day.pillars} />
          {day.xp > 0 && <span className="text-xs font-semibold text-gold">+{day.xp} XP</span>}
        </span>
        <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 text-cream-faint transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && <ItemList items={day.items} />}
    </section>
  );
}

export function ItemList({ items }: { items: StoryItem[] }) {
  return (
    <ul className="anim-pop relative space-y-0 px-4 pb-3">
      <span aria-hidden className="absolute bottom-5 left-[31px] top-2 w-px bg-white/10" />
      {items.map((i) => {
        const color = i.pillar ? PILLAR_META[i.pillar].color : "var(--cream-faint)";
        return (
          <li key={i.id} className="relative flex gap-3 py-2">
            <span className="relative z-[1] grid h-8 w-8 shrink-0 place-items-center rounded-full border text-sm" style={{ borderColor: `${color}88`, background: i.pillar ? PILLAR_META[i.pillar].soft : "var(--navy-850)" }} aria-hidden>
              {i.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium leading-snug">{i.title}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-cream-faint">{i.at ? timeFmt.format(new Date(i.at)) : ""}</span>
              </span>
              {(i.detail || i.xp) && (
                <span className="mt-0.5 block text-xs leading-relaxed text-cream-dim">
                  {i.xp ? <span className="mr-1.5 font-semibold text-gold">+{i.xp} XP</span> : null}
                  {i.detail}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** One day, opened from a calendar square: exactly what was recorded that day. */
export function DaySheet({ date, today, onClose }: { date: string; today: string; onClose: () => void }) {
  const [loaded, setLoaded] = useState<{ date: string; day: StoryDay | null; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    fetchStory(date, 1)
      .then((s) => live && setLoaded({ date, day: s.days[0] ?? null }))
      .catch((e) => live && setLoaded({ date, day: null, error: e instanceof Error ? e.message : "Couldn't load that day" }));
    return () => {
      live = false;
    };
  }, [date]);
  const current = loaded?.date === date ? loaded : null;
  const day = current ? current.day : undefined;
  const error = current?.error ?? null;
  const title = dayLabel(date, today);
  const long = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <Sheet title={title} subtitle={long} icon="📖" onClose={onClose}>
      <div data-testid="day-sheet">
        {error && <p className="text-sm text-physical">{error}</p>}
        {day === undefined && !error && <p className="py-6 text-center text-sm text-cream-faint anim-shimmer">Reading that day…</p>}
        {day === null && !error && (
          <div className="py-8 text-center">
            <div className="text-3xl">🌫️</div>
            <p className="mt-2 font-semibold">Nothing recorded on this day.</p>
            <p className="mt-1 text-sm text-cream-dim">{date === today ? "There's still time. One small win counts." : "That's okay. Every day is a fresh start."}</p>
          </div>
        )}
        {day && (
          <>
            <div className="mb-2 flex items-center justify-between rounded-lg bg-white/[.03] px-3 py-2 text-sm">
              <PillarDots pillars={day.pillars} />
              <span className="text-cream-dim">
                {day.pillars.length}/4 won{day.xp > 0 && <span className="text-gold"> · +{day.xp} XP</span>}
              </span>
            </div>
            <div className="-mx-4">
              <ItemList items={day.items} />
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** The world's "Your story" panel. */
export function StoryPanel({ today, onClose }: { today: string; onClose: () => void }) {
  return (
    <Sheet title="Your story" subtitle="Everything you've really done, day by day" icon="📖" onClose={onClose}>
      <StoryFeed today={today} />
    </Sheet>
  );
}
