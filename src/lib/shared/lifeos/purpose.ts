/**
 * Remember Your Why: the pure rules behind the Purpose and Discipline Companion.
 *
 * Given the goals and context you have CONFIRMED, it works out which purpose a moment of drifting should be
 * tied to, and writes a short reminder: why it matters, and ONE realistic next step.
 *
 * Rules this file keeps (tests check each one):
 * - Only what you confirmed is used. No goal or context text, no purposes: the reminder stays generic.
 * - Never a money amount, anywhere. Progress is a percentage and time left is days, both taken from your records.
 * - Free text (goal titles, context, window labels) is data. It is matched against fixed patterns and never
 *   echoed, except the title of YOUR OWN task, shortened, and not at all when it looks like it holds money.
 * - Supportive, never punishing: no blame wording, nothing about sleep, meals, exercise or rest being a failure.
 * - Near bedtime the next step is to rest, not to work more.
 * - Same input, same output (no randomness), so tests and evaluations can pin it.
 */

export const FACTOR_IDS = ["education", "macbook", "freedom", "career", "health", "faith"] as const;
export type FactorId = (typeof FACTOR_IDS)[number];

/** The device shows two short lines on a 135 px wide screen. */
export const SAY_MAX = 34;

interface FactorDef {
  id: FactorId;
  label: string;
  /** What in your confirmed goals or context ties to this purpose. Tested against fixed patterns only. */
  pattern: RegExp;
  /** A noun phrase that follows "remember ...". It never holds an amount. */
  np: string;
  /** The device line (at most SAY_MAX characters). */
  say: string;
  /** The next step when there is no task of yours to return to. */
  action: { text: string; minutes: number };
  /** The sentence the Purpose page offers to save for you. Contains no amounts. */
  suggested: { kind: "long_term_goal" | "value"; body: string };
}

export const FACTORS: readonly FactorDef[] = [
  {
    id: "macbook",
    label: "MacBook",
    pattern: /\b(macbook|laptop)\b/i,
    np: "your MacBook upgrade",
    say: "Remember: your MacBook",
    action: { text: "your next paid or portfolio task", minutes: 25 },
    suggested: { kind: "long_term_goal", body: "Save towards a MacBook upgrade." },
  },
  {
    id: "education",
    label: "Education",
    pattern: /\b(uni|university|tuition|fees?|degree|enrol(?:l?ment)?|semester|college)\b/i,
    np: "your university fees",
    say: "Remember: your uni fees",
    action: { text: "your next study task", minutes: 25 },
    suggested: { kind: "long_term_goal", body: "Secure my university fees." },
  },
  {
    id: "freedom",
    label: "Freedom",
    pattern: /\b(evening (job|work|shift)|restaurant|quit (my )?job|replace .{0,30}\bjob|freelanc\w*|paying clients?|take-?home|side income|income from tech\w*)/i,
    np: "your goal of replacing your evening job",
    say: "Remember: your freedom",
    action: { text: "finding a paying client", minutes: 25 },
    suggested: { kind: "long_term_goal", body: "Replace evening restaurant work with weekly take-home income from technology work." },
  },
  {
    id: "career",
    label: "Career",
    pattern: /\b(ai engineer\w*|ml engineer|software engineer|engineer(ing)?|career|portfolio|machine learning|coding|programming)\b/i,
    np: "your goal of becoming an exceptional AI engineer",
    say: "Remember: you're an AI engineer",
    action: { text: "learning or building something in AI", minutes: 25 },
    suggested: { kind: "long_term_goal", body: "Become an exceptional AI engineer." },
  },
  {
    id: "health",
    label: "Health",
    pattern: /\b(health\w*|strength|fitness|gym|workout|exercise|energy|weight)\b/i,
    np: "your strength and energy",
    say: "Remember: strength and energy",
    action: { text: "a short walk or some stretching", minutes: 10 },
    suggested: { kind: "long_term_goal", body: "Build strength and keep my energy up." },
  },
  {
    id: "faith",
    label: "Faith",
    pattern: /\b(god|faith|pray(er|ing)?|scripture|bible|worship|spiritual\w*|my values)\b/i,
    np: "God, your values and your purpose",
    say: "Remember God. Remember why.",
    action: { text: "a quiet minute to pray or reflect", minutes: 5 },
    suggested: { kind: "value", body: "Remember God, my values and my purpose." },
  },
];

