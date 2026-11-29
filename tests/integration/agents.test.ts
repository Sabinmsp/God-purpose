import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as stepAction } from "@/app/api/coach/steps/[id]/[action]/route";
import { GET as goalCron } from "@/app/api/cron/goal/route";
import { POST as pushGoal } from "@/app/api/push/goal/route";
import { AGENT_PROMPTS } from "@/lib/server/ai/prompt";
import { AiError, setAiProvider, type AgentStepRequest, type AgentStepResult, type AiProvider, type AiRequest } from "@/lib/server/ai/provider";
import { setPushSender } from "@/lib/server/push/send";
import { sendChat } from "@/lib/server/services/ai";
import { runGoalReminders, snoozeFromToken } from "@/lib/server/services/coach";
import { pillarXp } from "@/lib/server/services/progress";
import { seedPlayer } from "@/lib/server/services/seed";
import { buildState } from "@/lib/server/services/state";
import { saveCheckin } from "@/lib/server/services/wellbeing";
import type { AiReply } from "@/lib/shared/ai";
import { darwinInstant } from "@/lib/shared/coach";
import type { PushPayload } from "@/lib/shared/nudge";
import { apiRequest, closeDb, ctxAt, params, resetDb, sessionCookie } from "../helpers/db";

/**
 * A scripted model for the agent loop. Each round, the next script entry
 * decides what the "model" does, and can look at the request (for example
 * the tool results it was sent back) the way a real model would.
 */
type Round = (req: AgentStepRequest) => Omit<AgentStepResult, "raw">;
class ScriptedAgent implements AiProvider {
  readonly name = "scripted";
  readonly model = "scripted-agent";
  requests: AgentStepRequest[] = [];
  replies = 0;
  script: Round[] = [];
  fail: AiError | null = null;
  async step(req: AgentStepRequest): Promise<AgentStepResult> {
    // The harness passes the turns array by reference; keep a copy as it was at this round.
    this.requests.push({ ...req, turns: [...req.turns] });
    if (this.fail) throw this.fail;
    const next = this.script.shift();
    if (!next) throw new Error("script ran out");
    const out = next(req);
    return { ...out, raw: [{ type: "text", text: out.text }, ...out.calls.map((c) => ({ type: "tool_use", ...c }))] };
  }
  async reply(_req: AiRequest): Promise<AiReply> {
    this.replies++;
    return { reply: "Plain answer without tools.", proposed_missions: [], proposed_memories: [] };
  }
}

let n = 0;
const call = (name: string, input: Record<string, unknown>) => ({ id: `call_${++n}`, name, input });
const tools = (...calls: ReturnType<typeof call>[]): Round => () => ({ stop: "tool_use", text: "", calls });
const say = (text: string): Round => () => ({ stop: "end_turn", text, calls: [] });
/** The results the harness sent back for the latest round. */
const lastResults = (req: AgentStepRequest) => req.turns.at(-1)!.results!.map((r) => ({ ...JSON.parse(r.content), isError: r.isError }));

// Monday 30 Nov 2026, Darwin time (UTC+09:30).
const at = (date: string, hm: string) => darwinInstant(date, hm);
const MON = "2026-11-30";
const TUE = "2026-12-01";
const WED = "2026-12-02";

let base: Awaited<ReturnType<typeof resetDb>>;
let agent: ScriptedAgent;
let pushes: PushPayload[];

beforeEach(async () => {
  base = await resetDb(at(MON, "09:00"));
  agent = new ScriptedAgent();
  setAiProvider(agent);
  pushes = [];
  setPushSender(async (_t, payload) => {
    pushes.push(JSON.parse(payload));
    return "ok";
  });
  await base.sql`
    insert into push_subscriptions (player_id, endpoint, p256dh, auth)
    values (${base.playerId}, 'https://fcm.googleapis.com/fcm/send/test-device', 'key', 'auth')
  `;
});
afterEach(() => {
  setAiProvider(undefined);
  setPushSender(undefined);
});
afterAll(closeDb);

