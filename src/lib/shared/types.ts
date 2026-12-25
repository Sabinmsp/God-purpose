import type { Forecast } from "./forecast";
import type { RewardView } from "./rewards";
import type { WeeklyBoss } from "./boss";
import type { ReminderLevel } from "./nudge";
import type { CampaignDay, CampaignInfo, CampaignProgress } from "./campaign";
import type { Pillar } from "./pillars";
import type { LevelProgress } from "./progression";
import type { Equipped } from "./unlocks";
import type { WellbeingView } from "./wellbeing";

export type QuestStatus = "open" | "done" | "skipped" | "moved";

export interface DailyQuest {
  id: string;
  questDefId: string;
  pillar: Pillar;
  title: string;
  xp: number;
  status: QuestStatus;
  xpAwarded: number;
  autoKey: string | null;
  autoOnly: boolean;
}

export interface QuestDefinition {
  id: string;
  pillar: Pillar;
  title: string;
  xp: number;
  autoKey: string | null;
  autoOnly: boolean;
  onBoard: boolean;
  daysOfWeek: number[];
  goalId: string | null;
}

export interface SavingsGoalView {
  id: string;
  key: string;
  name: string;
  targetCents: number;
  balanceCents: number;
  progress: number;
  startDate: string;
  targetDate: string | null;
  /** Cents per month still needed to hit the target date, if one is set. */
  monthlyNeededCents: number | null;
}

export interface LedgerRow {
  id: string;
  goalId: string;
  goalName: string;
  kind: "deposit" | "withdrawal" | "adjustment";
  amountCents: number;
  note: string;
  occurredOn: string;
}

export interface FinanceEntryView {
  id: string;
  kind: "income" | "expense" | "transfer";
  amountCents: number;
  category: string;
  note: string;
  occurredOn: string;
}

export interface FinanceSummary {
  monthStart: string;
  incomeCents: number;
  expenseCents: number;
  transferCents: number;
  netCents: number;
  todayExpenseCount: number;
  recent: FinanceEntryView[];
}

export interface MeasurementView {
  id: string;
  date: string;
  weightKg: number | null;
  waistCm: number | null;
  bodyFatPct: number | null;
  notes: string;
}

export interface WorkoutSetView {
  exercise: string;
  weightKg: number;
  reps: number;
  sets: number;
}

export interface WorkoutView {
  id: string;
  date: string;
  title: string;
  kind: "strength" | "cardio" | "mobility" | "sport" | "other";
  durationMin: number;
  notes: string;
  sets: WorkoutSetView[];
}

export interface BodySummary {
  latest: MeasurementView | null;
  startWeightKg: number | null;
  targetWeightKg: number | null;
  physiqueProgress: number;
  physiqueTier: 0 | 1 | 2 | 3;
  measurements: MeasurementView[];
  workouts: WorkoutView[];
  workoutsThisWeek: number;
  workoutsTotal: number;
  prs: { exercise: string; weightKg: number; date: string }[];
}

export interface GoalMilestone {
  label: string;
  value: number;
}

export interface GoalView {
  id: string;
  pillar: Pillar;
  title: string;
  description: string;
  unit: string;
  startValue: number | null;
  targetValue: number | null;
  currentValue: number | null;
  linkedSource: string | null;
  startDate: string;
  targetDate: string | null;
  /** The linked vault's own target date, when it has one. */
  vaultDate: string | null;
  milestones: GoalMilestone[];
  notes: string;
  status: "active" | "completed" | "paused" | "archived";
  progress: number;
  linkedQuestIds: string[];
  /** Why it matters, how you know it is done, the part you control and what waiting costs. Your words, or empty. */
  reason: string;
  doneWhen: string;
  weeklyCommitment: string;
  delayCost: string;
  reviewDate: string | null;
  /** Your one main goal. */
  primary: boolean;
}

export interface JournalEntryView {
  id: string;
  date: string;
  kind: "journal" | "gratitude" | "reflection" | "learning";
  body: string;
}

export interface ProgressSnapshot {
  at: string;
  pillarXp: Record<Pillar, number>;
  levels: Record<Pillar, number>;
  overallLevel: number;
  savings: Record<string, number>;
  unlocks: string[];
  achievements: string[];
  streak: number;
  physiqueTier: number;
  stages?: Record<Pillar, number>;
  fourWinsDays?: number;
  tier?: number;
}

export interface WelcomeData {
  firstVisit: boolean;
  since: string | null;
  xpGained: Record<Pillar, number>;
  levelUps: { pillar: Pillar | "overall"; from: number; to: number }[];
  newUnlocks: string[];
  newAchievements: string[];
  vaults: { key: string; name: string; progress: number; deltaCents: number }[];
  streak: number;
  physiqueChanged: boolean;
  stageUps: { pillar: Pillar; from: number; to: number }[];
  fourWinsGained: number;
  evolvedTo: number | null;
}

