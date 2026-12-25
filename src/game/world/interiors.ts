import type { InteriorScene } from "../bridge";
import type { Activity } from "../objects/Actor";
import type { GameState } from "@/lib/shared/types";
import { ROOM_UPGRADES_BY_ID, upgradeDays } from "@/lib/shared/rooms";
import { UNLOCKS_BY_KEY } from "@/lib/shared/unlocks";
import { ROOM } from "../art/iso";
import type { PanelId } from "../bridge";

/** True once the player's pillar level has reached what unlocks `key`. */
export function has(s: GameState, key: string) {
  const def = UNLOCKS_BY_KEY[key];
  return def ? s.stats.pillars[def.pillar].level >= def.level : false;
}

/** True once a room upgrade's pillar has been won on enough days. */
export function built(s: GameState, upgradeId: string) {
  const u = ROOM_UPGRADES_BY_ID[upgradeId];
  return u ? s.campaign.progress.pillarDays[u.pillar] >= upgradeDays(u) : false;
}

/** Whether a piece of furniture is really there yet (otherwise it is drawn as a ghost). */
export const available = (s: GameState, f: Furniture) => (!f.unlock || has(s, f.unlock)) && (!f.upgrade || built(s, f.upgrade));

/** How close the character gets to a wall, and half its width, in cells. */
export const WALL_MARGIN = 0.45;
export const BODY = 0.3;

/** Whether the character fits at this floor position, with a hair to spare. */
export function roomFree(blocks: { u0: number; v0: number; u1: number; v1: number }[], u: number, v: number) {
  const wall = WALL_MARGIN + 0.01;
  const gap = BODY + 0.02;
  if (u < wall || v < wall || u > ROOM.U - wall || v > ROOM.V - wall) return false;
  return !blocks.some((b) => u > b.u0 - gap && u < b.u1 + gap && v > b.v0 - gap && v < b.v1 + gap);
}

export interface Furniture {
  id: string;
  /** Texture key, or a function of the state and time of day for things that change. */
  tex: string | ((s: GameState, night: boolean) => string);
  /** Floor corner (u, v) in cells; for wall items, where along the wall it starts. */
  u: number;
  v: number;
  /** Footprint in cells. Blocks the player when `solid`. */
  du?: number;
  dv?: number;
  solid?: boolean;
  /** Shown as a faint ghost until this unlock is reached. */
  unlock?: string;
  /** A room upgrade (`ROOM_UPGRADES`): a ghost until its pillar is won on enough days. */
  upgrade?: string;
  flat?: boolean;
  /** Hangs on the right (v = 0) or left (u = 0) back wall, `z` pixels above the floor. */
  wall?: { side: "right" | "left"; z: number };
  /** Drawn behind a player standing on it (the bed). */
  sortBias?: number;
  decor?: boolean;
  label: string;
  activity?: Activity;
  panel?: PanelId;
  /** What it says when looked at; may depend on the state. */
  lines?: string[] | ((s: GameState) => string[]);
  /** Where the player stands to use it. */
  at: { u: number; v: number };
  /** Where the character stands while using it. */
  use?: { u: number; v: number };
}

export interface RoomNpc {
  id: "librarian" | "coach" | "keeper" | "banker";
  name: string;
  u: number;
  v: number;
  activity?: "exercise" | "read" | "meditate";
}

export interface RoomConfig {
  scene: InteriorScene;
  /** Texture key of the room shell. */
  room: string;
  furniture: Furniture[];
  npcs: RoomNpc[];
  spawn: { u: number; v: number };
  /** Where the exit door sits along the right wall, and where to stand to use it. */
  door: { u: number; at: { u: number; v: number } };
  /** Extra blocked floor areas (e.g. behind a counter). */
  blocks?: { u0: number; v0: number; u1: number; v1: number }[];
  lights: { u: number; v: number; z: number; size: number; tex: string }[];
}