const chat = (when: Date, message: string, pillar: "mental" | null = "mental") => sendChat(ctxAt(base, when), { message, pillar });

const GOAL = {
  pillar: "mental",
  title: "Ship my portfolio site",
  done_definition: ["3 projects, each with a summary and screenshots", "Live at my own domain", "Shared with 5 people"],
  deadline: "2026-12-28",
  session_minutes: 30,
  days_of_week: [1, 2, 3, 4, 5],
  remind_at: "19:30",
  replaces_current: false,
};
const STEP = {
  pillar: "mental",
  title: "Write the project summary for your portfolio",
  minutes: 30,
  smaller_title: "Write the first two sentences of the project summary",
  smaller_minutes: 10,
  proof: null,
};

/** Monday noon: the player sets the goal in chat; returns the step id. */
async function setGoalInChat() {
  agent.script = [
    tools(call("read_pillar", { pillar: "mental" })),
    // First try is too long for a 30-minute session: the app refuses it and the model corrects it.
    tools(call("save_goal", GOAL), call("set_next_step", { ...STEP, minutes: 45 })),
    tools(call("set_next_step", STEP)),
    say("Saved. Your first step is the project summary, and I'll remind you weekdays at 7:30pm."),
  ];
  const res = await chat(at(MON, "12:00"), "I want to ship my portfolio in four weeks. I have 30 minutes on weekday evenings.");
  const [{ id }] = await base.sql<{ id: string }[]>`select id from goal_steps where player_id = ${base.playerId} and status = 'next'`;
  return { res, stepId: id };
}

