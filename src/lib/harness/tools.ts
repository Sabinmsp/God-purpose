/**
 * The tool registry. Every tool is READ-ONLY: it returns data plus the evidence that
 * data stands for. Agents can look at your information; they cannot change any of it.
 */
import type { ActivitySummary } from "../shared/lifeos/activity";
import type { YesterdayFacts } from "../shared/lifeos/yesterday";
import type { RecoveryInput, RecoveryResult } from "../shared/lifeos/recovery";
import type { LifeToday } from "../shared/lifeos/types";
import type { Evidence, ToolResult } from "./types";

export interface GoalRow {
  id: string;
  title: string;
  pillar: string;
  targetDate: string | null;
  progressPct: number | null;
}
export interface FinanceSummary {
  expenseEntriesToday: number;
  expensesTodayCents: number;
  savings: { id: string; name: string; savedCents: number; targetCents: number; targetDate: string | null }[];
}
export interface ContextRow {
  id: string;
  kind: string;
  body: string;
}
export interface MemoryRow {
  id: string;
  layer: "episodic" | "semantic" | "procedural";
  body: string;
  source: string;
}
export interface DayDigest {
  date: string;
  score: number | null;
  tasksDone: number;
  tasksPlanned: number;
  focusMinutes: number;
  distractionMinutes: number | null;
  /** Local hours at which tasks were completed. */
  doneHours: number[];
}
export interface ActivityData {
  enabled: boolean;
  fresh: boolean;
  summary: ActivitySummary;
  recovery: RecoveryResult;
  /** Recent minutes (category and app or site name only) so detect-distraction can be re-run. */
  recoveryInput: RecoveryInput;
  /** Reminders created today, including a pending one. Rotates which purpose and wording is used. */
  nudgesToday?: number;
}

/** Where the data comes from. The app reads the database; evaluations supply fixtures. */
export interface ToolEnv {
  now: number;
  date: string;
  localMinute: number;
  today(): Promise<LifeToday>;
  activity(): Promise<ActivityData>;
  goals(): Promise<GoalRow[]>;
  finance(): Promise<FinanceSummary>;
  /** Only context you have confirmed. Unconfirmed imports never reach an agent. */
  context(): Promise<ContextRow[]>;
  wellbeing(): Promise<{ sleepMinutes: number | null } | null>;
  memories(query: string, limit: number): Promise<MemoryRow[]>;
  recentReviews(days: number): Promise<DayDigest[]>;
  /** The stored review of the previous day, or null when none was saved. */
  yesterday(): Promise<YesterdayFacts | null>;
}

export interface ToolOutputs {
  get_today: LifeToday;
  get_activity_summary: ActivityData;
  get_goals: GoalRow[];
  get_finance_summary: FinanceSummary;
  get_context: ContextRow[];
  get_wellbeing: { sleepMinutes: number | null } | null;
  get_memories: MemoryRow[];
  get_recent_reviews: DayDigest[];
  get_yesterday: YesterdayFacts | null;
}
export type ToolName = keyof ToolOutputs;
export const TOOL_NAMES = [
  "get_today",
  "get_activity_summary",
  "get_goals",
  "get_finance_summary",
  "get_context",
  "get_wellbeing",
  "get_memories",
  "get_recent_reviews",
  "get_yesterday",
] as const satisfies readonly ToolName[];

export interface ToolArgs {
  query?: string;
  limit?: number;
  days?: number;
}