const DEF = new Map(FACTORS.map((f) => [f.id, f]));
export const factorDef = (id: FactorId) => DEF.get(id)!;

// ── Retrieve purpose ────────────────────────────────────────────────────────

export interface PurposeContext {
  id: string;
  kind: string;
  body: string;
}
export interface PurposeGoal {
  id: string;
  title: string;
  pillar: string;
  targetDate: string | null;
  progressPct: number | null;
}
export interface PurposeIn {
  /** Only context you have confirmed. */
  contexts: PurposeContext[];
  /** Active goals. Progress comes from real records, or is null. */
  goals: PurposeGoal[];
  /** Local date, YYYY-MM-DD. */
  today: string;
}
export interface Factor {
  id: FactorId;
  label: string;
  /** Evidence ids ("context:…", "goal:…") the factor stands on. */
  sources: string[];
  targetDate: string | null;
  daysLeft: number | null;
  progressPct: number | null;
}
export interface PurposeOut {
  factors: Factor[];
  configured: boolean;
}

/** Kinds that can state a purpose. Preferences, routines and constraints cannot. */
const PURPOSE_KINDS = new Set(["long_term_goal", "value", "commitment", "situation", "identity"]);
const PILLAR_FALLBACK: Record<string, FactorId> = { spiritual: "faith", physical: "health" };

/** The first purpose whose pattern the text matches (the list order is the priority). */
export function factorOfText(text: string): FactorId | null {
  for (const f of FACTORS) if (f.pattern.test(text)) return f.id;
  return null;
}

const DAY = 86_400_000;
const dayNumber = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY : null;
};

export function retrievePurpose(i: PurposeIn): PurposeOut {
  const by = new Map<FactorId, Factor>();
  const get = (id: FactorId) => {
    let f = by.get(id);
    if (!f) by.set(id, (f = { id, label: factorDef(id).label, sources: [], targetDate: null, daysLeft: null, progressPct: null }));
    return f;
  };
  const today = dayNumber(i.today);
  for (const c of i.contexts) {
    if (!PURPOSE_KINDS.has(c.kind)) continue;
    const id = factorOfText(c.body);
    if (id) get(id).sources.push(`context:${c.id}`);
  }
  for (const g of i.goals) {
    const id = factorOfText(g.title) ?? PILLAR_FALLBACK[g.pillar] ?? null;
    if (!id) continue;
    const f = get(id);
    f.sources.push(`goal:${g.id}`);
    // The nearest date that has not passed wins; an overdue date is kept only if nothing else is dated.
    const d = g.targetDate ? dayNumber(g.targetDate) : null;
    if (d !== null && today !== null) {
      const left = d - today;
      const cur = f.daysLeft;
      if (cur === null || (left >= 0 && (cur < 0 || left < cur))) {
        f.daysLeft = left;
        f.targetDate = g.targetDate;
        f.progressPct = g.progressPct;
      }
    } else if (f.targetDate === null && g.progressPct !== null) {
      f.progressPct = g.progressPct;
    }
  }
  const factors = FACTOR_IDS.flatMap((id) => (by.has(id) ? [by.get(id)!] : []));
  return { factors, configured: factors.length > 0 };
}

// ── Evaluate goal alignment ─────────────────────────────────────────────────

export interface AlignIn {
  factors: Factor[];
  /** The task you are meant to be doing, or null. */
  task: { title: string; pillar: string } | null;
  /** How many reminders there have been today, so the wording and the purpose rotate. */
  ordinal: number;
  localMinute: number;
}
export interface Alignment {
  alignment: "aligned" | "not_linked" | "no_purpose";
  /** The purpose your task serves, if any. */
  taskFactor: FactorId | null;
  /** The purpose that needs attention now. */
  focus: FactorId | null;
  /** Why it was chosen: facts only. */
  reason: string;
}