describe("one journey: goal in chat → reminder → snooze → done once → back the next day", () => {
  it("works end to end", async () => {
    // ── 1. Set the goal in chat ────────────────────────────────────────────
    const { res, stepId } = await setGoalInChat();

    // The model was talking to the Mental coach, with tools and real game data.
    expect(agent.requests[0].system).toBe(AGENT_PROMPTS.mental);
    expect(agent.requests[0].tools.map((t) => t.name)).toContain("record_completion");
    expect(agent.requests[0].context).toContain("Pillar goals");
    expect(agent.requests[0].context).toContain("Mental (Librarian Iris): no goal yet.");

    // Round 2 sent back the REAL results: the goal saved, the 45-minute step refused with the reason.
    const round2 = lastResults(agent.requests[2]);
    expect(round2[0]).toMatchObject({ ok: true, isError: false, first_reminder: "Mon 19:30" });
    expect(round2[1]).toMatchObject({ ok: false, isError: true });
    expect(round2[1].error).toContain("30 min per session");
    expect(lastResults(agent.requests[3])[0]).toMatchObject({ ok: true, step_id: stepId, on_board_today: true });

    // The reply carries chips from the action log, including the failure.
    expect(res.actions.map((a) => [a.tool, a.ok])).toEqual([
      ["read_pillar", true],
      ["save_goal", true],
      ["set_next_step", false],
      ["set_next_step", true],
    ]);
    expect(res.messages[1]).toMatchObject({ role: "assistant", pillar: "mental" });
    const [{ linked }] = await base.sql<{ linked: number }[]>`select count(*)::int as linked from ai_actions where message_id = ${res.messages[1].id}`;
    expect(linked).toBe(4);

    // Saved for real: goal (also on the Goals panel), plan, step on today's board, first reminder.
    let state = await buildState(ctxAt(base, at(MON, "12:01")));
    const goal = state.coach.goals[0];
    expect(goal).toMatchObject({ pillar: "mental", title: "Ship my portfolio site", sessionMinutes: 30, daysOfWeek: [1, 2, 3, 4, 5], remindAt: "19:30" });
    expect(goal.next).toMatchObject({ id: stepId, title: STEP.title, size: "full" });
    expect(state.goals.some((g) => g.title === "Ship my portfolio site" && g.status === "active")).toBe(true);
    expect(state.today.quests.find((q) => q.title === `🎯 ${STEP.title}`)).toMatchObject({ pillar: "mental", status: "open", xp: 30 });
    expect(goal.nextReminderAt).toBe(at(MON, "19:30").toISOString());

    // ── 2. 7:31pm: the scheduler sends the reminder with the game closed ───
    let run = await runGoalReminders(base.sql, at(MON, "19:31"));
    expect(run).toMatchObject({ claimed: 1, sent: 1, delivered: 1 });
    expect(pushes).toHaveLength(1);
    const reminder = pushes[0];
    expect(reminder.title).toContain("Librarian Iris");
    expect(reminder.fallback).toContain("Write the project summary for your portfolio · 30 min");
    expect(reminder.goal!.start).toBe(`/?view=today&step=${stepId}`);
    expect(reminder.goal!.later).toBeTruthy();
    // A second scheduler call at the same time sends nothing new.
    expect((await runGoalReminders(base.sql, at(MON, "19:32"))).claimed).toBe(0);
    // The next regular reminder is already waiting for Tuesday.
    state = await buildState(ctxAt(base, at(MON, "19:32")));
    expect(state.coach.goals[0].nextReminderAt).toBe(at(TUE, "19:30").toISOString());

    // ── 3. "Later" on the notification: comes back 30 minutes later ────────
    const later = await snoozeFromToken(base.sql, reminder.goal!.later!, at(MON, "19:33"));
    expect(later.title).toBe("⏰ Later it is: 20:03");
    expect((await runGoalReminders(base.sql, at(MON, "20:00"))).sent).toBe(0);
    run = await runGoalReminders(base.sql, at(MON, "20:04"));
    expect(run.sent).toBe(1);
    expect(pushes[1].fallback).toContain("Write the project summary");

    // ── 4. Done, once: told in chat; a second attempt changes nothing ──────
    const xpBefore = (await pillarXp(base.sql, base.playerId)).mental;
    agent.script = [
      tools(
        call("record_completion", { pillar: "mental", step_id: stepId, evidence: "I finished the project summary", note: "" }),
        call("record_completion", { pillar: "mental", step_id: stepId, evidence: "I finished the project summary", note: "" }),
      ),
      (req) => {
        const [first, second] = lastResults(req);
        expect(first).toMatchObject({ ok: true, xp_awarded: 30, completed_on: MON });
        expect(second).toMatchObject({ ok: false, isError: true });
        expect(second.error).toContain("Already recorded as done");
        return { stop: "tool_use", text: "", calls: [call("set_next_step", { ...STEP, title: "Add screenshots for project 1", smaller_title: "Take one screenshot of project 1" })] };
      },
      say("Brilliant. Recorded. Next up: screenshots for project 1."),
    ];
    const done = await chat(at(MON, "20:40"), "I finished the project summary! Took 25 minutes.");
    expect(done.actions.map((a) => [a.tool, a.ok])).toEqual([
      ["record_completion", true],
      ["record_completion", false],
      ["set_next_step", true],
    ]);
    expect((await pillarXp(base.sql, base.playerId)).mental - xpBefore).toBe(30);
    // The game's own "I did it" button can't count it again either.
    const cookie = await sessionCookie(base);
    const again = await stepAction(apiRequest(`/api/coach/steps/${stepId}/done`, { cookie, body: {} }), params({ id: stepId, action: "done" }));
    expect(again.status).toBe(409);
    expect((await pillarXp(base.sql, base.playerId)).mental - xpBefore).toBe(30);

    // ── 5. Tuesday: reminder arrives, the player skips the day ─────────────
    expect((await runGoalReminders(base.sql, at(TUE, "19:31"))).sent).toBe(1);
    expect(pushes.at(-1)!.fallback).toContain("Add screenshots for project 1");

    // ── 6. Wednesday: tired. The reminder resumes from the last step, smaller.
    await saveCheckin(ctxAt(base, at(WED, "18:00")), { energy: 2 });
    expect((await runGoalReminders(base.sql, at(WED, "19:31"))).sent).toBe(1);
    const wed = pushes.at(-1)!;
    expect(wed.fallback).toContain("Take one screenshot of project 1");
    expect(wed.fallback).toContain("Low-energy day");

    // "What did I finish, and what should I do next?" is answered from records.
    agent.script = [
      tools(call("read_pillar", { pillar: "mental" })),
      (req) => {
        const [read] = lastResults(req);
        expect(read.goal.done[0]).toMatchObject({ title: STEP.title, completedOn: MON });
        expect(read.goal.next).toMatchObject({ title: "Add screenshots for project 1", size: "small" });
        expect(read.goal.missedDays).toBe(1);
        expect(read.checkinToday).toMatchObject({ energy: 2 });
        return { stop: "end_turn", text: "You finished the project summary on Monday. Tonight, just take one screenshot.", calls: [] };
      },
    ];
    const back = await chat(at(WED, "19:40"), "What did I finish, and what should I do next?");
    expect(back.messages[1].content).toContain("project summary");
    expect(agent.requests.at(-1)!.context).toContain("Finished steps: 1");
  });
});

