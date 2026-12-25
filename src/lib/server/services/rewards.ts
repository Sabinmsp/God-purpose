import "server-only";
import { rewardStreak, rewardView, type RewardRow, type RewardStepInput, type RewardView } from "@/lib/shared/rewards";
import type { Q } from "../db";
import { conflict, notFound } from "../errors";
import { activeDays, mutate, today, type Ctx } from "./progress";

/** The player's active reward with its steps, as stored. */
export async function rewardRow(q: Q, playerId: string): Promise<RewardRow | null> {
  const [r] = await q<{ id: string; title: string; start_date: string }[]>`
    select id, title, start_date from rewards where player_id = ${playerId} and archived_at is null
  `;
  if (!r) return null;
  const steps = await q<RewardRow["steps"]>`
    select id, days, label, claimed_at from reward_steps where reward_id = ${r.id} order by days
  `;
  return { ...r, steps };
}

/** The reward as the player sees it: the run is worked out from recorded missions and rest days only. */
export function rewardFrom(row: RewardRow | null, days: Awaited<ReturnType<typeof activeDays>>, date: string): RewardView | null {
  if (!row) return null;
  return rewardView(
    row,
    days.rows.map((d) => d.local_date),
    days.rest.filter((d) => d.scope === "all").map((d) => d.local_date),
    date,
  );
}

/** Setting a new reward replaces the current one (the old one is kept, archived). */
export function createReward(ctx: Ctx, input: { title: string; steps: RewardStepInput[] }) {
  return mutate(ctx, async (tx) => {
    await tx`update rewards set archived_at = ${ctx.now} where player_id = ${ctx.playerId} and archived_at is null`;
    const [r] = await tx<{ id: string }[]>`
      insert into rewards (player_id, title, start_date) values (${ctx.playerId}, ${input.title}, ${today(ctx)}) returning id
    `;
    for (const s of input.steps) {
      await tx`insert into reward_steps (reward_id, player_id, days, label) values (${r.id}, ${ctx.playerId}, ${s.days}, ${s.label})`;
    }
  });
}

/** Rename the reward or change its ladder. Steps already taken stay as they are. */
export function updateReward(ctx: Ctx, id: string, patch: { title?: string; steps?: RewardStepInput[] }) {
  return mutate(ctx, async (tx) => {
    const [r] = await tx<{ id: string }[]>`select id from rewards where id = ${id} and player_id = ${ctx.playerId} and archived_at is null`;
    if (!r) throw notFound("Reward not found");
    if (patch.title !== undefined) await tx`update rewards set title = ${patch.title} where id = ${id}`;
    if (!patch.steps) return;
    const keep = patch.steps.map((s) => s.days);
    await tx`delete from reward_steps where reward_id = ${id} and claimed_at is null and not (days = any(${keep}::int[]))`;
    for (const s of patch.steps) {
      const [existing] = await tx<{ claimed_at: Date | null }[]>`select claimed_at from reward_steps where reward_id = ${id} and days = ${s.days}`;
      if (existing?.claimed_at) continue;
      await tx`
        insert into reward_steps (reward_id, player_id, days, label) values (${id}, ${ctx.playerId}, ${s.days}, ${s.label})
        on conflict (reward_id, days) do update set label = excluded.label
      `;
    }
  });
}

/** Mark a treat as taken. Only possible once the run has really reached it; it awards nothing. */
export function claimStep(ctx: Ctx, id: string, days: number) {
  return mutate(ctx, async (tx) => {
    const row = await rewardRow(tx, ctx.playerId);
    if (!row || row.id !== id) throw notFound("Reward not found");
    const step = row.steps.find((s) => s.days === days);
    if (!step) throw notFound("Step not found");
    if (step.claimed_at) throw conflict("You already took this one.", "ALREADY_CLAIMED");
    const record = await activeDays(tx, ctx.playerId);
    const streak = rewardStreak(
      record.rows.map((d) => d.local_date),
      record.rest.filter((d) => d.scope === "all").map((d) => d.local_date),
      row.start_date,
      today(ctx),
    );
    if (streak.best < days) throw conflict(`Not yet: that treat unlocks at ${days} active days.`, "NOT_EARNED");
    await tx`update reward_steps set claimed_at = ${ctx.now} where id = ${step.id}`;
  });
}

export function removeReward(ctx: Ctx, id: string) {
  return mutate(ctx, async (tx) => {
    const done = await tx`update rewards set archived_at = ${ctx.now} where id = ${id} and player_id = ${ctx.playerId} and archived_at is null returning id`;
    if (!done.length) throw notFound("Reward not found");
  });
}