export function evaluateGoalAlignment(i: AlignIn): Alignment {
  if (!i.factors.length) return { alignment: "no_purpose", taskFactor: null, focus: null, reason: "No confirmed goals or context to tie this to yet." };
  const fromTitle = i.task ? factorOfText(i.task.title) : null;
  const fromPillar = i.task ? PILLAR_FALLBACK[i.task.pillar] ?? null : null;
  const present = (id: FactorId | null) => (id && i.factors.some((f) => f.id === id) ? id : null);
  const taskFactor = present(fromTitle) ?? present(fromPillar);

  const scored = i.factors.map((f) => {
    let s = 5;
    const why: string[] = [];
    if (f.daysLeft !== null) {
      s += f.daysLeft <= 30 ? 40 : f.daysLeft <= 90 ? 30 : f.daysLeft <= 180 ? 20 : 10;
      why.push(f.daysLeft >= 0 ? `${f.daysLeft} days to the target date` : "target date passed");
    }
    if (f.progressPct !== null) {
      s += Math.round((100 - Math.min(100, Math.max(0, f.progressPct))) / 5);
      why.push(`${f.progressPct}% done`);
    }
    if (f.id === taskFactor) {
      s += 30;
      why.push("your task serves it");
    }
    if (f.id === "freedom" && i.localMinute >= 15 * 60) s += 10; // the evening shift is getting close
    return { f, s, why };
  });
  scored.sort((a, b) => b.s - a.s || FACTOR_IDS.indexOf(a.f.id) - FACTOR_IDS.indexOf(b.f.id));
  const pool = Math.min(3, scored.length);
  const pick = scored[((i.ordinal % pool) + pool) % pool];
  return {
    alignment: taskFactor ? "aligned" : "not_linked",
    taskFactor,
    focus: pick.f.id,
    reason: `${pick.f.label}: ${pick.why.length ? pick.why.join(", ") : "chosen to rotate between your purposes"}.`,
  };
}

// ── Recover focus: why it matters, and one next step ────────────────────────

export interface ReminderIn {
  /** First name, for the web message only. Never on the device. */
  name: string | null;
  focus: Factor | null;
  task: { title: string; minutes: number | null } | null;
  /** Minutes already lost to the distraction. */
  minutes: number;
  ordinal: number;
  /** Minutes until the planned bedtime (can be negative). */
  minutesToBed: number;
  focusRemainingMinutes: number | null;
}
export interface Reminder {
  factor: FactorId | null;
  /** One sentence: why it matters. */
  why: string;
  action: { title: string; minutes: number };
  /** The whole reminder, for the web. */
  message: string;
  /** Device lines, each at most SAY_MAX characters. */
  sayWhy: string;
  sayAction: string;
}

const MONEY = /[$£€]|\b(aud|usd)\b|\d\s?(k|K)\b|\bdollars?\b/i;
export const hasMoney = (s: string) => MONEY.test(s);

const AMOUNT = /(?:\b(?:A|AU|US|NZ)|\b(?:aud|usd)\s?)?[$£€]\s?\d(?:[\d,.]*\d)?(?:\s?k\b)?|\b\d(?:[\d,.]*\d)?(?:\s?k)?\s?(?:aud|usd|dollars?)\b|\b(?:aud|usd)\s?\d(?:[\d,.]*\d)?(?:k\b)?/gi;
/** The same words with every amount covered: "Save ••• for a car". For screens other people may see. */
export const hideAmounts = (s: string) => s.replace(AMOUNT, "•••");