const DOOR = { u: 8.7, at: { u: 9.4, v: 0.95 } };
const SPAWN = { u: 8.4, v: 2.5 };

const HOME: Furniture[] = [
  { id: "bed", tex: "iso-bed", u: 0.15, v: 0.3, du: 2, dv: 3.2, solid: true, sortBias: -40, label: "Bed", activity: "sleep", at: { u: 2.7, v: 2.0 }, use: { u: 1.15, v: 1.9 } },
  { id: "wardrobe", tex: "iso-wardrobe", u: 0.05, v: 3.8, du: 1, dv: 1.4, solid: true, label: "Wardrobe", panel: "profile", at: { u: 1.7, v: 4.5 } },
  { id: "bookshelf", tex: "iso-bookshelf", u: 2.5, v: 0.05, du: 1.8, dv: 0.7, solid: true, unlock: "bookshelf", label: "Bookshelf", activity: "read", at: { u: 3.4, v: 1.3 } },
  { id: "window", tex: (_s, night) => (night ? "iso-window-night" : "iso-window-day"), u: 4.7, v: 0, wall: { side: "right", z: 20 }, label: "Window", at: { u: 5.5, v: 1.3 }, lines: (s) => [s.now.hour >= 19 || s.now.hour < 6 ? "Stars over Darwin. A good night to rest and reflect." : "Sunlight over the village. A good day to win."] },
  {
    id: "desk",
    tex: (s) => (has(s, "better_desk") ? "iso-desk-fancy" : has(s, "desk_lamp") ? "iso-desk-lamp" : "iso-desk-basic"),
    u: 6.5,
    v: 0.05,
    du: 2,
    dv: 1.2,
    solid: true,
    label: "Desk",
    panel: "focus",
    activity: "work",
    at: { u: 7.5, v: 2.7 },
    use: { u: 7.55, v: 1.8 },
  },
  { id: "chair", tex: "iso-chair", u: 7.2, v: 1.45, decor: true, label: "Chair", at: { u: 7.55, v: 1.8 } },
  { id: "trophies", tex: (s) => `iso-trophies-${Math.min(10, s.achievements.length)}`, u: 0, v: 5.4, wall: { side: "left", z: 16 }, label: "Trophy Shelf", panel: "achievements", at: { u: 1.4, v: 6.3 } },
  {
    id: "boss-shelf",
    tex: (s) => `iso-boss-shelf-${Math.min(6, s.boss.trophies.length)}`,
    u: 0.5,
    v: 0,
    wall: { side: "right", z: 30 },
    label: "Boss Trophies",
    at: { u: 2.45, v: 2.4 },
    lines: (s) =>
      s.boss.trophies.length
        ? [`${s.boss.trophies.length} weekly boss${s.boss.trophies.length === 1 ? "" : "es"} beaten. Latest: ${s.boss.trophies[0].name}.`, `This week: ${s.boss.name}. ${s.boss.beaten ? "Already beaten!" : `${s.boss.hp} more win${s.boss.hp === 1 ? "" : "s"} to go.`}`]
        : [`An empty plaque, waiting for its first trophy.`, `This week's boss is ${s.boss.name}. Win its pillar on ${s.boss.needed} days this week.`],
  },
  { id: "rug", tex: "iso-rug", u: 3.4, v: 3.0, flat: true, unlock: "cozy_rug", label: "Cozy Rug", at: { u: 4.2, v: 5.9 } },
  { id: "cushion", tex: "iso-cushion", u: 4.55, v: 3.85, unlock: "meditation_cushion", label: "Meditation Cushion", activity: "meditate", at: { u: 5.0, v: 5.2 }, use: { u: 5.0, v: 4.3 } },
  { id: "plant", tex: "iso-plant", u: 0.2, v: 7.1, du: 0.6, dv: 0.6, solid: true, unlock: "house_plant", label: "House Plant", at: { u: 1.3, v: 6.9 } },
  { id: "bonsai", tex: "iso-bonsai", u: 1.0, v: 5.5, du: 0.8, dv: 0.8, solid: true, unlock: "bonsai", label: "Bonsai", at: { u: 2.2, v: 5.8 } },
  { id: "sofa", tex: "iso-sofa", u: 1.8, v: 6.6, du: 3, dv: 1.2, solid: true, unlock: "comfy_sofa", label: "Comfy Sofa", at: { u: 3.3, v: 6.1 } },
  { id: "piggy", tex: "iso-piggy-bank", u: 5.8, v: 7.0, du: 0.7, dv: 0.7, solid: true, unlock: "piggy_bank", label: "Piggy Bank", panel: "financial", at: { u: 6.2, v: 6.4 } },
  { id: "dumbbells", tex: "iso-dumbbells", u: 8.4, v: 3.2, du: 0.9, dv: 0.5, solid: true, unlock: "dumbbells", label: "Dumbbells", panel: "physical", activity: "exercise", at: { u: 8.0, v: 4.0 }, use: { u: 8.9, v: 4.1 } },
  { id: "bench", tex: "iso-weight-bench", u: 7.0, v: 4.8, du: 2, dv: 1, solid: true, unlock: "weight_bench", label: "Weight Bench", panel: "physical", activity: "exercise", at: { u: 7.6, v: 6.2 } },
  { id: "rack", tex: "iso-squat-rack", u: 8.3, v: 6.5, du: 1.4, dv: 1.2, solid: true, unlock: "squat_rack", label: "Squat Rack", panel: "physical", activity: "exercise", at: { u: 7.7, v: 7.1 } },
];

