/**
 * Endless Journey, drawn on a 135x240 canvas exactly as the ESP32 draws it (src/world_scene.h and
 * src/journey/ on the board). The poodle travels through a landscape that is generated from a seed
 * as it scrolls past (journey/worldGen.ts); what the dog does is decided by journey/dogFsm.ts; this
 * file only draws. Only simple shapes are used so every line has a twin in the firmware.
 *
 * Little Darwin: the journey visits four miniature places from Darwin, Northern Territory, in a
 * seeded random order: the Esplanade, Mindil Beach, the Waterfront and the Botanic Gardens. Darwin has a
 * Wet and a Dry season; the palette, clouds and haze follow it.
 *
 * Parallax: the far layer (tree line, sea, skyline, canopy) moves at 0.1 of the travel speed, the low
 * layer 0.25, far trees 0.5, the ground and everything on it at 1.0, and a few grass blades at 1.4.
 *
 * Real life stays in charge: a running focus session or night time sends the dog home to camp (home,
 * mini-you, chest) and the world stops there; finishing a task makes it celebrate; unlocks add things.
 */
import type { PetState } from "@/lib/shared/lifeos/score";
import { UNLOCK, type WorldAct } from "@/lib/shared/lifeos/world";
import { DogFsm, SPEED, type DogState } from "./journey/dogFsm";
import { Rng, floorDiv, floorMod, hash32 } from "./journey/rng";
import {
  BOAT_CELL, BUILD_CELL, CAMP_PERIOD, CAMP_STOP, DETAIL_CELL, GROUND, PROP_CELL, PUDDLE_CELL, TREE_CELL, biomeAt, boatInCell, buildingInCell, campCamera, cloudSpec, detailInCell,
  farTop, hillTop, mix, nextCampIndex, paletteAt, propInCell, puddleInCell, treeInCell, zoneBlend, type Biome, type Palette, type PropKind, type Rgb, type Season, type Tree,
} from "./journey/worldGen";
import { isRestTime, skyFor, sunProgress, sunsetGlow } from "./journey/dayNight";
import { CALM, envFromWeather, stepEnv, type Env } from "./journey/weatherEnv";
import { MAX_DROPS, MAX_FIREFLIES, MAX_LEAVES, drop, firefly, leaf } from "./journey/particles";
import { DEFAULT_SUNRISE, DEFAULT_SUNSET, type WeatherV1 } from "@/lib/shared/lifeos/weather";
import { Poodle } from "./poodle";
import type { FactorId } from "@/lib/shared/lifeos/purpose";
import { VISION, VISION_CELL, reminderFor, visionInCell, wrapLine } from "@/lib/shared/lifeos/vision";
import { ART_W, drawVision } from "./visionArt";

export interface SceneInput {
  /** Minutes after midnight. */
  minute: number;
  act: WorldAct;
  unlocks: number;
  home: 0 | 1 | 2;
  xp: number;
  pet: PetState;
  /** A task was just completed: the dog celebrates. */
  celebrating: boolean;
  /** A savings deposit was made: a coin drops into the chest. */
  coin: boolean;
  task: string | null;
  focusRunning: boolean;
  remaining: number;
  /** Seed for the world: the same seed always makes the same landscape. */
  seed: number;
  /** The real (or, in the simulator, pretend) weather. null = no data: calm and clear. */
  weather: WeatherV1 | null;
  /** Today's Life OS score, 0..100, or null. */
  score: number | null;
  /** Progress to the tuition goal as a percentage (never an amount), or null. */
  goal: number | null;
  /** Wet (Nov-Apr) or Dry (May-Oct) season of Darwin. */
  season: Season;
  /** true when `weather` is made up by the simulator rather than read from the real weather. Shown on screen. */
  simulated: boolean;
  /** Simulator override. */
  biome?: Biome | "auto";
  /**
   * The living vision board. null (or missing) leaves the world exactly as it was. `goals` are the purposes you
   * confirmed (they appear as scenery), `focus` the one an open reminder is about, `line` the reminder text
   * (at most 34 characters, no amounts) that came with it.
   */
  vision?: { goals: FactorId[]; focus: FactorId | null; line: string | null } | null;
}

const css = (c: Rgb) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
export { skyFor } from "./journey/dayNight";

const SKIN = "#e8b48a", HAIR = "#2b1b12", PANTS = "#34415a", SHOE = "#1d1d26", INK = "#101010";
const SHIRT: Record<WorldAct, string> = { idle: "#6ee6b4", coding: "#5b8cff", reading: "#7bd18a", exercise: "#ff8a4c", reflect: "#b48cff", sleep: "#6ee6b4" };
const FEET = 214;
const DOG_X = 10; // the dog stays here on the screen; the world moves past it

type R = (x: number, y: number, w: number, h: number, c: string) => void;
type Disc = (cx: number, cy: number, r: number, c: string) => void;
type Tri = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: string) => void;
type Shade = (c: Rgb) => string;

/** A coconut palm: a curved trunk made of short segments, and a crown of drooping fronds. `bend` leans the top, `sway` is the wind. */
function palm(rect: R, tri: Tri, disc: Disc, sx: number, base: number, ht: number, bend: number, sway: number, sc: number, trunk: string, leafA: string, leafB: string) {
  const SEG = 8;
  let px = sx, py = base;
  for (let i = 1; i <= SEG; i++) {
    const f = i / SEG;
    const nx = sx + bend * f * f + sway * f * f * 0.6, ny = base - ht * f;
    rect(Math.min(px, nx) - 1.5 * sc, ny, Math.abs(nx - px) + 3 * sc + 1, ht / SEG + 1, trunk);
    px = nx;
    py = ny;
  }
  const L = 13 * sc;
  for (const d of [-1, 1]) {
    tri(px, py, px + d * L, py + 3.2 * sc + sway * 0.3, px + d * L * 0.5, py - 3.2 * sc, leafA);
    tri(px, py, px + d * L * 0.85, py - 4.5 * sc, px + d * L * 0.3, py - 0.5 * sc, leafB);
    tri(px, py, px + d * L * 0.55, py + 6.5 * sc, px + d * L * 0.15, py + 0.5 * sc, leafB);
  }
  tri(px, py - 7 * sc, px - 1.5 * sc, py, px + 1.5 * sc, py, leafA);
  disc(px - 1 * sc, py + 1.5 * sc, 1.3 * sc, trunk); // coconuts
  disc(px + 1.4 * sc, py + 1.8 * sc, 1.3 * sc, trunk);
}

export class WorldScene {
  private poodle = new Poodle();
  private seed = Number.NaN;
  private fsm = new DogFsm(1);
  private rng = new Rng(1);
  /** The camera: how far the dog has travelled (world pixels). Starts resting at a camp. */
  cam = campCamera(4);
  private last = 0;
  private atCamp = true;
  private nextBird = 0;
  private flock: { y: number; dir: 1 | -1; n: number; speed: number; start: number; kind: 0 | 1 | 2 } | null = null;
  private nextButterfly = 0;
  private butterfly: { start: number; ttl: number; y: number; colour: string } | null = null;
  private coinStart = -1e9;
  private lastCoin = false;
  private forced: { state: DogState; until: number } | null = null;
  /** The smoothed weather the picture is actually drawn from, and the clocks that run with it. */
  private env: Env = CALM;
  private envReady = false;
  private cloudT = 0;
  private windT = 0;
  private flashUntil = 0;
  private nextFlash = 0;
  private flashX = 60;

