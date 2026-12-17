/**
 * World generation for Endless Journey: PURE functions of (seed, position). Nothing is stored; the
 * landscape for any distance is computed when it is on screen. Integer maths for every decision
 * (what exists, where, how big), so the board (src/journey/world_gen.h) builds the identical world.
 */
import { floorDiv, floorMod, hash32 } from "./rng";

export type Rgb = [number, number, number];
export const mix = (a: Rgb, b: Rgb, f: number): Rgb => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];

export const GROUND = 150; // y of the horizon
export const CAMP_PERIOD = 1100; // a camp (home, mini-you) every this many pixels of travel
export const CAMP_STOP = 4; // the camera rests this far left of the camp's origin
export const ZONE_LEN = 1300; // how long one environment lasts
export const ZONE_BLEND = 150; // and how wide the blend between two environments is

export type Biome = "esplanade" | "mindil" | "waterfront" | "botanic";
/** Darwin, NT: the Esplanade, Mindil Beach, the Waterfront and the George Brown Botanic Gardens. */
export const BIOMES: Biome[] = ["esplanade", "mindil", "waterfront", "botanic"];
export const BIOME_NAME: Record<Biome, string> = { esplanade: "Esplanade", mindil: "Mindil Beach", waterfront: "Waterfront", botanic: "Botanic Gardens" };

/** Darwin has two seasons, not four: the Wet (November to April) and the Dry (May to October). */
export type Season = "wet" | "dry";
export const seasonOfMonth = (month: number): Season => (month >= 11 || month <= 4 ? "wet" : "dry");

export interface Palette {
  grassTop: Rgb;
  grass: Rgb;
  hill: Rgb;
  far: Rgb; // the far layer: tree line, sea, harbour or canopy
  leafA: Rgb;
  leafB: Rgb;
  trunk: Rgb;
  water: Rgb;
}
/** Wet-season colours (lush and green). The dry season is made from these by seasonPal(). */
export const PALETTE: Record<Biome, Palette> = {
  esplanade: { grassTop: [96, 184, 84], grass: [78, 160, 70], hill: [64, 140, 84], far: [52, 118, 86], leafA: [44, 150, 76], leafB: [70, 176, 90], trunk: [150, 120, 86], water: [64, 164, 200] },
  mindil: { grassTop: [240, 226, 184], grass: [226, 204, 152], hill: [120, 168, 112], far: [58, 150, 196], leafA: [60, 160, 84], leafB: [88, 182, 96], trunk: [160, 128, 92], water: [58, 150, 196] },
  waterfront: { grassTop: [190, 176, 152], grass: [168, 154, 132], hill: [92, 160, 110], far: [92, 138, 186], leafA: [52, 150, 84], leafB: [80, 174, 96], trunk: [140, 112, 84], water: [70, 150, 196] },
  botanic: { grassTop: [70, 170, 76], grass: [52, 146, 62], hill: [40, 120, 70], far: [34, 98, 66], leafA: [32, 130, 64], leafB: [50, 160, 76], trunk: [120, 90, 60], water: [56, 130, 150] },
};

/** The Dry season: grass turns golden, leaves a little dusty. Sea and sky stay as they are. */
export function seasonPal(p: Palette, season: Season): Palette {
  if (season === "wet") return p;
  return {
    ...p,
    grassTop: mix(p.grassTop, [205, 184, 88], 0.38),
    grass: mix(p.grass, [184, 160, 74], 0.38),
    hill: mix(p.hill, [170, 160, 88], 0.3),
    leafA: mix(p.leafA, [112, 140, 60], 0.18),
    leafB: mix(p.leafB, [140, 160, 72], 0.18),
  };
}

/**
 * The four places come in rounds: every round visits all four once, in a seeded random order, and a
 * round never starts with the place the last round ended on. (Same for the same seed, on the board too.)
 */
