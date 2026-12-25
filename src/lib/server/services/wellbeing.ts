import "server-only";
import { addDays } from "@/lib/shared/time";
import { PHONE_HISTORY_DAYS, WELLBEING_FIELDS, type PhoneDay, type WellbeingInput, type WellbeingView } from "@/lib/shared/wellbeing";
import type { Q } from "../db";
import { badRequest } from "../errors";
import { today, type Ctx } from "./progress";

interface Row {
  local_date: string;
  sleep_minutes: number | null;
  energy: number | null;
  mood: number | null;
  focus: number | null;
  distraction_minutes: number | null;
  steps: number | null;
  screen_minutes: number | null;
}

const view = (r: Row): WellbeingView => ({
  date: r.local_date,
  sleepMinutes: r.sleep_minutes,
  energy: r.energy,
  mood: r.mood,
  focus: r.focus,
  distractionMinutes: r.distraction_minutes,
  steps: r.steps,
  screenMinutes: r.screen_minutes,
});

/** Every stored check-in from `from` to `to`, newest first. */
export async function checkinsBetween(q: Q, playerId: string, from: string, to: string): Promise<WellbeingView[]> {
  const rows = await q<Row[]>`
    select local_date, sleep_minutes, energy, mood, focus, distraction_minutes, steps, screen_minutes from wellbeing_checkins
    where player_id = ${playerId} and local_date between ${from} and ${to}
    order by local_date desc
  `;
  return rows.map(view);
}

/** Today's check-in (if any) and the last seven days that have one, picked from check-ins already loaded. */
export function wellbeingSummary(checkins: WellbeingView[], date: string) {
  const from = addDays(date, -6);
  const recent = checkins.filter((c) => c.date >= from && c.date <= date);
  return { today: recent.find((r) => r.date === date) ?? null, recent };
}

/**
 * Merges fields into the given days. Omitted fields keep their value, null
 * clears one, and a day with nothing left is removed. Check-ins never award
 * XP, so there is nothing to farm.
 */
async function saveDays(ctx: Ctx, days: (WellbeingInput & { date: string })[]) {
  await ctx.sql.begin(async (tx) => {
    // One writer at a time per player, so two saves can't overwrite each other's fields.
    await tx`select id from players where id = ${ctx.playerId} for update`;
    const dates = days.map((d) => d.date).sort();
    const existing = new Map((await checkinsBetween(tx, ctx.playerId, dates[0], dates[dates.length - 1])).map((c) => [c.date, c]));
    const merged = days.map((d) => ({ ...existing.get(d.date), ...d }));
    const has = (m: (typeof merged)[number]) => WELLBEING_FIELDS.some((k) => m[k] != null);
    const empty = merged.filter((m) => !has(m)).map((m) => m.date);
    const rows = merged.filter(has).map((m) => ({
      local_date: m.date,
      sleep_minutes: m.sleepMinutes ?? null,
      energy: m.energy ?? null,
      mood: m.mood ?? null,
      focus: m.focus ?? null,
      distraction_minutes: m.distractionMinutes ?? null,
      steps: m.steps ?? null,
      screen_minutes: m.screenMinutes ?? null,
    }));
    if (empty.length) await tx`delete from wellbeing_checkins where player_id = ${ctx.playerId} and local_date = any(${empty}::date[])`;
    if (!rows.length) return;
    await tx`
      insert into wellbeing_checkins (player_id, local_date, sleep_minutes, energy, mood, focus, distraction_minutes, steps, screen_minutes, updated_at)
      select ${ctx.playerId}::uuid, r.*, ${ctx.now}::timestamptz from jsonb_to_recordset(${tx.json(rows)}) as r(
        local_date date, sleep_minutes int, energy smallint, mood smallint, focus smallint, distraction_minutes int, steps int, screen_minutes int)
      on conflict (player_id, local_date) do update set
        sleep_minutes = excluded.sleep_minutes, energy = excluded.energy, mood = excluded.mood, focus = excluded.focus,
        distraction_minutes = excluded.distraction_minutes, steps = excluded.steps, screen_minutes = excluded.screen_minutes,
        updated_at = excluded.updated_at
    `;
  });
}

/** Saves today's self-reported check-in. */
export const saveCheckin = (ctx: Ctx, input: WellbeingInput) => saveDays(ctx, [{ ...input, date: today(ctx) }]);

/** Fills in steps, screen time and sleep for past days (typed in, or read from a phone export). */
export async function savePhoneDays(ctx: Ctx, days: PhoneDay[]) {
  const date = today(ctx);
  const oldest = addDays(date, -(PHONE_HISTORY_DAYS - 1));
  if (days.some((d) => d.date > date)) throw badRequest("Days in the future can't be filled in.");
  if (days.some((d) => d.date < oldest)) throw badRequest(`Only the last ${PHONE_HISTORY_DAYS} days can be filled in.`);
  await saveDays(ctx, days);
}