const TEMPLE: Furniture[] = [
  { id: "case1", tex: "iso-bookshelf", u: 0.4, v: 0.05, du: 1.8, dv: 0.7, solid: true, label: "Bookshelf", lines: ["Rows of books on focus, memory and craft. Reading is the Mental pillar's favourite quest."], at: { u: 1.3, v: 1.5 } },
  { id: "case2", tex: "iso-bookshelf", u: 2.4, v: 0.05, du: 1.8, dv: 0.7, solid: true, label: "Bookshelf", lines: ["Notes from earlier scholars. Add your own in the Study panel."], at: { u: 3.3, v: 1.5 } },
  { id: "board", tex: "iso-t-whiteboard", u: 4.7, v: 0, wall: { side: "right", z: 16 }, label: "Learning Board", panel: "mental", at: { u: 5.8, v: 1.4 } },
  { id: "lcase1", tex: "iso-t-bookcase-l", u: 0.05, v: 1.0, du: 0.7, dv: 1.8, solid: true, label: "Bookshelf", lines: ["A whole shelf on how habits are built."], at: { u: 1.6, v: 1.9 } },
  { id: "lcase2", tex: "iso-t-bookcase-l", u: 0.05, v: 3.1, du: 0.7, dv: 1.8, solid: true, label: "Bookshelf", lines: ["Maps, atlases and one very old dictionary."], at: { u: 1.6, v: 4.0 } },
  { id: "picture", tex: "iso-t-painting", u: 0, v: 5.4, wall: { side: "left", z: 24 }, label: "Painting", lines: ["A hillside at dawn. Someone wrote on the frame: \"Begin before you feel ready.\""], at: { u: 1.5, v: 6.0 } },
  { id: "table1", tex: "iso-t-table", u: 3.2, v: 2.2, du: 2.2, dv: 1.2, solid: true, label: "Reading Table", activity: "read", at: { u: 4.3, v: 3.9 }, use: { u: 4.3, v: 3.9 } },
  { id: "table2", tex: "iso-t-table", u: 3.2, v: 5.0, du: 2.2, dv: 1.2, solid: true, label: "Reading Table", activity: "read", at: { u: 4.3, v: 6.7 }, use: { u: 4.3, v: 6.7 } },
  { id: "pc", tex: "iso-desk-fancy", u: 6.6, v: 4.0, du: 2, dv: 1.2, solid: true, label: "Research Desk", panel: "focus", activity: "work", at: { u: 7.5, v: 5.7 }, use: { u: 7.5, v: 5.7 } },
  { id: "globe", tex: "iso-t-globe", u: 8.5, v: 3.3, du: 0.8, dv: 0.8, solid: true, label: "Globe", lines: ["It spins, a little too easily."], at: { u: 7.9, v: 3.9 } },
  { id: "counter", tex: "iso-t-counter", u: 6.4, v: 6.8, du: 2.6, dv: 0.9, solid: true, decor: true, label: "Librarian's Desk", at: { u: 7.5, v: 6.4 } },
  { id: "plant", tex: "iso-plant", u: 0.3, v: 7.0, du: 0.6, dv: 0.6, solid: true, decor: true, label: "Plant", at: { u: 1, v: 7 } },
  { id: "up-lamp", tex: "iso-up-t-lamp", u: 2.4, v: 2.3, du: 0.5, dv: 0.5, solid: true, upgrade: "t-lamp", label: "Reading Lamp", activity: "read", at: { u: 2.6, v: 3.2 } },
  { id: "up-coding", tex: "iso-up-t-coding", u: 5.9, v: 2.0, du: 1.8, dv: 1.0, solid: true, upgrade: "t-coding", label: "Coding Station", panel: "focus", activity: "work", at: { u: 6.8, v: 3.4 }, use: { u: 6.8, v: 3.4 } },
  { id: "up-ailab", tex: "iso-up-t-ailab", u: 0.9, v: 5.3, du: 1.6, dv: 1.4, solid: true, upgrade: "t-ailab", label: "AI Laboratory", panel: "ai", activity: "work", at: { u: 2.9, v: 6.0 }, use: { u: 2.9, v: 6.0 } },
];