describe("the harness stays in charge", () => {
  it("never records a step the player didn't say they finished", async () => {
    const { stepId } = await setGoalInChat();
    agent.script = [
      tools(call("record_completion", { pillar: "mental", step_id: stepId, evidence: "I finished it", note: "" })),
      (req) => {
        expect(lastResults(req)[0]).toMatchObject({ ok: false, isError: true });
        return { stop: "end_turn", text: "Let me know once it's done.", calls: [] };
      },
    ];
    await chat(at(MON, "13:00"), "I'll do the summary tonight.");
    const [step] = await base.sql<{ status: string }[]>`select status from goal_steps where id = ${stepId}`;
    expect(step.status).toBe("next");
  });

  it("refuses another player's step, even with a valid-looking id", async () => {
    const { stepId } = await setGoalInChat();
    const [other] = await base.sql<{ id: string }[]>`insert into players (display_name) values ('Mallory') returning id`;
    await base.sql.begin((tx) => seedPlayer(tx, other.id, MON));
    agent.script = [
      tools(call("record_completion", { pillar: "mental", step_id: stepId, evidence: "done it", note: "" })),
      (req) => {
        expect(lastResults(req)[0]).toMatchObject({ ok: false, error: "Step not found" });
        return { stop: "end_turn", text: "That isn't your step.", calls: [] };
      },
    ];
    await sendChat(ctxAt({ sql: base.sql, playerId: other.id }, at(MON, "13:00")), { message: "done it", pillar: "mental" });
    const [step] = await base.sql<{ status: string }[]>`select status from goal_steps where id = ${stepId}`;
    expect(step.status).toBe("next");
  });

  it("runs no tools from a refused or cut-off round", async () => {
    agent.script = [() => ({ stop: "max_tokens", text: "", calls: [call("save_goal", GOAL)] })];
    const cut = await chat(at(MON, "12:00"), "Set my goal");
    expect(cut.actions).toEqual([]);
    agent.script = [() => ({ stop: "refusal", text: "", calls: [call("save_goal", GOAL)] })];
    await expect(chat(at(MON, "12:05"), "Set my goal")).rejects.toMatchObject({ status: 422 });
    const [{ n }] = await base.sql<{ n: number }[]>`select count(*)::int as n from pillar_goals`;
    expect(n).toBe(0);
  });

  it("falls back to a plain answer when the tool-using model is down before anything happened", async () => {
    agent.fail = new AiError("unavailable", "down");
    const res = await chat(at(MON, "12:00"), "Hello");
    expect(agent.replies).toBe(1);
    expect(res.messages[1].content).toBe("Plain answer without tools.");
  });

  it("keeps each coach's conversation separate", async () => {
    agent.script = [say("Mental here.")];
    await chat(at(MON, "12:00"), "hi", "mental");
    agent.script = [say("Four Wins AI here.")];
    await chat(at(MON, "12:01"), "hi", null);
    expect(agent.requests[1].system).toBe(AGENT_PROMPTS.all);
    expect(agent.requests[1].history).toEqual([]);
  });
});