export interface DayProgress {
  date: string;
  xp: number;
  quests: number;
  pillars: Pillar[];
  rest: boolean;
}

export interface GameState {
  now: { date: string; hour: number; minute: number; weekday: number; timezone: string };
  player: {
    name: string;
    characterClass: string;
    startingAge: number;
    position: { scene: string; x: number | null; y: number | null; facing: string };
    equipped: Equipped;
    settings: PlayerSettings;
  };
  stats: {
    pillars: Record<Pillar, LevelProgress>;
    overall: LevelProgress & { totalXp: number };
    streak: { current: number; best: number; activeToday: boolean };
    /** Most recent Darwin day with a completed quest; null before the first win. */
    lastWinDate: string | null;
    pillarStreaks: Record<Pillar, number>;
    /** All-time completed missions per pillar (the INT/STR/WIS/WEA attributes). */
    missionsDone: Record<Pillar, number>;
  };
  /** Lifetime learning entries on the Mind Temple shelf. */
  learningEntries: number;
  /** Self-reported Brain & Wellbeing check-ins. */
  wellbeing: { today: WellbeingView | null; recent: WellbeingView[] };
  today: {
    quests: DailyQuest[];
    xpToday: Record<Pillar, number>;
    dailyCap: number;
    rest: { all: boolean; physical: boolean };
    fourWins: boolean;
    journal: JournalEntryView[];
  };
  week: DayProgress[];
  /** This week's boss: last week's weakest pillar, beaten by winning it on 4 of 7 days. */
  boss: WeeklyBoss;
  /** Current month up to today, for the habit calendar. */
  calendar: { month: string; days: DayProgress[] };
  campaign: CampaignInfo & {
    totalDays: number;
    dayNumber: number;
    days: CampaignDay[];
    progress: CampaignProgress;
  };
  questLibrary: QuestDefinition[];
  savings: {
    goals: SavingsGoalView[];
    totalTargetCents: number;
    totalBalanceCents: number;
    recent: LedgerRow[];
  };
  finance: FinanceSummary;
  body: BodySummary;
  goals: GoalView[];
  /** The real-life reward the player is working toward, with its ladder of treats (null when none is set). */
  reward: RewardView | null;
  /** Today's chance, the patterns behind it and savings pace, counted from recorded days. */
  forecast: Forecast;
  unlocks: { key: string; unlockedAt: string }[];
  achievements: { key: string; earnedAt: string }[];
  welcome: WelcomeData | null;
  /** Push reminders: the server's public key and how many devices have them on. */
  reminders: { publicKey: string; devices: number };
  security: { username: string; pinEnabled: boolean; weakPassword: boolean; twoFactorEnabled: boolean; recoveryCodesLeft: number };
}

export interface PlayerSettings {
  muted: boolean;
  /** Background music loop (also silent while all sound is muted). */
  music: boolean;
  reducedMotion: boolean;
  showSidePanel: boolean;
  textScale: number;
  /** PixelLab sprites (when installed) or the classic look that shows outfits and physique. */
  characterArt: "pixellab" | "classic";
  /** Let the AI companion read the memories the player saved or approved. */
  aiMemory: boolean;
  /** How the player wants the AI coach to act (tone, strictness, focus). Empty means the default coach. */
  aiInstructions: string;
  /** Show the optional "check my location" tools. Coordinates are never stored. */
  locationAwareness: boolean;
  /** How often the game nudges you on devices with reminders on. */
  reminders: ReminderLevel;
}

export const DEFAULT_SETTINGS: PlayerSettings = {
  muted: false,
  music: true,
  reducedMotion: false,
  showSidePanel: true,
  textScale: 1,
  characterArt: "pixellab",
  aiMemory: true,
  aiInstructions: "",
  locationAwareness: false,
  reminders: "standard",
};

export type GameEvent =
  | { type: "xp"; pillar: Pillar; amount: number }
  | { type: "levelup"; pillar: Pillar | "overall"; level: number }
  | { type: "unlock"; key: string }
  | { type: "achievement"; key: string }
  | { type: "pr"; exercise: string; weightKg: number }
  | { type: "cap"; pillar: Pillar }
  | { type: "action"; pillar: Pillar }
  | { type: "decoration"; pillar: Pillar; count: number }
  | { type: "stage"; pillar: Pillar; stage: number; name: string }
  | { type: "fourwins"; day: number; total: number }
  | { type: "evolve"; tier: number; title: string };

export interface MutationResult {
  ok: true;
  state: GameState;
  events: GameEvent[];
}

export interface ApiError {
  ok: false;
  error: string;
  code?: string;
}