const ARENA: Furniture[] = [
  { id: "mirror", tex: "iso-a-mirror", u: 0.6, v: 0, wall: { side: "right", z: 18 }, label: "Mirror", lines: ["A long mirror. Check your form, then get back to work."], at: { u: 2.4, v: 3.2 } },
  { id: "lockers", tex: "iso-a-lockers", u: 5.0, v: 0.05, du: 2.4, dv: 0.7, solid: true, label: "Lockers", lines: ["Every locker is empty but one. Yours is the one with a note: \"Show up.\""], at: { u: 6.2, v: 1.5 } },
  { id: "banner", tex: "iso-a-banner", u: 0, v: 4.6, wall: { side: "left", z: 18 }, label: "Banner", lines: ["The arena's banner: strength is built one rep at a time."], at: { u: 1.4, v: 5.6 } },
  { id: "dbrack", tex: "iso-a-dbrack", u: 0.1, v: 0.6, du: 0.8, dv: 3.0, solid: true, label: "Dumbbell Rack", panel: "physical", activity: "exercise", at: { u: 1.8, v: 2.2 }, use: { u: 1.8, v: 2.2 } },
  { id: "tm1", tex: "iso-a-treadmill", u: 1.4, v: 0.9, du: 2, dv: 1, solid: true, decor: true, label: "Treadmill", at: { u: 2.0, v: 1.6 } },
  { id: "tm2", tex: "iso-a-treadmill", u: 3.5, v: 0.9, du: 2, dv: 1, solid: true, label: "Treadmill", panel: "physical", activity: "exercise", at: { u: 4.0, v: 2.4 }, use: { u: 4.0, v: 2.4 } },
  { id: "squat", tex: "iso-squat-rack", u: 1.2, v: 4.4, du: 1.4, dv: 1.2, solid: true, label: "Squat Rack", panel: "physical", activity: "exercise", at: { u: 3.0, v: 5.1 }, use: { u: 3.0, v: 5.1 } },
  { id: "bench", tex: "iso-weight-bench", u: 3.6, v: 4.8, du: 2, dv: 1, solid: true, label: "Weight Bench", panel: "physical", activity: "exercise", at: { u: 4.6, v: 6.3 }, use: { u: 4.6, v: 6.3 } },
  { id: "bag", tex: "iso-a-bag", u: 6.9, v: 3.2, du: 0.9, dv: 0.9, solid: true, label: "Heavy Bag", panel: "physical", activity: "exercise", at: { u: 6.2, v: 3.7 }, use: { u: 6.2, v: 3.7 } },
  { id: "mat", tex: "iso-a-mat", u: 5.6, v: 5.4, flat: true, label: "Stretch Mat", panel: "physical", activity: "exercise", at: { u: 6.8, v: 6.2 }, use: { u: 6.8, v: 6.2 } },
  { id: "cooler", tex: "iso-a-cooler", u: 7.7, v: 0.2, du: 0.6, dv: 0.6, solid: true, label: "Water Cooler", lines: ["Cold water. Drink some."], at: { u: 7.6, v: 1.5 } },
  { id: "counter", tex: "iso-a-counter", u: 7.2, v: 6.9, du: 2.0, dv: 0.9, solid: true, decor: true, label: "Coach's Desk", at: { u: 8.2, v: 6.5 } },
  { id: "up-kettlebells", tex: "iso-up-a-kettlebells", u: 5.7, v: 2.2, du: 0.8, dv: 0.5, solid: true, upgrade: "a-kettlebells", label: "Kettlebells", panel: "physical", activity: "exercise", at: { u: 6.1, v: 3.0 }, use: { u: 6.1, v: 3.0 } },
  { id: "up-pullup", tex: "iso-up-a-pullup", u: 4.0, v: 6.8, du: 1.8, dv: 0.9, solid: true, upgrade: "a-pullup", label: "Pull-up Rig", panel: "physical", activity: "exercise", at: { u: 4.9, v: 6.5 }, use: { u: 4.9, v: 6.5 } },
  { id: "up-podium", tex: "iso-up-a-podium", u: 0.6, v: 6.4, du: 1.6, dv: 1.2, solid: true, upgrade: "a-podium", label: "Champion's Podium", panel: "achievements", at: { u: 2.6, v: 6.9 } },
];

