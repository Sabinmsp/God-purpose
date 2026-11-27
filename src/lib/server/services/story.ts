import "server-only";
import { ACHIEVEMENTS_BY_KEY } from "@/lib/shared/achievements";
import { formatAud } from "@/lib/shared/money";
import { PILLARS, type Pillar } from "@/lib/shared/pillars";
import type { Story, StoryDay, StoryItem } from "@/lib/shared/story";
import { APP_TIMEZONE, addDays } from "@/lib/shared/time";
import { type Ctx, today } from "./progress";

const JOURNAL_META = {
  journal: { icon: "📓", title: "Journal entry", pillar: "spiritual" },
  gratitude: { icon: "🙏", title: "Gratitude", pillar: "spiritual" },
  reflection: { icon: "🪞", title: "Reflection", pillar: "spiritual" },
  learning: { icon: "📚", title: "Learning note", pillar: "mental" },
} as const satisfies Record<string, { icon: string; title: string; pillar: Pillar }>;

const WORKOUT_ICON: Record<string, string> = { strength: "🏋️", cardio: "🏃", mobility: "🤸", sport: "⚽", other: "💪" };

const snippet = (text: string, max = 160) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const trimNum = (n: number) => String(Number(n.toFixed(2)));

/**
 * Everything the player recorded between `before - days + 1` and `before`
 * (Darwin dates), grouped by day, newest first. Read-only: it never awards
 * anything and only reads the signed-in player's rows.
 */