describe("the game's buttons and the scheduler endpoints", () => {
  it("make it smaller, remind me later, I did it", async () => {
    const { stepId } = await setGoalInChat();
    const cookie = await sessionCookie(base);
    const press = (action: string) => stepAction(apiRequest(`/api/coach/steps/${stepId}/${action}`, { cookie, body: {} }), params({ id: stepId, action }));
    let body = await (await press("smaller")).json();
    expect(body.state.coach.goals[0].next).toMatchObject({ size: "small" });
    expect(body.state.today.quests.find((q: { title: string }) => q.title.startsWith("🎯"))).toMatchObject({ title: `🎯 ${STEP.smaller_title}`, xp: 15 });
    body = await (await press("later")).json();
    expect(body.state.coach.goals[0].next.remindAt).toBeTruthy();
    body = await (await press("done")).json();
    expect(body.state.coach.goals[0].next).toBeNull();
    // Newest finished step first, whatever order the database returns rows in.
    await base.sql`update goal_steps set completed_at = completed_at - interval '1 day', completed_on = completed_on - 1 where id = ${stepId}`;
    agent.script = [tools(call("set_next_step", { ...STEP, title: "Second step", smaller_title: "Second step, smaller" })), say("ok")];
    await chat(at(MON, "12:30"), "next");
    const [second] = await base.sql<{ id: string }[]>`select id from goal_steps where title = 'Second step'`;
    await stepAction(apiRequest(`/api/coach/steps/${second.id}/done`, { cookie, body: {} }), params({ id: second.id, action: "done" }));
    const after = await buildState(ctxAt(base, at(MON, "12:31")));
    expect(after.coach.goals[0].done.map((d) => d.title)).toEqual(["Second step", STEP.title]);
    expect(body.state.coach.goals[0].done[0]).toMatchObject({ id: stepId, proof: "confirmed", size: "small" });
    expect(body.events.some((e: { type: string }) => e.type === "xp")).toBe(true);
    expect((await stepAction(apiRequest(`/api/coach/steps/${stepId}/done`, { body: {} }), params({ id: stepId, action: "done" }))).status).toBe(401);
  });

  it("an in-game record proves a step by itself", async () => {
    await setGoalInChat();
    agent.script = [
      tools(call("set_next_step", { ...STEP, title: "Learn CSS grid and log a learning note", smaller_title: "Read one CSS grid example", proof: "learning" })),
      say("When you log the learning note, the step completes itself."),
    ];
    await chat(at(MON, "12:10"), "Next step please");
    const cookie = await sessionCookie(base);
    const { POST: postJournal } = await import("@/app/api/journal/route");
    // Journal routes run on the real clock; this checks the step closes from the record, not the date.
    await base.sql`update goal_steps set created_at = now()`;
    await postJournal(apiRequest("/api/journal", { cookie, body: { kind: "learning", body: "Grid areas make page layout simple" } }));
    const [step] = await base.sql<{ status: string; proof: string }[]>`select status, proof from goal_steps where proof_key = 'learning'`;
    expect(step).toMatchObject({ status: "done", proof: "in_game" });
  });

  it("the cron endpoint needs CRON_SECRET when one is set; Later needs a valid token", async () => {
    process.env.CRON_SECRET = "s3cret-for-tests";
    try {
      expect((await goalCron(apiRequest("/api/cron/goal", { origin: null }))).status).toBe(401);
      const ok = await goalCron(new (await import("next/server")).NextRequest("http://localhost:3000/api/cron/goal", { headers: { authorization: "Bearer s3cret-for-tests" } }));
      expect(ok.status).toBe(200);
      expect(Object.keys(await ok.json()).sort()).toEqual(["claimed", "delivered", "ok", "sent", "skipped"]);
    } finally {
      delete process.env.CRON_SECRET;
    }
    const bad = await pushGoal(apiRequest("/api/push/goal", { body: { token: `${crypto.randomUUID()}.1999999999.${"x".repeat(43)}`, action: "later" } }));
    expect(bad.status).toBe(403);
  });
});
