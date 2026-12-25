import { z } from "zod";
import { authed, json, readJson } from "@/lib/server/http";
import { getSettings } from "@/lib/server/services/activity";
import { addContext, getToday } from "@/lib/server/services/lifeos";
import { purposeSources } from "@/lib/server/services/purpose";
import { FACTORS, FACTOR_IDS, celebrateProgress, evaluateGoalAlignment, factorDef, retrievePurpose, recoverFocus } from "@/lib/shared/lifeos/purpose";

/**
 * Remember Your Why: what the companion knows about your purposes (read-only), a SIMULATED preview of the
 * reminders it would show, and the one write: saving a suggested purpose to your context, which only happens
 * when you press the button. Login required, like the rest of the Life OS. No money amount is ever returned.
 */
export const GET = authed(async (ctx) => {
  const src = await purposeSources(ctx);
  const purpose = retrievePurpose({ contexts: src.contexts, goals: src.goals, today: src.date });
  const s = await getSettings(ctx.sql, ctx.playerId);
  return json({
    ok: true,
    name: src.name ? src.name.split(/\s+/)[0].slice(0, 20) : null,
    factors: FACTORS.map((f) => {
      const found = purpose.factors.find((x) => x.id === f.id);
      return {
        id: f.id,
        label: f.label,
        remember: f.np,
        set: Boolean(found),
        sources: found?.sources.length ?? 0,
        daysLeft: found?.daysLeft ?? null,
        progressPct: found?.progressPct ?? null,
        suggested: f.suggested.body,
      };
    }),
    rules: { trackingEnabled: s.trackingEnabled, thresholdMinutes: s.nudgeThresholdMinutes, cooldownMinutes: s.nudgeCooldownMinutes, snoozeUntil: s.snoozeUntil, snoozed: s.snoozeUntil !== null && Date.parse(s.snoozeUntil) > ctx.now.getTime() },
  });
});

const Body = z.union([
  z.object({ add: z.enum(FACTOR_IDS) }).strict(),
  z.object({ preview: z.object({ minutes: z.number().int().min(1).max(120), ordinal: z.number().int().min(0).max(8) }).strict() }).strict(),
]);

export const POST = authed(async (ctx) => {
  const body = await readJson(ctx.req, Body);
  if ("add" in body) {
    const def = factorDef(body.add);
    const added = await addContext(ctx, def.suggested.kind, def.suggested.body); // typed by you = confirmed
    return json({ ok: true, added });
  }
  // A preview: your real purposes and your real task, but a PRETEND distraction. Nothing is stored or sent anywhere.
  const src = await purposeSources(ctx);
  const purpose = retrievePurpose({ contexts: src.contexts, goals: src.goals, today: src.date });
  const t = await getToday(ctx);
  const byId = new Map(t.tasks.map((x) => [x.id, x]));
  const task = (t.focus?.dailyQuestId ? byId.get(t.focus.dailyQuestId) : null) ?? t.tasks.find((x) => !x.done && !x.skipped && x.pillar === "mental") ?? t.tasks.find((x) => !x.done && !x.skipped) ?? null;
  const minute = t.time.hour * 60 + t.time.minute;
  const align = evaluateGoalAlignment({ factors: purpose.factors, task: task ? { title: task.title, pillar: task.pillar } : null, ordinal: body.preview.ordinal, localMinute: minute });
  const focus = purpose.factors.find((f) => f.id === align.focus) ?? null;
  const reminder = focus
    ? recoverFocus({
        name: src.name,
        focus,
        task: task ? { title: task.title, minutes: task.minutes } : null,
        minutes: body.preview.minutes,
        ordinal: body.preview.ordinal,
        minutesToBed: t.plan.bedtimeMinute - minute,
        focusRemainingMinutes: t.focus ? Math.ceil(t.focus.remainingSeconds / 60) : null,
      })
    : null;
  const say = (kind: "on_track" | "returned" | "mission_complete") => {
    const c = celebrateProgress({ kind, name: kind === "on_track" ? null : src.name, ordinal: body.preview.ordinal, factor: kind === "returned" ? align.taskFactor : null });
    return { message: c.message, say: c.say, pet: c.pet };
  };
  return json({
    ok: true,
    simulated: true,
    configured: purpose.configured,
    task: task ? { title: task.title.slice(0, 60), minutes: task.minutes } : null,
    score: t.score.score,
    factor: focus ? { id: focus.id, label: focus.label, progressPct: focus.progressPct, daysLeft: focus.daysLeft } : null,
    alignment: align,
    reminder,
    celebrations: { on_track: say("on_track"), returned: say("returned"), mission_complete: say("mission_complete") },
  });
});
