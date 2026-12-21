import { z } from "zod";
import { PILLARS, type Pillar } from "./pillars";
import { ALLOWED_QUEST_XP } from "./progression";

export const MEMORY_CATEGORIES = ["goal", "routine", "preference", "career", "fitness", "financial", "deadline", "other"] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export const MEMORY_LABELS: Record<MemoryCategory, string> = {
  goal: "Personal goal",
  routine: "Routine",
  preference: "Preference",
  career: "Career",
  fitness: "Fitness target",
  financial: "Financial target",
  deadline: "Deadline",
  other: "Other",
};

/** Starting points for the Coach tab; the player can edit them freely. */
export const COACH_PRESETS = [
  {
    label: "Strict coach",
    text: "Be a strict coach. Hold me accountable with my records every time. If I didn't log it, say I didn't do it. No excuses, no sugar-coating, short sentences. Push me to do the hard thing first.",
  },
  {
    label: "Kind mentor",
    text: "Be a kind, patient mentor. I get discouraged easily, so notice small wins first, then tell me honestly what to fix. Explain why each step matters.",
  },
  {
    label: "Short and direct",
    text: "Keep every answer under 5 lines. Tell me the single most important thing to do next and nothing else unless I ask.",
  },
  {
    label: "Job-hunt focus",
    text: "My number one priority is getting a job. Connect every answer to that. Each day give me at least one job-hunt action and ask me how many applications I sent.",
  },
] as const;

/**
 * Slash commands for the chat. The player sees and stores the short command;
 * the server swaps in the full request before it reaches the model.
 */
export const SLASH_COMMANDS: Record<string, string> = {
  "/weekly-report":
    "Write my weekly report from the \"Last 7 days\" section of <game_data>. Give the headline, what went well (with real numbers), the pillar I neglected most, any wellbeing pattern the check-ins show, and ONE small action for tomorrow that fixes the weakest pillar. Use only recorded facts, and say plainly if the week was quiet.",
};

export const SUGGESTED_QUESTIONS = [
  "/weekly-report",
  "What should I focus on today?",
  "Why am I not progressing? Be honest and use my records.",
  "I have no job and no money. Help me start.",
  "Give me one thing I can do in the next hour to get closer to a job.",
  "Make me a 7-day plan to find work.",
  "What skills can I learn for free that employers pay for?",
  "How can I earn some money this week?",
  "Help me improve my CV. Ask me what you need.",
  "I feel stuck and unmotivated. What is the smallest step?",
  "How am I progressing?",
  "Help me plan tomorrow.",
  "Review my Four Wins.",
  "Suggest a mission for today.",
] as const;

export const AI_LIMITS = {
  messageChars: 2000,
  /** The player's own "how my coach should act" instructions. */
  coachChars: 1500,
  memoryChars: 300,
  /** Requests per player per window (spend and abuse protection). */
  perWindow: 20,
  windowMs: 10 * 60 * 1000,
  perDay: 150,
  historyTurns: 12,
  maxMissionProposals: 4,
  maxMemoryProposals: 3,
  maxPanelLinks: 3,
};

/**
 * The four pillar mentors: AI agents that each look after one pillar of the
 * player's growth. They live in the village's rooms and share the player's
 * records and approved memories, but keep their own conversations.
 */
export const MENTORS = [
  {
    id: "iris",
    name: "Librarian Iris",
    pillar: "mental",
    icon: "📚",
    role: "Mind mentor",
    focus: "mental health (stress, mood, worry, rest for the mind), focus, learning and building skills that lead to work",
    starters: ["I feel stressed. Help me today.", "What should I learn this week?", "I can't focus. Help me."],
  },
  {
    id: "rafa",
    name: "Coach Rafa",
    pillar: "physical",
    icon: "💪",
    role: "Health mentor",
    focus: "good health: movement, training, sleep, food, water, recovery and energy",
    starters: ["Plan my training this week.", "I have no energy. What do I change?", "Give me a 20-minute home workout."],
  },
  {
    id: "hana",
    name: "Keeper Hana",
    pillar: "spiritual",
    icon: "🧘",
    role: "Spirit mentor",
    focus: "connection with God: prayer, scripture or sacred reading, worship, gratitude, reflection, values and calm",
    starters: ["Help me pray and reflect today.", "I feel far from God. Where do I start?", "Give me a 10-minute quiet time."],
  },
  {
    id: "otto",
    name: "Banker Otto",
    pillar: "financial",
    icon: "💰",
    role: "Money mentor",
    focus: "money: earning, the job hunt, spending, saving, debt and money habits",
    starters: ["How do I earn money this week?", "Help me find work.", "Review my savings goals."],
  },
] as const;
export type MentorId = (typeof MENTORS)[number]["id"];
export const MENTOR_IDS = MENTORS.map((m) => m.id) as [MentorId, ...MentorId[]];
export const MENTORS_BY_ID = Object.fromEntries(MENTORS.map((m) => [m.id, m])) as Record<MentorId, (typeof MENTORS)[number]>;

// ── Request bodies ────────────────────────────────────────────────────────