export async function getStory(ctx: Ctx, opts: { before?: string; days?: number } = {}): Promise<Story> {
  const now = today(ctx);
  const to = opts.before && opts.before < now ? opts.before : now;
  const span = Math.max(1, Math.min(31, opts.days ?? 14));
  const from = addDays(to, -(span - 1));
  const { sql, playerId } = ctx;

  const [quests, workouts, sets, measures, journal, savings, money, trophies, rests, xp, first] = await Promise.all([
    sql<{ id: string; local_date: string; pillar: Pillar; title: string; xp_awarded: number; completed_at: Date | null }[]>`
      select id, local_date, pillar, title, xp_awarded, completed_at from daily_quests
      where player_id = ${playerId} and status = 'done' and local_date between ${from} and ${to}
    `,
    sql<{ id: string; local_date: string; title: string; kind: string; duration_min: number; notes: string; created_at: Date }[]>`
      select id, local_date, title, kind, duration_min, notes, created_at from workouts
      where player_id = ${playerId} and local_date between ${from} and ${to}
    `,
    sql<{ workout_id: string; exercise: string; weight_kg: number; reps: number; sets: number }[]>`
      select s.workout_id, s.exercise, s.weight_kg, s.reps, s.sets from workout_sets s
      join workouts w on w.id = s.workout_id
      where s.player_id = ${playerId} and w.player_id = ${playerId} and w.local_date between ${from} and ${to}
    `,
    sql<{ id: string; local_date: string; weight_kg: number | null; waist_cm: number | null; body_fat_pct: number | null; created_at: Date }[]>`
      select id, local_date, weight_kg, waist_cm, body_fat_pct, created_at from body_measurements
      where player_id = ${playerId} and local_date between ${from} and ${to}
    `,
    sql<{ id: string; local_date: string; kind: keyof typeof JOURNAL_META; body: string; created_at: Date }[]>`
      select id, local_date, kind, body, created_at from journal_entries
      where player_id = ${playerId} and local_date between ${from} and ${to}
    `,
    sql<{ id: string; occurred_on: string; kind: string; amount_cents: number; note: string; name: string; created_at: Date }[]>`
      select l.id, l.occurred_on, l.kind, l.amount_cents, l.note, g.name, l.created_at from savings_ledger l
      join savings_goals g on g.id = l.goal_id and g.player_id = ${playerId}
      where l.player_id = ${playerId} and l.occurred_on between ${from} and ${to}
    `,
    sql<{ id: string; occurred_on: string; kind: string; amount_cents: number; category: string; note: string; created_at: Date }[]>`
      select id, occurred_on, kind, amount_cents, category, note, created_at from finance_entries
      where player_id = ${playerId} and deleted_at is null and occurred_on between ${from} and ${to}
    `,
    sql<{ key: string; local_date: string; earned_at: Date }[]>`
      select key, (earned_at at time zone ${APP_TIMEZONE})::date as local_date, earned_at from achievements
      where player_id = ${playerId} and (earned_at at time zone ${APP_TIMEZONE})::date between ${from} and ${to}
    `,
    sql<{ local_date: string; scope: string; note: string }[]>`
      select local_date, scope, note from rest_days where player_id = ${playerId} and local_date between ${from} and ${to}
    `,
    sql<{ local_date: string; xp: number }[]>`
      select local_date, sum(amount)::int as xp from xp_transactions
      where player_id = ${playerId} and local_date between ${from} and ${to} group by local_date
    `,
    sql<{ earliest: string | null }[]>`
      select least(
        (created_at at time zone ${APP_TIMEZONE})::date,
        (select min(local_date) from daily_quests where player_id = ${playerId} and status = 'done'),
        (select min(local_date) from workouts where player_id = ${playerId}),
        (select min(local_date) from body_measurements where player_id = ${playerId}),
        (select min(local_date) from journal_entries where player_id = ${playerId}),
        (select min(occurred_on) from savings_ledger where player_id = ${playerId}),
        (select min(occurred_on) from finance_entries where player_id = ${playerId} and deleted_at is null),
        (select min(local_date) from rest_days where player_id = ${playerId})
      ) as earliest
      from players where id = ${playerId}
    `,
  ]);

  const byDay = new Map<string, StoryItem[]>();
  const push = (date: string, item: StoryItem) => {
    const list = byDay.get(date);
    if (list) list.push(item);
    else byDay.set(date, [item]);
  };

  for (const q of quests) {
    push(q.local_date, { id: `quest:${q.id}`, kind: "quest", pillar: q.pillar, icon: "✅", title: q.title, xp: q.xp_awarded || undefined, at: iso(q.completed_at) });
  }

  const setsBy = new Map<string, (typeof sets)[number][]>();
  for (const s of sets) setsBy.set(s.workout_id, [...(setsBy.get(s.workout_id) ?? []), s]);
  for (const w of workouts) {
    const lifts = (setsBy.get(w.id) ?? []).map((s) => `${s.exercise} ${s.sets}×${s.reps}${s.weight_kg ? ` @ ${trimNum(s.weight_kg)} kg` : ""}`);
    const detail = [`${w.duration_min} min ${w.kind}`, lifts.slice(0, 3).join(", ") + (lifts.length > 3 ? ` +${lifts.length - 3} more` : ""), w.notes && snippet(w.notes, 80)]
      .filter(Boolean)
      .join(" · ");
    push(w.local_date, { id: `workout:${w.id}`, kind: "workout", pillar: "physical", icon: WORKOUT_ICON[w.kind] ?? "💪", title: w.title, detail, at: iso(w.created_at) });
  }

  for (const m of measures) {
    const parts = [m.weight_kg != null && `${trimNum(m.weight_kg)} kg`, m.waist_cm != null && `waist ${trimNum(m.waist_cm)} cm`, m.body_fat_pct != null && `${trimNum(m.body_fat_pct)}% body fat`].filter(Boolean);
    push(m.local_date, { id: `measure:${m.id}`, kind: "measurement", pillar: "physical", icon: "⚖️", title: "Weigh-in", detail: parts.join(" · ") || undefined, at: iso(m.created_at) });
  }

  for (const j of journal) {
    const meta = JOURNAL_META[j.kind] ?? JOURNAL_META.journal;
    push(j.local_date, { id: `journal:${j.id}`, kind: "journal", pillar: meta.pillar, icon: meta.icon, title: meta.title, detail: snippet(j.body), at: iso(j.created_at) });
  }

  for (const s of savings) {
    const verb = s.kind === "deposit" ? "Saved" : s.kind === "withdrawal" ? "Withdrew" : "Adjusted";
    push(s.occurred_on, {
      id: `saving:${s.id}`,
      kind: "saving",
      pillar: "financial",
      icon: s.kind === "withdrawal" ? "↩️" : "🪙",
      title: `${verb} ${formatAud(Math.abs(s.amount_cents))} ${s.kind === "withdrawal" ? "from" : "to"} ${s.name}`,
      detail: s.note ? snippet(s.note, 80) : undefined,
      at: iso(s.created_at),
    });
  }

  for (const f of money) {
    const label = f.kind === "income" ? "Income" : f.kind === "expense" ? "Spent" : "Transfer";
    push(f.occurred_on, {
      id: `money:${f.id}`,
      kind: "money",
      pillar: "financial",
      icon: f.kind === "income" ? "💵" : f.kind === "expense" ? "🧾" : "🔁",
      title: `${label} ${formatAud(f.amount_cents)}${f.category ? ` · ${f.category}` : ""}`,
      detail: f.note ? snippet(f.note, 80) : undefined,
      at: iso(f.created_at),
    });
  }

  for (const t of trophies) {
    const def = ACHIEVEMENTS_BY_KEY[t.key];
    push(t.local_date, {
      id: `trophy:${t.key}`,
      kind: "trophy",
      pillar: def?.pillar ?? null,
      icon: def?.icon ?? "🏆",
      title: `Trophy: ${def?.name ?? t.key}`,
      detail: def?.description,
      at: iso(t.earned_at),
    });
  }

  const restDays = new Set<string>();
  for (const r of rests) {
    if (r.scope === "all") restDays.add(r.local_date);
    push(r.local_date, { id: `rest:${r.local_date}:${r.scope}`, kind: "rest", pillar: r.scope === "physical" ? "physical" : null, icon: "🌙", title: r.scope === "all" ? "Rest day" : "Training rest day", detail: r.note ? snippet(r.note, 80) : undefined, at: null });
  }

  const xpBy = new Map(xp.map((r) => [r.local_date, r.xp]));
  const days: StoryDay[] = [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([date, items]) => {
      const pillars = PILLARS.filter((p) => items.some((i) => i.kind === "quest" && i.pillar === p));
      // Latest first within the day; undated items (rest) go last.
      items.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
      return { date, pillars, xp: Math.max(0, xpBy.get(date) ?? 0), fourWins: pillars.length === 4, rest: restDays.has(date), items };
    });

  // The record starts on the day the player joined, or their earliest backdated entry.
  const earliest = first[0]?.earliest ?? from;
  const next = from > earliest ? addDays(from, -1) : null;
  return { days, from, to, next };
}
