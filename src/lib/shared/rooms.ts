import { STAGE_THRESHOLDS } from "./campaign";
import type { Pillar } from "./pillars";

/**
 * Room upgrades: each pillar room gains furniture as its building reaches new
 * stages, i.e. as the player wins that pillar on more days. Like everything
 * else in the world, they are derived from the record and never taken away.
 */
export interface RoomUpgrade {
  id: string;
  pillar: Pillar;
  /** Building stage (index into STAGE_THRESHOLDS) that unlocks it. */
  stage: number;
  name: string;
  description: string;
}

export const ROOM_UPGRADES: RoomUpgrade[] = [
  { id: "t-lamp", pillar: "mental", stage: 1, name: "Reading Lamp", description: "Light for long study sessions." },
  { id: "t-coding", pillar: "mental", stage: 3, name: "Coding Station", description: "Three screens for deep work and real projects." },
  { id: "t-ailab", pillar: "mental", stage: 4, name: "AI Laboratory", description: "Humming servers. You build your own agents here." },
  { id: "a-kettlebells", pillar: "physical", stage: 1, name: "Kettlebells", description: "Swing, press, carry." },
  { id: "a-pullup", pillar: "physical", stage: 3, name: "Pull-up Rig", description: "Bars and rings for bodyweight strength." },
  { id: "a-podium", pillar: "physical", stage: 4, name: "Champion's Podium", description: "Thirty days of training, made visible." },
  { id: "s-bell", pillar: "spiritual", stage: 1, name: "Prayer Bell", description: "Ring it to begin your quiet time." },
  { id: "s-pond", pillar: "spiritual", stage: 3, name: "Lotus Pond", description: "Still water, open lotus flowers." },
  { id: "s-tree", pillar: "spiritual", stage: 4, name: "Tree of Light", description: "Every leaf is a day you showed up for your spirit." },
  { id: "b-coins", pillar: "financial", stage: 1, name: "Coin Stacks", description: "Small savings, stacked up." },
  { id: "b-ticker", pillar: "financial", stage: 3, name: "Market Screen", description: "Your money, watched calmly." },
  { id: "b-gold", pillar: "financial", stage: 4, name: "Gold Reserve", description: "The reward of steady habits." },
];

export const ROOM_UPGRADES_BY_ID: Record<string, RoomUpgrade> = Object.fromEntries(ROOM_UPGRADES.map((u) => [u.id, u]));

/** Days won in the pillar needed for an upgrade. */
export const upgradeDays = (u: RoomUpgrade) => STAGE_THRESHOLDS[u.stage];

/** The next upgrade still to come for a pillar's room, with how many more days it needs. */
export function nextRoomUpgrade(pillar: Pillar, winDays: number): { upgrade: RoomUpgrade; daysLeft: number } | null {
  const next = ROOM_UPGRADES.find((u) => u.pillar === pillar && winDays < upgradeDays(u));
  return next ? { upgrade: next, daysLeft: upgradeDays(next) - winDays } : null;
}

export const roomUpgradesBuilt = (pillar: Pillar, winDays: number) => ROOM_UPGRADES.filter((u) => u.pillar === pillar && winDays >= upgradeDays(u));