/** One line, no control characters, at most `max`, cut at a word. */
export function fitSay(text: string, max = SAY_MAX): string {
  const t = text.replace(/[\u0000-\u001f"]+/g, " ").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 2);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.:;-]+$/, "")}..`;
}

const OPENERS = [(np: string) => `remember ${np}`, (np: string) => `keep ${np} in sight`, (np: string) => `this is for ${np}`];

export function recoverFocus(i: ReminderIn): Reminder {
  const def = i.focus ? factorDef(i.focus.id) : null;
  // The name is used only when there is a purpose to state: "Sabin, remember ...".
  const first = def && i.name ? `${i.name.trim().split(/\s+/)[0].slice(0, 20)}, ` : "";
  const cap = (s: string) => (first ? s : s.charAt(0).toUpperCase() + s.slice(1));
  const why = def ? `${cap(OPENERS[((i.ordinal % 3) + 3) % 3](def.np))}` : "";
  const left = i.focus?.daysLeft ?? null;
  const days = left !== null && left >= 0 && left <= 365 ? ` (${left} day${left === 1 ? "" : "s"} to go)` : "";

  // Near bedtime the kind step is rest. Meaningful progress, not excessive work.
  if (i.minutesToBed < 35) {
    const action = { title: "Wind down and rest", minutes: 0 };
    const message = `${first}${why ? `${why}${days}. ` : ""}It's nearly bedtime. Rest well and pick it up tomorrow.`;
    return { factor: i.focus?.id ?? null, why: why || "Rest is part of the plan.", action, message, sayWhy: fitSay(def?.say ?? "Rest is part of the plan."), sayAction: "Rest well. Pick it up tomorrow." };
  }

  const cap25 = Math.min(25, i.focusRemainingMinutes ?? 25, i.task?.minutes ?? 25, Math.max(5, i.minutesToBed - 30));
  const minutes = Math.max(5, cap25);
  const taskTitle = i.task && !hasMoney(i.task.title) ? i.task.title.replace(/[\u0000-\u001f"]+/g, " ").trim().slice(0, 40) : null;
  const action = taskTitle
    ? { title: taskTitle, minutes }
    : i.task || !def
      ? { title: "your task", minutes }
      : { title: def.action.text, minutes: Math.min(def.action.minutes, minutes) };
  const target = taskTitle ? `"${taskTitle}"` : action.title;
  const step = `Spend the next ${action.minutes} minutes on ${target}.`;
  const body = def ? `${why}${days}. ${step}` : `You planned to work on ${target}. ${step}`;
  return {
    factor: i.focus?.id ?? null,
    why: why || "You set an intention for this session.",
    action,
    message: `${first}${body}`,
    sayWhy: fitSay(def?.say ?? "Back to your session"),
    sayAction: fitSay(`Next: ${action.minutes} min, ${taskTitle ?? def?.action.text ?? "your task"}`),
  };
}

// ── Celebrate progress ──────────────────────────────────────────────────────

export type CelebrationKind = "on_track" | "returned" | "mission_complete";
export interface CelebrateIn {
  kind: CelebrationKind;
  name: string | null;
  ordinal: number;
  /** The purpose of the task you returned to, if known. */
  factor: FactorId | null;
}
export interface CelebrateOut {
  kind: CelebrationKind;
  message: string;
  say: string;
  pet: "focused" | "happy" | "celebrating";
}

const ON_TRACK: [string, string][] = [
  ["Keep going! You're building your future.", "Keep going. Building it."],
  ["Steady work. Every action matters.", "Steady. Every action counts."],
  ["You're in the zone. Keep it up.", "In the zone. Keep going."],
];
const RETURNED: [string, string][] = [
  ["Welcome back. That is how a future gets built.", "Welcome back. Nice return."],
  ["You came back. That is the skill.", "You came back. That's the skill."],
  ["Back on it. Well done.", "Back on it. Well done."],
];

export function celebrateProgress(i: CelebrateIn): CelebrateOut {
  const n = ((i.ordinal % 3) + 3) % 3;
  const name = i.name ? `${i.name.trim().split(/\s+/)[0].slice(0, 20)}. ` : "";
  if (i.kind === "mission_complete") {
    return { kind: i.kind, message: `${name}You did it! Be grateful. Rest well.`, say: "You did it! Be grateful. Rest.", pet: "celebrating" };
  }
  if (i.kind === "returned") {
    const [message, say] = RETURNED[n];
    const step = i.factor ? ` A step towards ${factorDef(i.factor).np}.` : "";
    return { kind: i.kind, message: `${message}${step}`, say, pet: "happy" };
  }
  const [message, say] = ON_TRACK[n];
  return { kind: i.kind, message, say, pet: "focused" };
}

/** How long the poodle stays grumpy after a reminder before it turns encouraging, and how long it stays happy after you return. */
export const GRUMPY_SECONDS = 90;
export const HAPPY_SECONDS = 180;
