/**
 * Follow-through: one income action a day, the promise you made, and a smaller step when you are stuck.
 * Pure rules, no AI: the same records always give the same answer, and none of this costs an API call.
 * The app never contacts anyone and never counts money for you: both are yours to do.
 */

export const STAGES = ["identified", "contacted", "interested", "demo", "proposal", "accepted", "paid", "closed"] as const;
export type Stage = (typeof STAGES)[number];

/** The words on the website, in pipeline order. */
export const STAGE_LABELS: Record<Stage, string> = {
  identified: "Identified",
  contacted: "Contacted",
  interested: "Interested",
  demo: "Demo prepared",
  proposal: "Proposal sent",
  accepted: "Accepted",
  paid: "Paid",
  closed: "Closed",
};

/** What moves an opportunity on: the action, how long it usually takes, and its small steps in order (each at most 28 characters). */
export interface Play {
  action: string;
  minutes: number;
  steps: readonly string[];
}

const PLAYS: Record<Exclude<Stage, "paid" | "closed">, Play> = {
  identified: { action: "Write to them", minutes: 30, steps: ["Name their problem", "Write two sentences to them", "Send it yourself"] },
  contacted: { action: "Follow up kindly", minutes: 15, steps: ["Check for a reply", "Write one short follow-up"] },
  interested: { action: "Build client demo", minutes: 120, steps: ["Build one working feature", "Make it work end to end", "Record a 2-minute demo"] },
  demo: { action: "Write the proposal", minutes: 60, steps: ["Write the opening paragraph", "Write the scope and price", "Send it yourself"] },
  proposal: { action: "Follow up on the proposal", minutes: 15, steps: ["Write one short follow-up"] },
  accepted: { action: "Deliver the first part", minutes: 120, steps: ["Build one working feature", "Show it and ask for feedback"] },
};

/** With nobody on the list yet, or everyone paid or closed. */
export const FIND_CLIENT: Play = { action: "Find one business to help", minutes: 45, steps: ["Identify one business", "Name their problem", "Add them on the Earn card"] };

export interface OpportunityLite {
  id: string;
  stage: Stage;
  /** ISO time. */
  updatedAt: string;
}

export interface EarnAction {
  /** The opportunity it moves on, or null (then: find one). Never its name: names stay on the website. */
  opportunityId: string | null;
  stage: Stage | null;
  action: string;
  minutes: number;
  steps: readonly string[];
}

/**
 * Today's one income action. It works on the opportunity closest to being paid (then the one you touched last).
 * A proposal is not money: nothing here counts as income until you record a payment yourself.
 */
export function earnAction(opps: readonly OpportunityLite[]): EarnAction {
  const open = opps.filter((o) => o.stage !== "paid" && o.stage !== "closed");
  const o = [...open].sort((a, b) => STAGES.indexOf(b.stage) - STAGES.indexOf(a.stage) || b.updatedAt.localeCompare(a.updatedAt))[0];
  const play = o ? PLAYS[o.stage as keyof typeof PLAYS] : FIND_CLIENT;
  return { opportunityId: o?.id ?? null, stage: o?.stage ?? null, action: play.action, minutes: play.minutes, steps: play.steps };
}

/** "Build an AI application" becomes "Build one working function": a smaller version of any task, from its words. */
const RESCUE: readonly (readonly [RegExp, string])[] = [
  [/\b(build|make|create|finish|develop)\b.*\b(app|application|tool|demo|demonstration|site|website|feature|bot|agent|prototype|project)s?\b/i, "Build one working function"],
  [/\b(find|get|look for|search for)\b.*\b(clients?|customers?|business(es)?|jobs?)\b/i, "Identify one business"],
  [/\b(proposal|cover letter|essay|report|article|blog)\b/i, "Write the opening paragraph"],
  [/\b(study|learn|course|lecture|revise|revision|homework|assignment|exercises?)\b/i, "Do one practice problem"],
  // "Run the tests" is not a workout: only a run you go on.
  [/\b(gym|workout|training|weights|jog|swim)\b|\bgo (for a )?run\b|\b(morning|evening) run\b/i, "Get dressed and pack your bag"],
  [/\b(email|message|reply|call|write to)\b/i, "Write the first sentence"],
  [/\b(code|coding|program|programming)\b/i, "Write one small function"],
  [/\b(clean|tidy)\b/i, "Clear one surface"],
  [/\b(read|reading)\b/i, "Read one page"],
];

/** "Code for 60 minutes (if you can)" is "Code": the name without its minutes or a note in brackets. */
function bare(title: string): string {
  return title.replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+for\s+\d{1,3}\s*-?\s*min(ute)?s?\b.*$/i, "").replace(/\s+/g, " ").trim();
}

export function smallerStep(title: string): string {
  for (const [re, step] of RESCUE) if (re.test(title)) return step;
  return `First 5 min: ${bare(title)}`.slice(0, 80);
}

/** A promise's small steps: the play's own when you promised a play's action, otherwise one smaller version of it. */
export function stepsFor(title: string): readonly string[] {
  const t = bare(title).toLowerCase();
  const play = [...Object.values(PLAYS), FIND_CLIENT].find((p) => p.action.toLowerCase() === t);
  return play ? play.steps : [smallerStep(title)];
}

/** The first step not finished yet (compared by its words), or null when every step is done. */
export function nextUnfinished(steps: readonly string[], done: readonly string[]): string | null {
  const finished = new Set(done.map((s) => s.trim().toLowerCase()));
  return steps.find((s) => !finished.has(s.toLowerCase())) ?? null;
}

export const REASONS = ["too_hard", "too_big", "no_time", "low_energy", "fear", "unclear", "not_important"] as const;
export type Reason = (typeof REASONS)[number];

export const REASON_LABELS: Record<Reason, string> = {
  too_hard: "Too difficult",
  too_big: "Too large",
  no_time: "Not enough time",
  low_energy: "Low energy",
  fear: "Worried it won't go well",
  unclear: "Next step unclear",
  not_important: "No longer important",
};

/** It is asked once a promise has moved this many days. */
export const ASK_AFTER_DAYS = 2;

/**
 * What changes after you say what is in the way. Never a penalty: smaller, shorter, or let it go.
 * `minutes` is the promise's new length; `drop` ends it; `say` is the one line shown on the website.
 */
export function adapt(reason: Reason, minutes: number): { minutes: number; drop: boolean; say: string } {
  switch (reason) {
    case "no_time":
      return { minutes: Math.min(minutes, 30), drop: false, say: "Shorter: 30 minutes counts." };
    case "low_energy":
      return { minutes: Math.min(minutes, 15), drop: false, say: "Just 15 minutes, at your own pace." };
    case "too_hard":
    case "too_big":
    case "unclear":
    case "fear":
      return { minutes: Math.min(minutes, 25), drop: false, say: "Start with the smaller step: press I'm stuck." };
    case "not_important":
      return { minutes, drop: true, say: "Let go. Choose what matters now." };
  }
}

/**
 * The board's morning lines about a promise made on an earlier day: what you promised, the last step you finished,
 * and the next one. Facts from your records only (the device keeps them to 34 characters and drops any amount).
 */
export function promiseMorning(p: { title: string; madeBefore: boolean } | null, done: readonly string[], next: string | null): string[] {
  if (!p?.madeBefore) return [];
  return [`You promised: ${bare(p.title)}`, ...(done.length ? [`Done: ${done[done.length - 1]}`] : []), ...(next ? [`Next: ${next}`] : [])];
}