const SANCTUARY: Furniture[] = [
  { id: "shoji1", tex: "iso-s-shoji", u: 0.6, v: 0, wall: { side: "right", z: 14 }, label: "Paper Screen", lines: ["Soft light through rice paper."], at: { u: 2.0, v: 1.6 } },
  { id: "altar", tex: "iso-s-altar", u: 3.4, v: 0.05, du: 2, dv: 0.8, solid: true, label: "Shrine", panel: "altar", activity: "meditate", use: { u: 4.4, v: 1.6 }, at: { u: 4.4, v: 1.6 } },
  { id: "shoji2", tex: "iso-s-shoji", u: 5.9, v: 0, wall: { side: "right", z: 14 }, label: "Paper Screen", lines: ["The light changes with the hours."], at: { u: 7.0, v: 1.6 } },
  { id: "scroll", tex: "iso-s-scroll", u: 0, v: 3.2, wall: { side: "left", z: 16 }, label: "Scroll", lines: ["A hanging scroll with a single brush stroke. It reads: \"Rest is part of the work.\""], at: { u: 1.4, v: 3.9 } },
  { id: "bonsai1", tex: "iso-bonsai", u: 0.2, v: 0.6, du: 0.8, dv: 0.8, solid: true, label: "Bonsai", lines: ["Trimmed with patience, never in a hurry."], at: { u: 1.5, v: 1.3 } },
  { id: "bonsai2", tex: "iso-bonsai", u: 0.2, v: 6.4, du: 0.8, dv: 0.8, solid: true, label: "Bonsai", lines: ["It has been growing here longer than anyone remembers."], at: { u: 1.5, v: 6.7 } },
  { id: "rug", tex: "iso-s-rug", u: 3.0, v: 2.6, flat: true, label: "Prayer Rug", at: { u: 3.0, v: 6.2 } },
  { id: "cushion1", tex: "iso-cushion", u: 3.8, v: 3.5, label: "Meditation Cushion", activity: "meditate", at: { u: 4.3, v: 4.7 }, use: { u: 4.25, v: 3.95 } },
  { id: "cushion2", tex: "iso-cushion", u: 5.3, v: 3.5, label: "Meditation Cushion", activity: "meditate", at: { u: 5.8, v: 4.7 }, use: { u: 5.75, v: 3.95 } },
  { id: "cushion3", tex: "iso-cushion", u: 4.55, v: 4.6, label: "Meditation Cushion", activity: "meditate", at: { u: 5.0, v: 5.9 }, use: { u: 5.0, v: 5.05 } },
  { id: "basin", tex: "iso-s-basin", u: 1.3, v: 4.4, du: 1.4, dv: 1.4, solid: true, label: "Water Basin", lines: ["Still water. Notice your own reflection and your breath."], at: { u: 2.9, v: 5.1 } },
  { id: "tea", tex: "iso-s-tea", u: 7.3, v: 5.9, du: 1.6, dv: 1.0, solid: true, label: "Tea Table", lines: ["Green tea, still warm. Someone is expecting you."], at: { u: 7.0, v: 5.2 } },
  { id: "lantern", tex: "iso-s-lantern", u: 1.2, v: 2.2, du: 0.7, dv: 0.7, solid: true, decor: true, label: "Stone Lantern", at: { u: 2, v: 2.5 } },
  { id: "up-bell", tex: "iso-up-s-bell", u: 7.1, v: 0.2, du: 0.6, dv: 0.6, solid: true, upgrade: "s-bell", label: "Prayer Bell", panel: "altar", at: { u: 7.4, v: 1.4 } },
  { id: "up-pond", tex: "iso-up-s-pond", u: 1.8, v: 6.4, du: 1.8, dv: 1.2, solid: true, upgrade: "s-pond", label: "Lotus Pond", lines: ["The lotus grows from mud and still opens clean. So can you."], at: { u: 2.7, v: 6.1 } },
  { id: "up-tree", tex: "iso-up-s-tree", u: 5.6, v: 0.1, du: 1.0, dv: 0.9, solid: true, upgrade: "s-tree", label: "Tree of Light", lines: (s) => [`${s.campaign.progress.pillarDays.spiritual} leaves of light: one for every day you showed up for your spirit.`], at: { u: 6.1, v: 1.6 } },
];