/** Approximate location, sent only on messages where the player ticked "share". */
export const approxLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

export const aiChatSchema = z.object({
  message: z.string().trim().min(1).max(AI_LIMITS.messageChars),
  location: approxLocationSchema.nullable().optional(),
  /** Which mentor is answering; omitted or null is the all-round companion. */
  mentor: z.enum(MENTOR_IDS).nullable().optional(),
});

export const memoryInputSchema = z.object({
  category: z.enum(MEMORY_CATEGORIES),
  content: z.string().trim().min(1).max(AI_LIMITS.memoryChars),
});

export const memoryPatchSchema = memoryInputSchema.partial().refine((m) => m.category || m.content, "Nothing to update");

export const proposalDecisionSchema = z.object({
  decision: z.enum(["approve", "dismiss"]),
  /** Missions only: also keep it on the daily board (default: today only). */
  repeat: z.boolean().default(false),
});

/** Places in the app the guide may point the player to. Navigation only: the player taps to go. */
export const APP_PANELS = [
  { id: "quests", label: "Daily quests", what: "today's missions across the four pillars; complete, skip or add them" },
  { id: "journey", label: "75-day journey", what: "the campaign map: which days were won and the buildings it grows" },
  { id: "weekly", label: "Weekly review", what: "the last 7 days counted from records, with a focus pillar" },
  { id: "study", label: "Notes & quiz", what: "linked notes and flashcards with a spaced-repetition quiz" },
  { id: "goals", label: "Goals & calendar", what: "goals with deadlines, and the calendar of past days" },
  { id: "achievements", label: "Trophies", what: "achievements earned and still locked" },
  { id: "mental", label: "Mind Temple", what: "Mental pillar: mental quests, a learning log and goals" },
  { id: "physical", label: "Strength Arena", what: "Physical pillar: training, body log and weigh-ins, recovery" },
  { id: "spiritual", label: "Spirit Sanctuary", what: "Spiritual pillar: gratitude, reflection and goals" },
  { id: "financial", label: "Wealth Kingdom Bank", what: "Financial pillar: savings vaults, income and spending" },
  { id: "focus", label: "Research Desk", what: "a focus timer for deep work, coding or study that ends by marking a Mental mission done, plus a learning note" },
  { id: "altar", label: "Shrine", what: "prayer timer, sacred reading (e.g. Bhagavad Gita chapter and verse) with a reflection, and three gratitude notes" },
  { id: "profile", label: "Character sheet", what: "levels, stats and what the player has equipped" },
  { id: "settings", label: "Settings", what: "reminders, rest days, privacy, Connect Claude (use your own Claude as your coach), export and account" },
] as const;
export type AppPanelId = (typeof APP_PANELS)[number]["id"];
export const APP_PANEL_IDS = APP_PANELS.map((p) => p.id) as [AppPanelId, ...AppPanelId[]];

// ── What the model must return (structured output) ────────────────────────

export const aiReplySchema = z.object({
  reply: z.string().describe("The message shown to the player. Plain text, short paragraphs or simple lists."),
  proposed_missions: z
    .array(
      z.object({
        pillar: z.enum(PILLARS),
        title: z.string().describe("Concrete, doable action, under 80 characters."),
        xp: z.number().int().describe(`One of ${ALLOWED_QUEST_XP.join(", ")} — larger for harder tasks.`),
        reason: z.string().describe("One sentence on why this helps, based on the player's data."),
      }),
    )
    .describe("Missions to offer as approval cards. Empty unless suggesting specific new missions helps."),
  proposed_memories: z
    .array(
      z.object({
        category: z.enum(MEMORY_CATEGORIES),
        content: z.string().describe("A durable fact the player stated explicitly in this conversation."),
      }),
    )
    .describe("Facts the player explicitly told you that are worth remembering. Never your own guesses."),
  open_panels: z
    .array(z.enum(APP_PANEL_IDS))
    .optional()
    .describe("Up to 3 places in the app to offer as buttons (e.g. \"study\" when suggesting a quiz). Empty unless a screen would genuinely help."),
});
export type AiReply = z.infer<typeof aiReplySchema>;

// ── API views ─────────────────────────────────────────────────────────────

export interface AiMessageView {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface MissionProposal {
  pillar: Pillar;
  title: string;
  xp: number;
  reason: string;
}

export interface MemoryProposal {
  category: MemoryCategory;
  content: string;
}

export type AiProposalView =
  | { id: string; messageId: string | null; kind: "mission"; payload: MissionProposal; status: "pending" | "approved" | "dismissed" }
  | { id: string; messageId: string | null; kind: "memory"; payload: MemoryProposal; status: "pending" | "approved" | "dismissed" };

export interface AiMemoryView {
  id: string;
  category: MemoryCategory;
  content: string;
  source: "user" | "ai_approved";
  updatedAt: string;
}

export interface AiStatus {
  configured: boolean;
  provider: string;
  model: string | null;
  memoryEnabled: boolean;
  remainingToday: number;
}

/** Rounds coordinates to ~1 km before they can leave the browser. */
export function approximate(lat: number, lon: number) {
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
}
