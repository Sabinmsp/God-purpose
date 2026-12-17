import { authed, json } from "@/lib/server/http";
import { listGoals } from "@/lib/server/services/goals";
import { today } from "@/lib/server/services/progress";

/** Your real goals and the missions (daily tasks) linked to them. Read-only here: edit goals in the game. */
export const GET = authed(async (ctx) => {
  const date = today(ctx);
  const goals = await listGoals(ctx.sql, ctx.playerId, date);
  const missions = await ctx.sql<{ def_id: string; title: string; pillar: string; goal_id: string; today_id: string | null; status: string | null }[]>`
    select d.id as def_id, d.title, d.pillar, d.goal_id, q.id as today_id, q.status
    from quest_definitions d
    left join daily_quests q on q.quest_def_id = d.id and q.local_date = ${date}
    where d.player_id = ${ctx.playerId} and d.goal_id is not null and d.archived_at is null
    order by d.sort_order, d.created_at
  `;
  return json({
    ok: true,
    goals,
    missions: missions.map((m) => ({ id: m.def_id, title: m.title, pillar: m.pillar, goalId: m.goal_id, onToday: m.today_id !== null, doneToday: m.status === "done" })),
  });
});