export interface ToolDef<N extends ToolName> {
  description: string;
  run(env: ToolEnv, args: ToolArgs): Promise<ToolResult<ToolOutputs[N]>>;
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const ev = (id: string, text: string, source: Evidence["source"], observed = true, untrusted = false): Evidence => ({
  id,
  text,
  source,
  observed,
  untrusted,
});

export const TOOLS: { [N in ToolName]: ToolDef<N> } = {
  get_today: {
    description: "Today's tasks, score, focus minutes, plan and time left.",
    async run(env) {
      const t = await env.today();
      const left = Math.max(0, t.plan.bedtimeMinute - (t.time.hour * 60 + t.time.minute));
      const evidence: Evidence[] = [
        ev("time:now", `Local time ${hhmm(t.time.hour * 60 + t.time.minute)}, bedtime ${hhmm(t.plan.bedtimeMinute)}, ${left} min left`, "database"),
        ev("score:today", `Score ${t.score.score ?? "unknown"}/100${t.score.provisional ? ` (provisional, ${t.score.coverage}% measured)` : ""}`, "database"),
        ev("focus:today", `${t.focusMinutes} focus min, ${t.focusSessions} completed sessions, target ${t.plan.focusTargetMinutes}`, "database"),
        ev("plan:today", t.plan.saved ? "A plan is saved for today" : "No plan saved yet; every task on the board counts", "database"),
        ...t.tasks.map((x) =>
          ev(`task:${x.id}`, `${x.done ? "Done" : "Open"} task: ${x.title} [${x.pillar}, about ${x.minutes} min]`, "database", true, true),
        ),
      ];
      return { data: t, evidence };
    },
  },
  get_activity_summary: {
    description: "Computer activity totals (minutes per category). Never window titles or addresses.",
    async run(env) {
      const a = await env.activity();
      const s = a.summary;
      const evidence: Evidence[] = [
        a.enabled && a.fresh
          ? ev(
              "activity:today",
              `Tracked ${s.trackedMinutes} min: ${s.productiveMinutes} productive, ${s.distractionMinutes} distraction, ${s.plannedBreakMinutes} planned break, ${s.inactiveMinutes} away`,
              "activitywatch",
            )
          : ev("activity:today", a.enabled ? "Activity tracker is not reachable; no activity data is available" : "Activity tracking is off", "activitywatch", false),
      ];
      if (a.recovery.distractedNow) {
        evidence.push(ev("activity:now", `During a focus session, about ${a.recovery.distractedMinutes} min on ${a.recovery.label ?? "a distracting site"}`, "activitywatch"));
      }
      return { data: a, evidence };
    },
  },
  get_goals: {
    description: "Your active goals from the game.",
    async run(env) {
      const g = await env.goals();
      return {
        data: g,
        evidence: g.map((x) =>
          ev(`goal:${x.id}`, `Goal: ${x.title} (${x.pillar})${x.targetDate ? `, target ${x.targetDate}` : ""}${x.progressPct !== null ? `, ${x.progressPct}% done` : ""}`, "database", true, true),
        ),
      };
    },
  },
  get_finance_summary: {
    description: "Money records you logged and your savings goals.",
    async run(env) {
      const f = await env.finance();
      return {
        data: f,
        evidence: [
          ev("finance:today", `${f.expenseEntriesToday} expense entries recorded today${f.expenseEntriesToday ? `, total ${money(f.expensesTodayCents)}` : ""}`, "database"),
          ...f.savings.map((s) =>
            ev(`savings:${s.id}`, `Savings goal ${s.name}: ${money(s.savedCents)} of ${money(s.targetCents)}${s.targetDate ? `, target ${s.targetDate}` : ""}`, "database", true, true),
          ),
        ],
      };
    },
  },
  get_context: {
    description: "Context you have confirmed (values, goals, constraints).",
    async run(env) {
      const c = await env.context();
      return { data: c, evidence: c.map((x) => ev(`context:${x.id}`, `${x.kind}: ${x.body}`, "user", true, true)) };
    },
  },
  get_wellbeing: {
    description: "Sleep you logged yourself.",
    async run(env) {
      const w = await env.wellbeing();
      const m = w?.sleepMinutes ?? null;
      return { data: w, evidence: m === null ? [] : [ev("wellbeing:sleep", `You logged ${Math.floor(m / 60)}h ${m % 60}m of sleep`, "user")] };
    },
  },
  get_memories: {
    description: "Approved lessons and past events relevant to a query.",
    async run(env, args) {
      const m = await env.memories(args.query ?? "", args.limit ?? 5);
      return { data: m, evidence: m.map((x) => ev(`memory:${x.id}`, `${x.layer} memory: ${x.body}`, "database", true, true)) };
    },
  },
  get_recent_reviews: {
    description: "Summaries of your recent days.",
    async run(env, args) {
      const r = await env.recentReviews(args.days ?? 7);
      return {
        data: r,
        evidence: r.map((d) => ev(`review:${d.date}`, `${d.date}: score ${d.score ?? "unknown"}, ${d.tasksDone}/${d.tasksPlanned} tasks, ${d.focusMinutes} focus min`, "database")),
      };
    },
  },
  get_yesterday: {
    description: "Yesterday's saved review: counts and titles of your own tasks. Missing data stays unknown.",
    async run(env) {
      const y = await env.yesterday();
      if (!y) return { data: null, evidence: [ev("review:yesterday", "No review was saved for yesterday", "database", false)] };
      return {
        data: y,
        evidence: [
          ev(
            "review:yesterday",
            `${y.date}: ${y.tasksDone}/${y.tasksPlanned} commitments, ${y.focusMinutes} focus min${y.score !== null ? `, score ${y.score}${y.provisional ? " (provisional)" : ""}` : ""}${y.distractionMinutes !== null ? `, ${y.distractionMinutes} min distraction` : ", screen time not tracked"}`,
            "database",
          ),
          ...y.remaining.slice(0, 2).map((t, k) => ev(`review:yesterday:open${k}`, `Still open from yesterday: ${t}`, "database", true, true)),
        ],
      };
    },
  },
};