const BANK: Furniture[] = [
  { id: "vault", tex: "iso-b-vault", u: 1.6, v: 0, wall: { side: "right", z: 4 }, label: "Vault Door", panel: "financial", lines: ["The vault is where your savings goals live."], at: { u: 3.2, v: 1.8 } },
  { id: "clock", tex: "iso-b-clock", u: 6.0, v: 0, wall: { side: "right", z: 26 }, label: "Clock", lines: ["Time in the market beats timing the market."], at: { u: 6.4, v: 1.7 } },
  { id: "rates", tex: "iso-b-rates", u: 0, v: 2.6, wall: { side: "left", z: 18 }, label: "Notice Board", lines: ["Only balances you record count here."], at: { u: 1.4, v: 3.5 } },
  { id: "safe", tex: "iso-b-safe", u: 0.4, v: 4.6, du: 1, dv: 1, solid: true, label: "Tuition Vault", panel: "financial", at: { u: 1.9, v: 5.1 } },
  { id: "car", tex: "iso-b-car", u: 0.4, v: 6.0, du: 1.4, dv: 1, solid: true, label: "Car Fund", panel: "financial", at: { u: 2.5, v: 6.7 } },
  { id: "counter", tex: "iso-b-counter", u: 3.2, v: 3.6, du: 4, dv: 1, solid: true, label: "Teller Counter", panel: "financial", at: { u: 5.2, v: 5.2 } },
  { id: "bench", tex: "iso-b-bench", u: 3.6, v: 6.9, du: 2.4, dv: 0.8, solid: true, label: "Waiting Bench", lines: ["Everyone waits here eventually. The trick is what you do while you wait."], at: { u: 4.8, v: 6.4 } },
  { id: "plant", tex: "iso-plant", u: 8.4, v: 6.8, du: 0.6, dv: 0.6, solid: true, decor: true, label: "Plant", at: { u: 8.7, v: 6.5 } },
  { id: "desk", tex: "iso-desk-basic", u: 6.6, v: 0.05, du: 2, dv: 1.2, solid: true, label: "Loan Desk", lines: ["No loans here. Just the balances you recorded, kept honestly."], at: { u: 7.5, v: 2.0 } },
  { id: "up-coins", tex: "iso-up-b-coins", u: 1.0, v: 1.4, du: 0.8, dv: 0.6, solid: true, upgrade: "b-coins", label: "Coin Stacks", panel: "financial", at: { u: 1.4, v: 2.3 } },
  { id: "up-ticker", tex: "iso-up-b-ticker", u: 7.6, v: 4.8, du: 1.0, dv: 0.7, solid: true, upgrade: "b-ticker", label: "Market Screen", panel: "financial", at: { u: 7.6, v: 5.8 } },
  { id: "up-gold", tex: "iso-up-b-gold", u: 0.8, v: 2.6, du: 1.4, dv: 1.0, solid: true, upgrade: "b-gold", label: "Gold Reserve", panel: "goals", at: { u: 2.6, v: 3.1 } },
];