  get dogState(): DogState {
    return this.fsm.state;
  }
  /** Simulator buttons: make the dog do something now. */
  force(state: DogState, now: number, ms = 8000) {
    this.forced = { state, until: now + ms };
  }
  /** Simulator: skip the walk and stand at the next camp (home, mini-you, the little house). */
  goCamp() {
    this.cam = campCamera(nextCampIndex(this.cam));
  }
  spawnBirds(now: number) {
    this.nextBird = now;
    this.flock = null;
  }
  spawnButterfly(now: number) {
    this.nextButterfly = now;
    this.butterfly = null;
  }

  private reseed(seed: number, now: number) {
    this.seed = seed;
    this.fsm = new DogFsm(seed);
    this.rng = new Rng(seed);
    this.nextBird = now + 8000 + this.rng.below(20000);
    this.nextButterfly = now + 6000 + this.rng.below(12000);
    this.flock = null;
    this.butterfly = null;
    this.cam = campCamera(4);
    this.atCamp = true;
    this.forced = null;
    this.envReady = false;
    this.nextFlash = now + 3000;
  }

  draw(ctx: CanvasRenderingContext2D, s: SceneInput, now: number, still = false) {
    if (s.seed !== this.seed) this.reseed(s.seed, now);
    const dt = this.last === 0 ? 0 : Math.min(100, now - this.last);
    this.last = now;
    const t = now / 1000;
    const grumpy = s.pet === "grumpy";
    const calm = s.focusRunning;
    const wet = s.season === "wet";
    const forceBiome = s.biome && s.biome !== "auto" ? s.biome : undefined;
    // ── Day and night come from the real sunrise and sunset; the weather glides toward the real reading ──
    const sunrise = s.weather?.sunrise ?? DEFAULT_SUNRISE, sunset = s.weather?.sunset ?? DEFAULT_SUNSET;
    const sky = skyFor(s.minute, sunrise, sunset);
    const target = envFromWeather(s.weather);
    this.env = this.envReady ? stepEnv(this.env, target, dt) : { ...target, wet: target.rain > 0 ? 0.6 : 0 };
    this.envReady = true;
    const env = this.env;
    const w = { cloud: env.cloud, rain: env.rain };
    this.cloudT += (dt / 1000) * (1 + env.wind * 2.5);
    this.windT += (dt / 1000) * (0.5 + env.wind);
    const night = sky.night;
    const glow = sunsetGlow(s.minute, sunset);
    // The dog sleeps through the night and wakes with a stretch as the light comes back (or when the app says it is bedtime).
    const sleeping = s.act === "sleep" || s.pet === "sleeping" || isRestTime(s.minute, sunrise, sunset);
    const shelter: 0 | 1 | 2 = env.storm > 0.5 ? 2 : env.rain > 0.7 ? 1 : 0;
    const rect: R = (x, y, wd, h, c) => {
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(x), Math.round(y), wd, h);
    };
    const disc: Disc = (cx, cy, r, c) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    };
    const tri: Tri = (x0, y0, x1, y1, x2, y2, c) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.fill();
    };
    ctx.imageSmoothingEnabled = false;
    // Things get darker at night and greyer in rain.
    const grey = (c: Rgb): Rgb => mix(c, [150, 158, 170], Math.min(0.6, w.cloud * 0.3 + w.rain * 0.3));
    const shade: Shade = (c) => {
      const lit = mix(c, [255, 190, 110], glow * 0.16); // golden hour
      const dark = mix(lit, [c[0] * 0.2 + 6, c[1] * 0.2 + 10, c[2] * 0.25 + 24], night * 0.9);
      const avg = (dark[0] + dark[1] + dark[2]) / 3;
      return css(mix(dark, [avg, avg, avg], w.rain * 0.35 + env.storm * 0.15));
    };
    const palAt = (xw: number): Palette => paletteAt(s.seed, Math.floor(xw), s.season, forceBiome);
    /** How much of the far layer at world x is open water (0..1): the sea at Mindil, the harbour at the Waterfront. */
    const seaAt = (xw: number) => {
      const z = zoneBlend(s.seed, Math.floor(xw), forceBiome);
      const wa = z.a === "mindil" || z.a === "waterfront" ? 1 : 0, wb = z.b === "mindil" || z.b === "waterfront" ? 1 : 0;
      return wa + (wb - wa) * z.f;
    };
    const cityAt = (xw: number) => {
      const z = zoneBlend(s.seed, Math.floor(xw), forceBiome);
      return (z.a === "waterfront" ? 1 : 0) + ((z.b === "waterfront" ? 1 : 0) - (z.a === "waterfront" ? 1 : 0)) * z.f;
    };
    const hot = night < 0.3 && w.rain < 0.1 && w.cloud < 0.6 && (s.weather?.tempC ?? 0) >= 30;

    if (s.coin && !this.lastCoin) this.coinStart = now;
    this.lastCoin = s.coin;

    // ── Where the dog is going ──
    const camNear = Math.round((this.cam + CAMP_STOP) / CAMP_PERIOD);
    this.atCamp = Math.abs(this.cam - campCamera(camNear)) < 0.75;
    const butterflyNear = this.butterfly !== null && now - this.butterfly.start < this.butterfly.ttl;
    let speed = this.fsm.update(now, { celebrating: s.celebrating && !sleeping, sleeping, calm, hasBall: Boolean(s.unlocks & UNLOCK.ball), butterfly: butterflyNear && !calm, birds: this.flock !== null, hot, atCamp: this.atCamp, shelter });
    if (this.forced) {
      if (now < this.forced.until) {
        this.fsm.state = this.forced.state;
        this.fsm.until = this.forced.until;
        speed = SPEED[this.forced.state];
      } else this.forced = null;
    }
    if (still) speed = 0;
    speed *= 1 - 0.4 * glow; // slower walking at sunset
    if (speed > 0) {
      const camp = campCamera(nextCampIndex(this.cam));
      const homing = (calm || sleeping || shelter > 0) && !this.atCamp;
      this.cam += (speed * dt) / 1000;
      if (homing && this.cam >= camp - 0.5) this.cam = camp; // arrived: the camp is exactly where the layout has it
    }
    const cam = this.cam;
    const dogState = this.fsm.state;

    // ── Sky ──
    // Thunder: now and then the whole sky flashes white for a moment, with a bolt.
    if (env.storm > 0.5 && now >= this.nextFlash) {
      this.flashUntil = now + 110;
      this.nextFlash = now + 6000 + this.rng.below(9000);
      this.flashX = 20 + this.rng.below(95);
    }
    const flash = now < this.flashUntil;
    const cover = Math.min(1, w.cloud * 0.35 + w.rain * 0.25 + env.storm * 0.3) * (1 - night * 0.6);
    // Dry-season sunsets are deeper orange (smoke and dust in the air); wet-season skies are paler and hazier.
    const horizon = mix(sky.bottom, wet ? [214, 222, 224] : [255, 120, 66], wet ? 0.1 : glow * 0.3);
    const top = mix(mix(sky.top, [95, 100, 112], cover), [235, 240, 255], flash ? 0.7 : 0);
    const bottom = mix(mix(horizon, [140, 148, 160], cover), [235, 240, 255], flash ? 0.7 : 0);
    for (let y = 0; y < GROUND; y++) rect(0, y, 135, 1, css(mix(top, bottom, y / GROUND)));
    if (night > 0.15 && w.cloud < 0.9) {
      const SX = [8, 22, 35, 51, 63, 78, 92, 118, 128, 15, 44, 70, 101, 125, 57, 30, 86, 110];
      const SY = [34, 29, 50, 26, 38, 24, 46, 60, 50, 66, 64, 56, 27, 72, 70, 82, 76, 40];
      SX.forEach((x, i) => {
        const on = still || Math.floor(t * 2.2 + i * 7) % 6 !== 0;
        rect(x, SY[i], 1, 1, on ? `rgba(255,255,225,${Math.min(1, night * 1.3) * (1 - w.cloud * 0.8)})` : "rgba(110,110,150,0.5)");
      });
    }
    let sunX = -99;
    if (night < 0.6 && w.cloud < 0.85) {
      const p = sunProgress(s.minute, sunrise, sunset);
      sunX = 14 + p * 107;
      const sy = GROUND - 14 - Math.sin(p * Math.PI) * 80; // rises from and sets into the horizon
      const warm = s.minute < sunrise + 90 || s.minute > sunset - 90;
      disc(sunX, sy, 12, warm ? "rgba(250,150,90,0.35)" : "rgba(255,230,150,0.35)");
      disc(sunX, sy, 8, warm ? (wet ? "#ff7a45" : "#ff5a28") : "#ffd23c");
    }
    if (night > 0.5 && w.cloud < 0.9) {
      disc(108, 40, 13, "rgba(200,210,255,0.12)"); // moonlight
      disc(108, 40, 9, "#faf0be");
      disc(113, 37, 8, css(mix(top, bottom, 37 / GROUND)));
    }

    // Clouds: each has its own size and speed; more of them when it is cloudy.
    const clouds = 2 + Math.round(w.cloud * 3) + (wet ? 1 : 0);
    for (let i = 0; i < clouds; i++) {
      const c = cloudSpec(s.seed, i);
      const x = floorMod(c.phase + this.cloudT * c.speed, 230) - 50;
      const col = css(grey(night > 0.6 ? [70, 76, 110] : s.minute < sunrise + 90 || s.minute > sunset - 90 ? [255, 210, 190] : [255, 255, 255]));
      const r = 4 + (c.size + (wet ? 1 : 0)) * 2; // wet season: big towering clouds
      disc(x, c.y, r, col);
      disc(x + r + 1, c.y - 2, r + 1, col);
      disc(x + 2 * r + 2, c.y, r, col);
      rect(x, c.y, 2 * r + 3, r, col);
    }

    if (flash) {
      let bx = this.flashX;
      for (let y = 40; y < GROUND + 8; y += 12) {
        const nx = bx + (((y * 7) % 11) - 5);
        rect(Math.min(bx, nx), y, Math.abs(nx - bx) + 2, 13, "#fffbe0");
        bx = nx;
      }
    }

    // ── Far layers: the far layer (0.1) is a tree line, the sea, the harbour with a skyline, or a tall canopy; ──
    // ── the low layer (0.25) is dunes, shrubs and lawns. Both are hazy because they are far away. ──
    const ip = Math.floor(cam * 0.1), ic = Math.floor(cam), i25 = Math.floor(cam * 0.25);
    const haze = wet ? 0.3 : 0.18;
    for (let sx = 0; sx < 135; sx++) {
      const fTop = farTop(s.seed, ip + sx, ic + sx, forceBiome);
      const pf = palAt(ic + sx);
      rect(sx, fTop, 1, GROUND - fTop + 4, shade(mix(grey(pf.far), bottom, haze)));
    }
    // The skyline: buildings stand on the harbour at the Waterfront.
    for (let c = floorDiv(ip, BUILD_CELL) - 1; c <= floorDiv(ip + 135, BUILD_CELL); c++) {
      const b = buildingInCell(s.seed, c);
      if (!b) continue;
      const bx = b.x - ip;
      if (cityAt(ic + bx + b.w / 2) < 0.5) continue;
      const tone: Rgb[] = [[132, 150, 184], [150, 162, 190], [118, 138, 176], [166, 172, 196]];
      const base = GROUND - 10, topY = base - b.h;
      rect(bx, topY, b.w, b.h, shade(mix(grey(tone[b.tone]), bottom, 0.2)));
      if (b.tone === 1) rect(bx + b.w / 2, topY - 4, 1, 4, shade([120, 128, 150])); // an aerial
      for (let wy = topY + 3; wy < base - 2; wy += 4) {
        for (let wx = bx + 2; wx < bx + b.w - 1; wx += 3) {
          const lit = night > 0.3 && ((wx + ip) * 7 + wy * 13 + c) % 4 !== 0;
          if (lit) rect(wx, wy, 1, 2, "#ffd98a");
        }
      }
    }
    for (let sx = 0; sx < 135; sx++) {
      const hTop = hillTop(s.seed, i25 + sx, ic + sx, forceBiome);
      if (hTop >= GROUND + 4) continue;
      rect(sx, hTop, 1, GROUND - hTop + 4, shade(mix(grey(palAt(ic + sx).hill), bottom, haze * 0.5)));
    }
    // The sea: little waves drifting, boats bobbing, and at sunset the sun's golden path on the water.
    for (let k = 0; k < 4; k++) {
      const wy = GROUND - 12 + k * 4;
      for (let n = 0; n < 6; n++) {
        const wx = floorMod(n * 27 + k * 13 + t * (4 + k * 2) * (k % 2 ? 1 : -1), 162) - 14;
        if (seaAt(cam + wx + 3) < 0.5) continue;
        rect(wx, wy, 4 + k, 1, shade(mix(palAt(ic + wx).water, [255, 255, 255], 0.35)));
      }
    }
    if (sunX > 0 && glow > 0.05 && seaAt(cam + sunX) > 0.5 && w.cloud < 0.85) {
      for (let y = GROUND - 14; y < GROUND + 3; y += 2) {
        const spread = 1 + (y - GROUND + 14) / 3;
        if (Math.floor(t * 3 + y) % 2 === 0) rect(sunX + Math.sin(t * 2 + y) * spread - spread, y, 2 * spread, 1, `rgba(255,200,120,${0.35 + glow * 0.4})`);
      }
    }
    for (let c = floorDiv(ip - 30, BOAT_CELL); c <= floorDiv(ip + 150, BOAT_CELL); c++) {
      const b = boatInCell(s.seed, c);
      if (!b) continue;
      const bx = Math.round(b.x - ip + Math.sin(t * 0.15 + b.x) * 4);
      if (seaAt(cam + bx) < 0.5) continue;
      const by = Math.round(GROUND - 11 + b.row * 4 + Math.sin(t * 1.3 + b.x) * 0.9);
      if (b.kind === 0) {
        rect(bx, by - 3, 11, 3, shade([86, 52, 40]));
        tri(bx + 6, by - 17, bx + 6, by - 4, bx + 12, by - 4, shade([250, 250, 244]));
        tri(bx + 4, by - 13, bx + 4, by - 4, bx - 1, by - 4, shade([240, 236, 224]));
      } else if (b.kind === 1) {
        rect(bx, by - 3, 15, 3, shade([240, 240, 236]));
        rect(bx + 3, by - 6, 7, 3, shade([200, 210, 224]));
        rect(bx + 9, by - 10, 1, 4, shade([90, 90, 100]));
      } else {
        rect(bx, by - 4, 22, 4, shade([40, 60, 110]));
        rect(bx + 4, by - 8, 12, 4, shade([236, 238, 240]));
        rect(bx + 14, by - 11, 3, 3, shade([200, 70, 60]));
      }
      if (night > 0.35) rect(bx + 3, by - 6, 1, 1, "#ffd98a");
    }

    // ── The vision board: now and then one of YOUR purposes stands in the low background, in the haze ──
    // (a university, a workspace, your own business, your future home, a gym and trail, a quiet sunrise).
    const vg = s.vision?.goals ?? [];
    if (vg.length > 0) {
      const lit = night > 0.4;
      const ink = { rect, disc, tri, shade: (c: Rgb) => shade(mix(grey(c), bottom, 0.1)) };
      for (let c = floorDiv(i25 - ART_W, VISION_CELL); c <= floorDiv(i25 + 135, VISION_CELL); c++) {
        const id = visionInCell(s.seed, c, vg);
        if (!id) continue;
        const lx = c * VISION_CELL + 20 + (hash32(s.seed, c, 91) % (VISION_CELL - ART_W - 40));
        const sx = lx - i25;
        if (sx > 135 || sx + ART_W < 0) continue;
        // On land it stands on the horizon; at the harbour it stands on the waterfront, like the skyline.
        drawVision(id, ink, sx, seaAt(cam + sx + ART_W / 2) > 0.5 ? GROUND - 9 : GROUND + 3, lit);
      }
    }

    // ── Ground, painted in strips so the colour can change as the environment changes ──
    for (let sx = 0; sx < 135; sx += 3) {
      const pal = palAt(cam + sx + 1);
      const bio = biomeAt(s.seed, Math.floor(cam + sx + 1), forceBiome);
      rect(sx, GROUND + 4, 3, 240 - GROUND - 4, shade(grey(pal.grass)));
      rect(sx, GROUND + 4, 3, 2, shade(grey(pal.grassTop)));
      if (bio === "waterfront" && floorMod(ic + sx, 16) < 3) rect(sx, GROUND + 6, 3, 240 - GROUND - 6, shade(mix(grey(pal.grass), [0, 0, 0], 0.09))); // boardwalk planks
      if (bio === "mindil") rect(sx, GROUND + 3 + Math.round(Math.sin(t * 1.6 + (ic + sx) * 0.08) * 1.4), 3, 1, shade([250, 252, 255])); // foam where the sea meets the sand
    }

    // ── Trees. Layer 0 is far (half speed, smaller); layer 1 is near (full speed). ──
    const drawTree = (tr: Tree, sx: number, base: number, sc: number, pal: Palette) => {
      const ht = (14 + tr.size) * sc;
      const trunk = shade(pal.trunk), leaf = shade(pal.leafA), leaf2 = shade(pal.leafB);
      // In wind the crowns lean and sway; the trunk stays put.
      const dx = (Math.sin(t * 1.7 + tr.x * 0.05) * env.wind * 3 + env.wind * env.dir * 1.5) * sc;
      if (tr.kind === "palm") {
        palm(rect, tri, disc, sx, base, (24 + tr.size * 1.3) * sc, ((tr.x >> 3) & 1 ? 1 : -1) * 4 * sc, dx + Math.sin(t * 1.1 + tr.x) * 0.8 * sc, sc, trunk, leaf, leaf2);
      } else if (tr.kind === "rain") {
        // A rain tree: a short thick trunk under a wide, flat crown.
        const th = ht * 0.5, r = (10 + tr.size * 0.6) * sc;
        rect(sx - 2 * sc, base - th, 4 * sc, th + 1, trunk);
        rect(sx - r + dx, base - th - r * 0.45, 2 * r, r * 0.4, leaf);
        disc(sx - r * 0.6 + dx, base - th - r * 0.3, r * 0.5, leaf2);
        disc(sx + r * 0.6 + dx, base - th - r * 0.3, r * 0.5, leaf2);
        disc(sx + dx, base - th - r * 0.5, r * 0.55, leaf);
      } else if (tr.kind === "banana") {
        const th = ht * 0.5;
        rect(sx - 1.5 * sc, base - th, 3 * sc, th + 1, shade([140, 160, 90]));
        for (const d of [-1, 1]) {
          tri(sx, base - th, sx + d * 11 * sc + dx, base - th - 5 * sc, sx + d * 6 * sc, base - th + 2 * sc, leaf2);
          tri(sx, base - th, sx + d * 7 * sc + dx, base - th - 11 * sc, sx + d * 2 * sc, base - th - 1 * sc, leaf);
        }
        tri(sx, base - th - 12 * sc, sx - 2 * sc + dx, base - th, sx + 2 * sc + dx, base - th, leaf2);
      } else if (tr.kind === "fern") {
        for (let k = -2; k <= 2; k++) tri(sx, base, sx + k * 3.2 * sc + dx * 0.6, base - (10 - Math.abs(k) * 1.5) * sc, sx + k * 3.2 * sc + 2 * sc, base - 3 * sc, k % 2 ? leaf2 : leaf);
      } else {
        const r = (4 + tr.size * 0.3) * sc;
        disc(sx, base - r * 0.7, r, leaf2);
        disc(sx + r * 0.7, base - r * 0.5, r * 0.7, leaf);
        if (tr.size % 4 === 0) rect(sx - 1, base - r * 1.4, 2, 2, shade([240, 60, 100])); // a hibiscus flower
      }
    };
    const drawProp = (kind: PropKind, sx: number, by: number, xw: number) => {
      const wood = shade([140, 100, 62]), steel = shade([70, 74, 84]);
      const dusk = night > 0.3 || glow > 0.7;
      const light = (x: number, y: number) => {
        if (dusk) {
          disc(x + 0.5, y + 0.5, 6, "rgba(255,230,150,0.22)");
          rect(x - 1, y - 1, 3, 3, "#ffe6a0");
        } else rect(x - 1, y - 1, 3, 3, shade([200, 200, 190]));
      };
      if (kind === "bench") {
        rect(sx - 8, by - 7, 16, 2, wood);
        rect(sx - 8, by - 11, 16, 1, wood);
        rect(sx - 7, by - 5, 2, 5, steel);
        rect(sx + 5, by - 5, 2, 5, steel);
      } else if (kind === "lamp") {
        rect(sx, by - 22, 1, 22, steel);
        light(sx, by - 24);
      } else if (kind === "shelter") {
        rect(sx - 11, by - 17, 2, 17, wood);
        rect(sx + 9, by - 17, 2, 17, wood);
        rect(sx - 14, by - 21, 28, 4, shade([186, 92, 72]));
        tri(sx - 14, by - 21, sx, by - 29, sx + 14, by - 21, shade([160, 70, 56]));
      } else if (kind === "stall") {
        // A Mindil Beach market stall: striped awning, counter, and string lights at dusk.
        rect(sx - 11, by - 18, 2, 18, wood);
        rect(sx + 9, by - 18, 2, 18, wood);
        rect(sx - 10, by - 8, 20, 8, wood);
        for (let k = 0; k < 6; k++) rect(sx - 12 + k * 4, by - 22, 4, 4, shade(k % 2 ? [250, 244, 232] : [226, 84, 72]));
        for (let k = 0; k < 5; k++) {
          const lc = ["#ff6b6b", "#ffd23c", "#6ee6b4", "#8ab4ff", "#ff9bd8"][k];
          if (dusk) rect(sx - 10 + k * 5, by - 17 + (k % 2), 2, 2, lc);
        }
        rect(sx - 6, by - 11, 4, 3, shade([230, 180, 90]));
        rect(sx + 1, by - 11, 4, 3, shade([200, 90, 90]));
      } else if (kind === "umbrella") {
        const umbrellas: Rgb[] = [[226, 84, 72], [60, 150, 210], [240, 190, 60], [90, 180, 120]];
        const col = umbrellas[floorMod(Math.floor(xw / PROP_CELL), 4)];
        rect(sx, by - 24, 1, 24, shade([200, 190, 170]));
        tri(sx, by - 30, sx - 13, by - 22, sx + 14, by - 22, shade(col));
        tri(sx, by - 30, sx - 2, by - 22, sx + 3, by - 22, shade([250, 250, 244]));
        rect(sx - 10, by - 2, 20, 3, shade(mix(col, [255, 255, 255], 0.5))); // a beach towel
      } else if (kind === "driftwood") {
        rect(sx - 9, by - 3, 18, 3, shade([150, 130, 108]));
        rect(sx - 3, by - 7, 2, 4, shade([140, 120, 100]));
        rect(sx + 4, by - 5, 2, 2, shade([140, 120, 100]));
      } else if (kind === "cafe") {
        rect(sx, by - 10, 1, 10, shade([200, 200, 200]));
        disc(sx, by - 11, 5, shade([236, 236, 230]));
        rect(sx - 1, by - 22, 3, 12, shade([200, 200, 200]));
        tri(sx, by - 28, sx - 12, by - 20, sx + 12, by - 20, shade([60, 160, 150]));
      } else if (kind === "bollard") {
        rect(sx - 2, by - 8, 4, 8, shade([60, 66, 80]));
        rect(sx - 2, by - 9, 4, 1, shade([210, 190, 90]));
      } else if (kind === "pond") {
        const wc = shade(mix(palAt(xw).water, bottom, 0.25));
        ctx.fillStyle = shade(mix(palAt(xw).grassTop, [0, 0, 0], 0.2));
        ctx.beginPath();
        ctx.ellipse(sx, by, 25, 7.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = wc;
        ctx.beginPath();
        ctx.ellipse(sx, by, 22, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
        for (let k = 0; k < 5; k++) {
          const lx = sx - 14 + k * 7 + Math.sin(t * 0.6 + k) * 1.2, ly = by - 1 + (k % 2) * 2;
          rect(lx, ly, 4, 2, shade([46, 140, 70]));
          if (k % 2 === 0) rect(lx + 1, ly - 1, 2, 1, shade([255, 150, 190])); // a lotus
        }
      } else if (kind === "sign") {
        rect(sx, by - 14, 2, 14, wood);
        rect(sx - 7, by - 20, 16, 8, shade([120, 84, 52]));
        rect(sx - 5, by - 18, 12, 1, shade([240, 230, 200]));
        rect(sx - 5, by - 15, 8, 1, shade([240, 230, 200]));
      } else {
        rect(sx - 11, by - 3, 22, 4, shade([110, 76, 50]));
        for (let k = 0; k < 7; k++) {
          const fc: Rgb[] = [[240, 60, 90], [255, 150, 50], [250, 240, 170], [220, 60, 170]];
          rect(sx - 10 + k * 3, by - 6 - (k % 3), 2, 3, shade(fc[(k + floorMod(Math.floor(xw), 4)) % 4]));
          rect(sx - 9 + k * 3, by - 8 - (k % 3), 1, 2, shade([46, 130, 62]));
        }
      }
    };
    const props = () => {
      for (let c = floorDiv(cam - 40, PROP_CELL); c <= floorDiv(cam + 175, PROP_CELL); c++) {
        const bio = biomeAt(s.seed, c * PROP_CELL + PROP_CELL / 2, forceBiome);
        const pr = propInCell(s.seed, c, bio);
        if (!pr || inCamp(pr.x)) continue;
        drawProp(pr.kind, Math.round(pr.x - cam), GROUND + 4 + pr.y, pr.x);
      }
    };
    const inCamp = (xw: number) => {
      const m = floorMod(xw, CAMP_PERIOD);
      return m < 140 || m > CAMP_PERIOD - 10;
    };
    const trees = (layer: 0 | 1) => {
      const f = layer === 0 ? 0.5 : 1;
      const cw = TREE_CELL[layer];
      for (let c = floorDiv(cam * f - 40, cw); c <= floorDiv(cam * f + 175, cw); c++) {
        // The environment of a tree comes from its own place along its layer, so it never changes while it is on screen.
        const eq = Math.floor((c * cw + cw / 2) / f);
        const bio = biomeAt(s.seed, eq, forceBiome);
        const tr = treeInCell(s.seed, layer, c, bio);
        if (!tr) continue;
        if (layer === 1 && inCamp(tr.x)) continue; // keep the camp clear
        drawTree(tr, tr.x - cam * f, GROUND + (layer === 0 ? 4 : 14), layer === 0 ? 0.62 : 1, paletteAt(s.seed, eq, s.season, forceBiome));
      }
    };
    trees(0);

    // Flowers, shells/rocks and tufts on the ground.
    for (let c = floorDiv(cam, DETAIL_CELL) - 1; c <= floorDiv(cam + 140, DETAIL_CELL); c++) {
      const d = detailInCell(s.seed, c);
      if (!d) continue;
      const sx = d.x - cam, y = GROUND + 4 + d.y;
      const bio = biomeAt(s.seed, d.x, forceBiome);
      const pal = palAt(d.x);
      if (d.kind === "rock") {
        if (bio === "mindil") {
          rect(sx - 1, y, 3, 2, shade([248, 226, 214])); // a shell
          rect(sx, y - 1, 1, 1, shade([236, 180, 170]));
        } else {
          rect(sx - 2, y, 5, 3, shade([128, 128, 136]));
          rect(sx - 1, y - 1, 3, 1, shade([160, 160, 168]));
        }
      } else if (d.kind === "flower" && bio !== "mindil") {
        // frangipani, hibiscus, bougainvillea, orange
        const fc: Rgb[] = [[255, 245, 200], [240, 60, 90], [220, 60, 170], [255, 150, 50]];
        const col = shade(fc[d.colour]);
        rect(sx - 1, y, 3, 1, col);
        rect(sx, y - 1, 1, 3, col);
      } else if (bio !== "mindil" || d.kind === "tuft") {
        rect(sx, y - 2, 1, 2, shade(pal.grassTop));
        rect(sx + 2, y - 1, 1, 2, shade(pal.grassTop));
      }
    }
    // Puddles: they grow while it rains and dry out slowly afterwards. Ripples while rain is falling.
    if (env.wet > 0.03) {
      for (let c = floorDiv(cam, PUDDLE_CELL) - 1; c <= floorDiv(cam + 150, PUDDLE_CELL); c++) {
        const p = puddleInCell(s.seed, c);
        if (!p) continue;
        const px = p.x - cam, py = GROUND + 4 + p.y, pw = (p.w / 2) * env.wet;
        ctx.fillStyle = shade(mix(bottom, [70, 100, 140], 0.45));
        ctx.beginPath();
        ctx.ellipse(Math.round(px), py, pw, pw / 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
        if (env.rain > 0.2) {
          const ph = (t * 1.2 + c * 0.37) % 1;
          ctx.strokeStyle = shade([200, 220, 245]);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(Math.round(px), py, 1 + ph * pw * 0.8, (1 + ph * pw * 0.8) / 3.2, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    trees(1);
    props();

    // ── The camp: home, mini-you, chest, books and tree, one every CAMP_PERIOD pixels ──
    for (let k = camNear - 1; k <= camNear + 1; k++) {
      const ox = k * CAMP_PERIOD - cam;
      if (ox < -150 || ox > 140) continue;
      ctx.save();
      ctx.translate(Math.round(ox), 0);
      this.camp(rect, disc, tri, s, now, t, night, shade, sleeping);
      ctx.restore();
    }

    // Butterfly: appears near the dog now and then, in daylight and dry weather.
    const bfDay = night < 0.4 && w.rain < 0.2 && env.wind < 0.6 && !sleeping;
    if (!this.butterfly && bfDay && !calm && now >= this.nextButterfly) {
      this.butterfly = { start: now, ttl: 9000 + this.rng.below(6000), y: 150 + this.rng.below(30), colour: ["#ff8ac8", "#ffa030", "#3a8cff", "#c79bff"][this.rng.below(4)] };
      this.nextButterfly = now + (biomeAt(s.seed, Math.floor(cam + 60), forceBiome) === "botanic" ? 6000 + this.rng.below(10000) : 15000 + this.rng.below(25000));
    }
    if (this.butterfly) {
      const age = now - this.butterfly.start;
      if (age > this.butterfly.ttl || !bfDay || calm) this.butterfly = null;
      else {
        const bx = 62 + Math.sin(t * 0.9 + age / 3000) * 26 + (dogState === "chase" ? Math.sin(age / 500) * 10 : 0);
        const by = this.butterfly.y + Math.sin(t * 2.3) * 8 - (age > this.butterfly.ttl - 2000 ? (age - (this.butterfly.ttl - 2000)) / 40 : 0);
        const open = Math.floor(t * 8) % 2 === 0;
        rect(bx - (open ? 3 : 1), by - 1, open ? 3 : 1, 3, this.butterfly.colour);
        rect(bx + 1, by - 1, open ? 3 : 1, 3, this.butterfly.colour);
        rect(bx, by - 1, 1, 3, "#443");
      }
    }

    // ── The dog (the existing poodle sprite at 1.0x). In a storm it is inside its little house; in heavy rain under a roof. ──
    const sheltered = shelter > 0 && this.atCamp;
    const wood = shade([122, 80, 50]);
    if (sheltered && shelter === 2) rect(4, 160, 84, 54, shade([46, 34, 30])); // the dark inside of the little house
    const resting = dogState === "rest";
    const lying = dogState === "sleep" || resting || (dogState === "stretch" && now - this.fsm.since < 1300);
    const mood: PetState = grumpy ? "grumpy" : dogState === "celebrate" ? "celebrating" : lying ? "sleeping" : dogState === "sit" || dogState === "stretch" ? (s.pet === "happy" ? "happy" : "idle") : "focused";
    const hopping = !still && this.fsm.hop > 0 && Math.floor(t * (dogState === "run" ? 6 : 3)) % 2 === 0;
    const accessory = s.unlocks & UNLOCK.accessory ? "#e0382c" : undefined;
    if (resting) rect(DOG_X + 30, 150, 2, 64, shade([200, 190, 170])); // the pole of a beach parasol
    this.poodle.draw(ctx, DOG_X, FEET - 46 - (hopping ? this.fsm.hop : 0), now, mood, dogState === "celebrate", still, { scale: 2, collar: accessory });

    if (resting) {
      tri(DOG_X + 31, 136, DOG_X - 8, 158, DOG_X + 70, 158, shade([226, 84, 72]));
      tri(DOG_X + 31, 136, DOG_X + 22, 158, DOG_X + 40, 158, shade([250, 244, 232]));
    }
    if (sheltered) {
      if (shelter === 2) {
        tri(0, 164, 46, 130, 92, 164, shade([150, 64, 56]));
        rect(2, 160, 4, 54, wood);
        rect(86, 160, 4, 54, wood);
        rect(40, 146, 12, 10, night > 0.4 || env.storm > 0.5 ? "#ffd86b" : "#9ed8ff"); // a lit window in the gable
      } else {
        rect(0, 157, 92, 5, shade([70, 90, 140])); // a tarp roof on two posts
        rect(3, 160, 3, 54, wood);
        rect(86, 160, 3, 54, wood);
      }
    }

    // The ball (played with near the dog).
    if (s.unlocks & UNLOCK.ball && dogState === "play") {
      const bx = 46 + Math.sin(t * 1.3) * 16;
      const bounce = Math.abs(Math.sin(t * 5)) * 14;
      disc(bx, FEET - 4 - bounce, 4, "#ff5a4a");
      rect(bx - 3, FEET - 5 - bounce, 6, 1, "#ffffff");
    }
    if (dogState === "celebrate") {
      for (let i = 0; i < 6; i++) {
        const ph = (t * 0.7 + i / 6) % 1;
        rect(30 + i * 14, FEET - 50 - ph * 60, 2, 2, ["#ff5a7a", "#ffd23c", "#6ee6b4"][i % 3]);
      }
    }
    if (s.unlocks & UNLOCK.graduation && Math.floor(t / 20) % 2 === 0 && !sleeping) {
      for (let i = 0; i < 14; i++) {
        const ph = (t * 0.5 + i / 14) % 1;
        rect((i * 29) % 135, 24 + ph * 190, 2, 2, ["#ff5a7a", "#ffd23c", "#6ee6b4", "#8ab4ff"][i % 4]);
      }
    }

    // Fireflies at night, when it is dry.
    if (night > 0.45 && w.rain < 0.2) {
      const n = Math.round(MAX_FIREFLIES * Math.min(1, (night - 0.4) / 0.4));
      for (let i = 0; i < n; i++) {
        const f = firefly(s.seed, i, t);
        if (!f.on) continue;
        rect(f.x - 1, f.y - 1, 3, 3, "rgba(220,255,120,0.25)");
        rect(f.x, f.y, 1, 1, "#e8ff7a");
      }
    }

    // Foreground grass moves faster than the ground (1.4): the nearest layer. In wind the tips lean and flutter.
    for (let c = floorDiv(cam * 1.4, 16) - 1; c <= floorDiv(cam * 1.4 + 140, 16); c++) {
      const r = hash32(s.seed, 70, c);
      if ((r & 3) === 0) continue;
      const sx = c * 16 + ((r >>> 4) % 14) - cam * 1.4;
      const col = shade(mix(palAt(cam + sx).grassTop, [0, 0, 0], 0.15));
      const lean = env.wind * (env.dir * 2.5 + Math.sin(t * 3 + c) * 1.5);
      rect(sx, 235, 1, 4, col);
      rect(sx + lean * 0.5, 232, 1, 3, col);
      rect(sx + lean, 229, 1, 3, col);
      rect(sx + 2, 233, 1, 6, col);
      rect(sx + 2 + lean, 230, 1, 3, col);
      rect(sx + 4, 234, 1, 5, col);
    }

    // Leaves blown across the screen when it is windy (at most 14).
    if (env.wind > 0.3) {
      const n = Math.round(MAX_LEAVES * Math.min(1, (env.wind - 0.2) / 0.7));
      const pal = palAt(cam + 60);
      for (let i = 0; i < n; i++) {
        const lf = leaf(s.seed, i, t, this.windT, env.dir);
        const col = shade(i % 3 === 0 ? pal.leafB : pal.leafA);
        rect(lf.x, lf.y, 2, 2, col);
        rect(lf.flip ? lf.x + 2 : lf.x - 1, lf.y + 1, 1, 1, col);
      }
    }

    // ── Birds crossing the sky now and then ──
    const birdsOk = night < 0.5 && w.rain < 0.3 && env.storm < 0.1;
    if (!this.flock && birdsOk && now >= this.nextBird) {
      const dir: 1 | -1 = this.rng.below(2) ? 1 : -1;
      // Gulls over the water, lorikeets and cockatoos in the gardens.
      const gardens = biomeAt(s.seed, Math.floor(cam + 60), forceBiome) === "botanic";
      const kind = (gardens ? 1 + this.rng.below(2) : 0) as 0 | 1 | 2;
      this.flock = { y: 30 + this.rng.below(50), dir, n: 2 + this.rng.below(3), speed: 24 + this.rng.below(18) + (kind === 1 ? 10 : 0), start: now, kind };
      this.nextBird = now + (gardens ? 12000 + this.rng.below(25000) : 18000 + this.rng.below(35000));
    }
    if (this.flock) {
      const f = this.flock;
      const x = f.dir > 0 ? -20 + ((now - f.start) / 1000) * f.speed : 155 - ((now - f.start) / 1000) * f.speed;
      if (x < -60 || x > 195 || !birdsOk) this.flock = null;
      else {
        const wing = Math.floor(now / 140) % 2;
        for (let i = 0; i < f.n; i++) {
          const bx = x - i * 9 * f.dir, by = f.y + (i % 2) * 5 + Math.sin(t * 2 + i) * 2;
          const c = shade(f.kind === 0 ? [246, 246, 240] : f.kind === 1 ? [60, 190, 80] : [252, 252, 246]);
          rect(bx - 3, by + (wing ? 0 : 1), 2, 1, c);
          rect(bx - 1, by + (wing ? 1 : 0), 2, 1, c);
          rect(bx + 1, by + (wing ? 0 : 1), 2, 1, c);
          if (f.kind === 1) rect(bx - 1, by + (wing ? 1 : 0) - 1, 2, 1, "#e8402a"); // a lorikeet's red chest
          if (f.kind === 2) rect(bx - 1 + f.dir, by - 1, 1, 2, "#ffd23c"); // a cockatoo's crest
          if (f.kind === 0) rect(bx + 1, by + (wing ? 0 : 1), 1, 1, "#3a3a46"); // a gull's dark wing tip
        }
      }
    }

    // ── Rain: a few slanted drops, never more than 45 ──
    if (w.rain > 0.02) {
      const n = Math.round(w.rain * MAX_DROPS);
      const col = night > 0.5 ? "rgba(150,170,220,0.7)" : "rgba(180,200,240,0.85)";
      const slant = 0.12 + env.wind * env.dir * 0.3; // the wind pushes the rain sideways
      for (let i = 0; i < n; i++) {
        const d = drop(s.seed, i, t, slant);
        rect(d.x, d.y, 1, 5, col);
      }
    }

    // A reminder is open: the dog stays put (a running session keeps it at camp) and shows the goal it is about
    // and ONE next step, briefly. Without a vision board it is the old playfully grumpy "back to: task".
    const vf = s.vision?.focus ?? null;
    const card = vf !== null && Boolean(s.vision?.line);
    if (card && vf !== null) {
      rect(4, 34, 127, 70, "rgba(10,14,24,0.82)");
      ctx.save();
      ctx.translate(9, 96);
      ctx.scale(1.4, 1.4);
      drawVision(vf, { rect, disc, tri, shade: (c) => css(c) }, 0, 0, night > 0.4);
      ctx.restore();
      ctx.font = "bold 8px ui-monospace, Menlo, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      let ry = 44;
      ctx.fillStyle = "#ffd98a";
      for (const row of wrapLine(VISION[vf].label, 12, 2)) {
        ctx.fillText(row, 68, ry);
        ry += 10;
      }
      ry += 3;
      ctx.fillStyle = "#f2f4f8";
      for (const row of wrapLine(s.vision?.line ?? "", 12, 4)) {
        ctx.fillText(row, 68, ry);
        ry += 10;
      }
    } else if (grumpy && s.task) {
      ctx.font = "bold 8px ui-monospace, Menlo, monospace";
      const msg = `back to: ${s.task}`.slice(0, 24);
      rect(6, 100, ctx.measureText(msg).width + 8, 12, "rgba(0,0,0,0.65)");
      ctx.fillStyle = "#ffb84d";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(msg, 10, 106);
    }
    if (sleeping && dogState === "sleep") {
      ctx.font = "bold 9px ui-monospace, Menlo, monospace";
      ctx.fillStyle = "#cfd8ff";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const z = Math.floor(t) % 3;
      ctx.fillText("z".repeat(z + 1), DOG_X + 40, FEET - 52 - z * 4);
    }

    // ── Top: a small, quiet header: time, temperature, today's score, and the task ──
    rect(0, 0, 135, 22, "rgba(0,0,0,0.45)");
    ctx.font = "bold 9px ui-monospace, Menlo, monospace";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    const two = (n: number) => String(n).padStart(2, "0");
    ctx.fillText(`${two(Math.floor(s.minute / 60))}:${two(s.minute % 60)}`, 4, 6);
    ctx.textAlign = "center";
    // Temperature of the real weather; amber and a "?" when the reading is old, "--" when there is none.
    // Pretend weather says "sim" so it can never be mistaken for the real thing.
    ctx.fillStyle = !s.weather ? "#8c8c8c" : s.simulated ? "#ff9bd8" : s.weather.stale ? "#ffb84d" : "#9ed8ff";
    ctx.fillText(s.weather ? `${s.weather.tempC}C${s.simulated ? " sim" : s.weather.stale ? "?" : ""}` : "--", 62, 6);
    ctx.textAlign = "right";
    ctx.fillStyle = "#6ee6b4";
    // The right corner alternates between today's score and progress toward the goal (a percentage, never an amount).
    const showGoal = s.goal !== null && Math.floor(t / 5) % 2 === 1;
    ctx.fillText(showGoal ? `Goal ${s.goal}%` : s.score !== null ? `${s.score} pts` : `${s.xp} XP`, 131, 6);
    ctx.textAlign = "center";
    ctx.fillStyle = "#e8e8e8";
    let line = s.task ?? "All done today";
    if (s.focusRunning) line = `${two(Math.floor(s.remaining / 60))}:${two(s.remaining % 60)}  ${line}`;
    while (line.length > 3 && ctx.measureText(line).width > 128) line = `${line.slice(0, -3)}..`;
    ctx.fillText(line, 67, 16);

    // ── Bottom: ONE short reminder in your own words (faith lines only if faith is one of your purposes) ──
    if (s.vision && s.vision.goals.length > 0 && !card) {
      const rows = wrapLine(reminderFor(t, { faith: s.vision.goals.includes("faith"), resting: sleeping }), 26, 2);
      const top = 240 - 4 - rows.length * 10;
      rect(0, top - 2, 135, 240 - top + 2, "rgba(0,0,0,0.42)");
      ctx.font = "bold 8px ui-monospace, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#f6e7b4";
      rows.forEach((row, i) => ctx.fillText(row, 67, top + 5 + i * 10));
    }
  }

  /** Home, mini-you, chest, books, tree. Drawn in camp coordinates (the caller moves the origin). */
  private camp(rect: R, disc: Disc, tri: Tri, s: SceneInput, now: number, t: number, night: number, shade: Shade, sleeping: boolean) {
    const hx = 88;
    if (s.home === 0) {
      tri(hx + 20, GROUND - 26, hx + 2, GROUND + 14, hx + 38, GROUND + 14, shade([232, 200, 140]));
      rect(hx + 15, GROUND + 2, 10, 12, shade([120, 70, 40]));
    } else {
      rect(hx, GROUND - 14, 40, 30, shade([196, 140, 90]));
      tri(hx - 4, GROUND - 14, hx + 20, GROUND - 34, hx + 44, GROUND - 14, shade([160, 70, 60]));
      rect(hx + 16, GROUND, 9, 16, shade([90, 54, 34]));
      const lit = night > 0.4 || sleeping;
      rect(hx + 4, GROUND - 6, 8, 8, lit ? "#ffd86b" : "#9ed8ff");
      rect(hx + 29, GROUND - 6, 8, 8, lit ? "#ffd86b" : "#9ed8ff");
    }
    if (s.unlocks & UNLOCK.tree) {
      palm(rect, tri, disc, 17, GROUND + 12, 52, -5, 0, 1.2, shade([150, 120, 86]), shade([44, 150, 76]), shade([70, 176, 90]));
    }
    const mx = 104, back = FEET - 14;
    if (s.unlocks & UNLOCK.books) {
      rect(mx + 22, back - 8, 12, 3, "#c0504d");
      rect(mx + 23, back - 11, 10, 3, "#4f81bd");
      rect(mx + 22, back - 14, 11, 3, "#9bbb59");
    }
    if (s.unlocks & UNLOCK.chest) {
      const x = 38, y = 158;
      rect(x, y + 4, 22, 12, "#8a5a2c");
      rect(x, y, 22, 6, "#a8743a");
      rect(x, y + 6, 22, 2, "#d9a441");
      rect(x + 9, y + 5, 4, 5, "#ffd23c");
      // The coin falls once when a real deposit was made today, and again every 30 seconds so you notice it.
      const since = (now - this.coinStart) / 1000;
      const phase = s.coin ? (since >= 0 && since < 2 ? since / 2 : (now / 1000) % 30 < 2 ? ((now / 1000) % 30) / 2 : -1) : -1;
      if (phase >= 0) {
        const cy = 118 + phase * 42;
        rect(x + 8, cy, 6, 6, "#ffd23c");
        rect(x + 9, cy + 1, 4, 4, "#fff1a6");
      }
    }
    this.sabin(rect, disc, s, mx, back, t, sleeping);
  }

  /** Mini-you: a tiny pixel person built from rectangles. Feet at `y`. */
  private sabin(rect: R, disc: Disc, s: SceneInput, x: number, y: number, t: number, sleeping: boolean) {
    const act: WorldAct = sleeping ? "sleep" : s.act;
    const shirt = SHIRT[act];
    const blink = Math.floor(t * 1.7) % 9 === 0;
    const cap = (hx: number, hy: number) => {
      if (!(s.unlocks & UNLOCK.graduation)) return;
      rect(hx - 2, hy - 2, 16, 2, "#202030");
      rect(hx + 1, hy - 5, 10, 3, "#202030");
      rect(hx + 12, hy - 2, 1, 6, "#ffd23c");
    };
    const head = (hx: number, hy: number, closed: boolean) => {
      rect(hx, hy, 12, 4, HAIR);
      rect(hx, hy + 4, 12, 8, SKIN);
      rect(hx, hy + 4, 2, 3, HAIR);
      rect(hx + 2, hy + 7, 2, closed ? 1 : 2, INK);
      rect(hx + 7, hy + 7, 2, closed ? 1 : 2, INK);
      rect(hx + 4, hy + 10, 4, 1, "#b8725a");
    };
    if (act === "sleep") {
      rect(x - 14, y - 6, 40, 6, "#4a5a8a");
      rect(x - 14, y - 10, 12, 4, "#e8e8f4");
      rect(x - 12, y - 14, 10, 8, SKIN);
      rect(x - 12, y - 14, 10, 3, HAIR);
      rect(x - 8, y - 9, 2, 1, INK);
      rect(x - 4, y - 9, 2, 1, INK);
      rect(x - 2, y - 11, 26, 7, shirt);
      rect(x - 2, y - 11, 26, 2, "#9aa8d8");
      return;
    }
    const bob = Math.sin(t * 2) * 0.6;
    const legsSit = () => {
      rect(x + 1, y - 20, 12, 4, PANTS);
      rect(x + 10, y - 16, 4, 14, PANTS);
      rect(x + 10, y - 2, 6, 2, SHOE);
    };
    const legsStand = () => {
      rect(x + 1, y - 20, 5, 18, PANTS);
      rect(x + 8, y - 20, 5, 18, PANTS);
      rect(x, y - 2, 6, 2, SHOE);
      rect(x + 8, y - 2, 6, 2, SHOE);
    };
    if (act === "coding") {
      rect(x - 18, y - 20, 42, 3, "#7a5a3a");
      rect(x - 16, y - 17, 3, 17, "#7a5a3a");
      rect(x + 19, y - 17, 3, 17, "#7a5a3a");
      const mac = s.unlocks & UNLOCK.macbook;
      rect(x - 16, y - 33, 14, 12, mac ? "#d8dce2" : "#454c58");
      rect(x - 15, y - 32, 12, 9, Math.floor(t * 3) % 2 ? "#6fa8ff" : "#4f8cf0");
      rect(x - 17, y - 22, 17, 2, mac ? "#c4c8ce" : "#30343c");
      if (mac) rect(x - 9, y - 36, 2, 2, "#ffffff");
      head(x + 2, y - 44 + bob, false);
      rect(x + 1, y - 32, 12, 12, shirt);
      rect(x - 3, y - 27 + (Math.floor(t * 8) % 2), 6, 3, SKIN);
      legsSit();
      cap(x + 2, y - 44 + bob);
    } else if (act === "reading") {
      rect(x - 14, y - 26, 20, 3, "#7a5a3a");
      head(x + 2, y - 46 + bob, false);
      rect(x + 1, y - 34, 12, 14, shirt);
      const page = Math.floor(t / 2.5) % 2;
      rect(x - 11, y - 33, 8, 10, "#f0e6c8");
      rect(x - 3, y - 33, 8, 10, page ? "#e6dcbc" : "#f0e6c8");
      rect(x - 3, y - 33, 1, 10, "#a08a60");
      rect(x - 3, y - 26, 5, 3, SKIN);
      legsSit();
      cap(x + 2, y - 46 + bob);
    } else if (act === "exercise") {
      const up = (Math.sin(t * 2.4) + 1) / 2;
      head(x + 1, y - 46, false);
      rect(x + 1, y - 34, 12, 14, shirt);
      legsStand();
      const hy = y - 36 - up * 12;
      rect(x - 3, hy + 4, 3, y - 34 - hy, SKIN);
      rect(x + 14, hy + 4, 3, y - 34 - hy, SKIN);
      for (const bx of [x - 8, x + 12]) {
        rect(bx, hy, 12, 3, "#2a2a30");
        rect(bx, hy - 2, 3, 7, "#2a2a30");
        rect(bx + 9, hy - 2, 3, 7, "#2a2a30");
      }
      cap(x + 1, y - 46);
    } else if (act === "reflect") {
      const r = 17 + Math.sin(t * 1.2) * 2;
      disc(x + 7, y - 26, r, "rgba(180,140,255,0.22)");
      rect(x - 8, y - 2, 30, 3, "#8a6fc8");
      head(x + 1, y - 40 + bob, true);
      rect(x + 1, y - 28, 12, 12, shirt);
      rect(x - 6, y - 8, 26, 6, PANTS);
      rect(x - 2, y - 20, 4, 8, SKIN);
      rect(x + 12, y - 20, 4, 8, SKIN);
      cap(x + 1, y - 40 + bob);
    } else {
      const wave = Math.floor(t / 7) % 3 === 0 && Math.floor(t * 4) % 2 === 0;
      head(x + 1, y - 46 + bob, blink);
      rect(x + 1, y - 34 + bob, 12, 14, shirt);
      rect(x - 2, y - 33 + bob, 3, 11, SKIN);
      if (wave) rect(x + 13, y - 42, 3, 10, SKIN);
      else rect(x + 13, y - 33 + bob, 3, 11, SKIN);
      legsStand();
      cap(x + 1, y - 46 + bob);
    }
  }
}