function roundOrder(seed: number, round: number): number[] {
  const p = [0, 1, 2, 3];
  for (let i = 3; i >= 1; i--) {
    const j = hash32(seed, 60, round * 4 + i) % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}
export function biomeOfZone(seed: number, zone: number): Biome {
  const round = floorDiv(zone, 4);
  const p = roundOrder(seed, round);
  if (p[0] === roundOrder(seed, round - 1)[3]) [p[0], p[1]] = [p[1], p[0]];
  return BIOMES[p[floorMod(zone, 4)]];
}

/** Which two environments are mixed at a world position (b only near a border), and how much of b (0..0.5). */
export function zoneBlend(seed: number, xw: number, force?: Biome): { a: Biome; b: Biome; f: number } {
  if (force) return { a: force, b: force, f: 0 };
  const zone = floorDiv(xw, ZONE_LEN);
  const into = xw - zone * ZONE_LEN;
  const a = biomeOfZone(seed, zone);
  const half = ZONE_BLEND / 2;
  if (into < half) return { a, b: biomeOfZone(seed, zone - 1), f: 0.5 - into / ZONE_BLEND };
  if (into > ZONE_LEN - half) return { a, b: biomeOfZone(seed, zone + 1), f: 0.5 - (ZONE_LEN - into) / ZONE_BLEND };
  return { a, b: a, f: 0 };
}
/** The palette at a world position, blended smoothly across the border between two places. */
export function paletteAt(seed: number, xw: number, season: Season, force?: Biome): Palette {
  const { a, b, f } = zoneBlend(seed, xw, force);
  const here = PALETTE[a];
  if (f <= 0) return seasonPal(here, season);
  const other = PALETTE[b];
  const m = (k: keyof Palette) => mix(here[k], other[k], f);
  return seasonPal({ grassTop: m("grassTop"), grass: m("grass"), hill: m("hill"), far: m("far"), leafA: m("leafA"), leafB: m("leafB"), trunk: m("trunk"), water: m("water") }, season);
}
export function biomeAt(seed: number, xw: number, force?: Biome): Biome {
  return force ?? biomeOfZone(seed, floorDiv(xw, ZONE_LEN));
}

/** Smooth value noise in 0..255, integers only. */
export function noise1(seed: number, layer: number, x: number, cell: number): number {
  const c = floorDiv(x, cell);
  const f = x - c * cell;
  const h0 = hash32(seed, layer, c) & 255;
  const h1 = hash32(seed, layer, c + 1) & 255;
  const t = Math.trunc((f * 256) / cell);
  const s = Math.trunc((t * t * (768 - 2 * t)) / 65536); // smoothstep, 0..256
  return h0 + Math.trunc(((h1 - h0) * s) / 256);
}

/** y of the top of the far layer at parallax x `xp` for one environment (smaller = taller). */
export function farTopOf(seed: number, xp: number, b: Biome): number {
  if (b === "esplanade") return GROUND - 20 - Math.trunc((noise1(seed, 1, xp, 48) * 14) / 256); // a low tree line
  if (b === "mindil") return GROUND - 16; // the sea: a flat horizon
  if (b === "waterfront") return GROUND - 10; // the harbour (the skyline stands on it)
  return GROUND - 26 - Math.trunc((noise1(seed, 1, xp, 40) * 30) / 256); // botanic: a tall canopy
}
/** y of the nearer low layer (dunes, shrubs, lawns). */
export function hillTopOf(seed: number, xp: number, b: Biome): number {
  if (b === "esplanade") return GROUND - 8 - Math.trunc((noise1(seed, 2, xp, 36) * 14) / 256);
  if (b === "botanic") return GROUND - 10 - Math.trunc((noise1(seed, 2, xp, 36) * 22) / 256);
  return GROUND + 4 - Math.trunc((noise1(seed, 2, xp, 36) * 5) / 256); // by the sea: almost flat
}
function blended(seed: number, xp: number, xw: number, force: Biome | undefined, fn: (seed: number, xp: number, b: Biome) => number): number {
  const { a, b, f } = zoneBlend(seed, xw, force);
  const ta = fn(seed, xp, a);
  if (f <= 0) return ta;
  return Math.trunc(ta + (fn(seed, xp, b) - ta) * f);
}
/** The far layer at screen column with parallax x `xp`, standing over ground x `xw`; the shape eases across borders. */
export const farTop = (seed: number, xp: number, xw: number, force?: Biome) => blended(seed, xp, xw, force, farTopOf);
export const hillTop = (seed: number, xp: number, xw: number, force?: Biome) => blended(seed, xp, xw, force, hillTopOf);

export type TreeKind = "palm" | "rain" | "banana" | "fern" | "bush";
export interface Tree {
  x: number; // world x of the trunk
  kind: TreeKind;
  size: number; // 0..15
}
export const TREE_CELL = [30, 38]; // far layer, near layer
const TREE_DENSITY: Record<Biome, number> = { esplanade: 5, mindil: 3, waterfront: 3, botanic: 7 }; // out of 8
const TREE_KINDS: Record<Biome, TreeKind[]> = {
  esplanade: ["palm", "palm", "palm", "rain", "rain", "rain", "bush", "banana"],
  mindil: ["palm", "palm", "palm", "palm", "palm", "bush", "bush", "rain"],
  waterfront: ["palm", "palm", "palm", "palm", "rain", "rain", "bush", "bush"],
  botanic: ["palm", "palm", "rain", "rain", "banana", "banana", "fern", "bush"],
};

/** The tree (if any) belonging to a cell. */
export function treeInCell(seed: number, layer: 0 | 1, cell: number, biome: Biome): Tree | null {
  const r = hash32(seed, 20 + layer, cell);
  if ((r & 7) >= TREE_DENSITY[biome]) return null;
  return { x: cell * TREE_CELL[layer] + ((r >>> 9) % TREE_CELL[layer]), kind: TREE_KINDS[biome][(r >>> 3) & 7], size: (r >>> 5) & 15 };
}

export type PropKind = "bench" | "lamp" | "shelter" | "stall" | "umbrella" | "driftwood" | "cafe" | "bollard" | "pond" | "sign" | "flowerbed";
export interface Prop {
  x: number; // world x of the middle
  y: number; // pixels below the ground line (12..45): how far forward it stands
  kind: PropKind;
}
export const PROP_CELL = 96;
const PROP_KINDS: Record<Biome, PropKind[]> = {
  esplanade: ["bench", "lamp", "shelter", "bench", "lamp", "sign", "shelter", "bollard"],
  mindil: ["stall", "stall", "umbrella", "umbrella", "driftwood", "lamp", "stall", "driftwood"],
  waterfront: ["cafe", "cafe", "lamp", "bench", "bollard", "bollard", "lamp", "sign"],
  botanic: ["pond", "pond", "flowerbed", "flowerbed", "bench", "sign", "flowerbed", "bench"],
};
/** Park furniture, market stalls, ponds: about one cell in two holds one. */
export function propInCell(seed: number, cell: number, biome: Biome): Prop | null {
  const r = hash32(seed, 90, cell);
  if ((r & 7) >= 4) return null;
  return { x: cell * PROP_CELL + ((r >>> 6) % PROP_CELL), y: 12 + ((r >>> 12) % 34), kind: PROP_KINDS[biome][(r >>> 3) & 7] };
}

export interface Boat {
  x: number; // parallax x
  kind: 0 | 1 | 2; // sailing boat, yacht, ferry
  row: number; // 0..2: how far into the sea band
}
export const BOAT_CELL = 150;
export function boatInCell(seed: number, cell: number): Boat | null {
  const r = hash32(seed, 91, cell);
  if (r & 1) return null;
  return { x: cell * BOAT_CELL + ((r >>> 4) % 130), kind: (((r >>> 1) & 7) % 3) as 0 | 1 | 2, row: (r >>> 12) % 3 };
}

export interface Building {
  x: number; // parallax x of the left edge
  w: number; // 7..12
  h: number; // 10..45
  tone: number; // 0..3
}
export const BUILD_CELL = 12;
export function buildingInCell(seed: number, cell: number): Building | null {
  const r = hash32(seed, 92, cell);
  if ((r & 7) === 0) return null;
  return { x: cell * BUILD_CELL, w: 7 + ((r >>> 3) % 6), h: 10 + ((r >>> 6) % 36), tone: (r >>> 12) & 3 };
}

export interface Detail {
  x: number;
  y: number; // 0..69 below the horizon + 6
  kind: "flower" | "rock" | "tuft";
  colour: number; // 0..3
}
export const DETAIL_CELL = 10;
export function detailInCell(seed: number, cell: number): Detail | null {
  const r = hash32(seed, 30, cell);
  const k = r & 15;
  if (k >= 9) return null;
  return { x: cell * DETAIL_CELL + ((r >>> 4) % DETAIL_CELL), y: 6 + ((r >>> 8) % 70), kind: k < 2 ? "flower" : k === 2 ? "rock" : "tuft", colour: (r >>> 16) & 3 };
}

export interface CloudSpec {
  y: number;
  size: number; // 0 small .. 2 big
  speed: number; // px per second
  phase: number;
}
export function cloudSpec(seed: number, i: number): CloudSpec {
  const r = hash32(seed, 40, i);
  return { y: 28 + (r % 62), size: (r >>> 7) % 3, speed: 4 + ((r >>> 9) % 10), phase: (r >>> 13) % 230 };
}

export interface Puddle {
  x: number; // world x of the middle
  y: number; // pixels below the ground line
  w: number; // width, 8..21
}
export const PUDDLE_CELL = 70;
/** Where rain would leave a puddle: roughly three cells in four hold one. */
export function puddleInCell(seed: number, cell: number): Puddle | null {
  const r = hash32(seed, 80, cell);
  if ((r & 3) === 0) return null;
  return { x: cell * PUDDLE_CELL + ((r >>> 3) % PUDDLE_CELL), y: 10 + ((r >>> 10) % 60), w: 8 + ((r >>> 17) % 14) };
}

/** World x of the camera when resting at camp number k. */
export const campCamera = (k: number) => k * CAMP_PERIOD - CAMP_STOP;
/** The next camp at or ahead of the camera. */
export const nextCampIndex = (cam: number) => Math.ceil((cam + CAMP_STOP - 0.5) / CAMP_PERIOD) + 0; // "+ 0" turns -0 into 0