export const ROOMS: Record<InteriorScene, RoomConfig> = {
  home: {
    scene: "home",
    room: "iso-room-home",
    furniture: HOME,
    npcs: [],
    spawn: SPAWN,
    door: DOOR,
    lights: [
      { u: 5.5, v: 0, z: 34, size: 80, tex: "glow-cool" },
      { u: 7.5, v: 0.7, z: 26, size: 60, tex: "glow-warm" },
    ],
  },
  temple: {
    scene: "temple",
    room: "iso-room-temple",
    furniture: TEMPLE,
    npcs: [{ id: "librarian", name: "Librarian Iris", u: 7.6, v: 6.0, activity: "read" }],
    spawn: SPAWN,
    door: DOOR,
    lights: [
      { u: 4.3, v: 3.0, z: 24, size: 70, tex: "glow-warm" },
      { u: 4.3, v: 5.8, z: 24, size: 70, tex: "glow-warm" },
    ],
  },
  arena: {
    scene: "arena",
    room: "iso-room-arena",
    furniture: ARENA,
    npcs: [{ id: "coach", name: "Coach Rafa", u: 8.2, v: 5.9, activity: "exercise" }],
    spawn: SPAWN,
    door: DOOR,
    lights: [{ u: 5.0, v: 3.5, z: 40, size: 110, tex: "glow-white" }],
  },
  sanctuary: {
    scene: "sanctuary",
    room: "iso-room-sanctuary",
    furniture: SANCTUARY,
    npcs: [{ id: "keeper", name: "Keeper Hana", u: 7.9, v: 4.2, activity: "meditate" }],
    spawn: SPAWN,
    door: DOOR,
    lights: [
      { u: 4.4, v: 0.5, z: 26, size: 70, tex: "glow-warm" },
      { u: 1.5, v: 2.5, z: 24, size: 60, tex: "glow-warm" },
    ],
  },
  bank: {
    scene: "bank",
    room: "iso-room-bank",
    furniture: BANK,
    npcs: [{ id: "banker", name: "Banker Otto", u: 5.2, v: 2.8 }],
    spawn: SPAWN,
    door: DOOR,
    lights: [{ u: 5.2, v: 4.0, z: 30, size: 100, tex: "glow-gold" }],
  },
};
