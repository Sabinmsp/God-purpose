import * as Phaser from "phaser";
import { PILLAR_META } from "@/lib/shared/pillars";
import { localClock } from "@/lib/shared/time";
import type { GameState } from "@/lib/shared/types";
import { UNLOCKS_BY_KEY } from "@/lib/shared/unlocks";
import { ROOM, isoOrigin, project, unproject } from "../art/iso";
import { bridge } from "../bridge";
import type { Activity, Facing } from "../objects/Actor";
import type { InteractAction } from "../world/village";
import { WorldScene } from "./WorldScene";

interface Furniture {
  id: string;
  /** Texture key, or a function of state for items with upgrades. */
  tex: string | ((s: GameState) => string);
  /** Floor corner (u, v) in cells; for wall items, where along the wall it starts. */
  u: number;
  v: number;
  /** Footprint in cells. Blocks the player when `solid`. */
  du?: number;
  dv?: number;
  solid?: boolean;
  unlock?: string;
  flat?: boolean;
  /** Hangs on the right (v = 0) or left (u = 0) back wall, `z` pixels above the floor. */
  wall?: { side: "right" | "left"; z: number };
  /** Drawn behind a player standing on it (the bed). */
  sortBias?: number;
  decor?: boolean;
  label: string;
  activity?: Activity;
  panel?: "profile" | "achievements" | "financial";
  /** Where the player stands to use it. */
  at: { u: number; v: number };
  /** Where the character stands while using it. */
  use?: { u: number; v: number };
}

const FURNITURE: Furniture[] = [
  { id: "bed", tex: "iso-bed", u: 0.15, v: 0.3, du: 2, dv: 3.2, solid: true, sortBias: -40, label: "Bed", activity: "sleep", at: { u: 2.7, v: 2.0 }, use: { u: 1.15, v: 1.9 } },
  { id: "wardrobe", tex: "iso-wardrobe", u: 0.05, v: 3.8, du: 1, dv: 1.4, solid: true, label: "Wardrobe", panel: "profile", at: { u: 1.7, v: 4.5 } },
  { id: "bookshelf", tex: "iso-bookshelf", u: 2.5, v: 0.05, du: 1.8, dv: 0.7, solid: true, unlock: "bookshelf", label: "Bookshelf", activity: "read", at: { u: 3.4, v: 1.3 } },
  { id: "window", tex: "iso-window-day", u: 4.7, v: 0, wall: { side: "right", z: 20 }, label: "Window", at: { u: 5.5, v: 1.3 } },
  {
    id: "desk",
    tex: (s) => (has(s, "better_desk") ? "iso-desk-fancy" : has(s, "desk_lamp") ? "iso-desk-lamp" : "iso-desk-basic"),
    u: 6.5,
    v: 0.05,
    du: 2,
    dv: 1.2,
    solid: true,
    label: "Desk",
    activity: "work",
    at: { u: 7.5, v: 2.7 },
    use: { u: 7.55, v: 1.8 },
  },
  { id: "chair", tex: "iso-chair", u: 7.2, v: 1.45, decor: true, label: "Chair", at: { u: 7.55, v: 1.8 } },
  { id: "trophies", tex: (s) => `iso-trophies-${Math.min(10, s.achievements.length)}`, u: 0, v: 5.4, wall: { side: "left", z: 16 }, label: "Trophy Shelf", panel: "achievements", at: { u: 1.4, v: 6.3 } },
  { id: "rug", tex: "iso-rug", u: 3.4, v: 3.0, flat: true, unlock: "cozy_rug", label: "Cozy Rug", at: { u: 4.2, v: 5.9 } },
  { id: "cushion", tex: "iso-cushion", u: 4.55, v: 3.85, unlock: "meditation_cushion", label: "Meditation Cushion", activity: "meditate", at: { u: 5.0, v: 5.2 }, use: { u: 5.0, v: 4.3 } },
  { id: "plant", tex: "iso-plant", u: 0.2, v: 7.1, du: 0.6, dv: 0.6, solid: true, unlock: "house_plant", label: "House Plant", at: { u: 1.3, v: 6.9 } },
  { id: "bonsai", tex: "iso-bonsai", u: 1.0, v: 5.5, du: 0.8, dv: 0.8, solid: true, unlock: "bonsai", label: "Bonsai", at: { u: 2.2, v: 5.8 } },
  { id: "sofa", tex: "iso-sofa", u: 1.8, v: 6.6, du: 3, dv: 1.2, solid: true, unlock: "comfy_sofa", label: "Comfy Sofa", at: { u: 3.3, v: 6.1 } },
  { id: "piggy", tex: "iso-piggy-bank", u: 5.8, v: 7.0, du: 0.7, dv: 0.7, solid: true, unlock: "piggy_bank", label: "Piggy Bank", panel: "financial", at: { u: 6.2, v: 6.4 } },
  { id: "dumbbells", tex: "iso-dumbbells", u: 8.4, v: 3.2, du: 0.9, dv: 0.5, solid: true, unlock: "dumbbells", label: "Dumbbells", activity: "exercise", at: { u: 8.0, v: 4.0 }, use: { u: 8.9, v: 4.1 } },
  { id: "bench", tex: "iso-weight-bench", u: 7.0, v: 4.8, du: 2, dv: 1, solid: true, unlock: "weight_bench", label: "Weight Bench", activity: "exercise", at: { u: 7.6, v: 6.2 } },
  { id: "rack", tex: "iso-squat-rack", u: 8.3, v: 6.5, du: 1.4, dv: 1.2, solid: true, unlock: "squat_rack", label: "Squat Rack", activity: "exercise", at: { u: 7.7, v: 7.1 } },
];

const DOOR = { u: 8.7, z: 0, at: { u: 9.4, v: 0.95 } };
const SPAWN = { u: 8.4, v: 2.5 }; // just inside the door, within reach of the desk
const WALL_MARGIN = 0.45;
const BODY = 0.3;

function has(s: GameState, key: string) {
  const def = UNLOCKS_BY_KEY[key];
  return def ? s.stats.pillars[def.pillar].level >= def.level : false;
}

const baseKey = (f: Furniture) => (typeof f.tex === "string" ? f.tex : "iso-desk-basic");
const at = (p: { u: number; v: number }, z = 0) => project(p.u, p.v, z);

export class HomeScene extends WorldScene {
  readonly sceneName = "home" as const;
  protected viewSize = { w: 330, h: 236 };
  private items: Record<string, Phaser.GameObjects.Image> = {};
  private blocks: { u0: number; v0: number; u1: number; v1: number }[] = [];
  private from?: string;

  constructor() {
    super("home");
  }

  init(data: { from?: string }) {
    this.from = data?.from;
  }

  protected spawnPoint(): { x: number; y: number; facing: Facing } {
    const pos = bridge.state?.player.position;
    if (this.from !== "village" && pos?.scene === "home" && pos.x != null && pos.y != null) {
      return { x: pos.x, y: pos.y, facing: (pos.facing as Facing) ?? "up" };
    }
    return { ...at(SPAWN), facing: "left" };
  }

  protected buildWorld() {
    this.items = {};
    this.blocks = [];
    this.add.image(0, 0, "iso-room").setOrigin(0, 0).setDepth(-10);

    const door = this.add.image(0, 0, "iso-door");
    const doorOrigin = isoOrigin.get("iso-door");
    const dp = project(DOOR.u, 0, DOOR.z);
    door.setOrigin(doorOrigin?.x ?? 0, doorOrigin?.y ?? 1).setPosition(dp.x, dp.y).setDepth(-9);

    for (const f of FURNITURE) {
      const origin = isoOrigin.get(baseKey(f)) ?? { x: 0.5, y: 1 };
      const pos = f.wall ? (f.wall.side === "right" ? project(f.u, 0, f.wall.z) : project(0, f.v, f.wall.z)) : project(f.u, f.v);
      const img = this.add.image(pos.x, pos.y, baseKey(f)).setOrigin(origin.x, origin.y);
      if (f.wall) img.setDepth(-9);
      else if (f.flat) img.setDepth(-8);
      else {
        // Depth-sort by the middle of the footprint's floor position.
        const mid = project(f.u + (f.du ?? 0.7) / 2, f.v + (f.dv ?? 0.7) / 2);
        img.setDepth(mid.y + (f.sortBias ?? 0));
      }
      this.items[f.id] = img;
      if (f.solid && f.du && f.dv) this.blocks.push({ u0: f.u, v0: f.v, u1: f.u + f.du, v1: f.v + f.dv });
      if (f.decor) continue;
      const spot = at(f.at);
      this.interactables.push({
        id: f.id,
        x: spot.x,
        y: spot.y,
        r: f.wall ? 30 : 24,
        label: f.label,
        verb: f.panel ? "Open" : f.activity ? "Use" : "Look",
        action: { type: "talk", speaker: f.label, lines: [] },
        arrow: 40,
      });
    }
    const exit = at(DOOR.at);
    this.interactables.push({ id: "door", x: exit.x, y: exit.y, r: 22, label: "Village", verb: "Exit to", action: { type: "scene", scene: "village" }, arrow: 40 });
    return { width: ROOM.width, height: ROOM.height };
  }

  create() {
    super.create();
    const win = project(5.5, 0, 34);
    this.dayNight.addLight(win.x, win.y, 80, "glow-cool");
    const lamp = project(7.5, 0.7, 26);
    this.dayNight.addLight(lamp.x, lamp.y, 60, "glow-warm");
    this.cameras.main.fadeIn(250, 11, 16, 48);
  }

  protected fitZoom() {
    const { width, height } = this.scale;
    const zoom = Phaser.Math.Clamp(Math.floor(Math.min(width / 330, height / 236)), 2, 5);
    this.cameras.main.setZoom(zoom);
  }

  /** Keeps the player on the floor and out of the furniture (the room is collided in floor space). */
  private constrain() {
    const sprite = this.player.sprite;
    const p = unproject(sprite.x, sprite.y);
    let { u, v } = p;
    u = Phaser.Math.Clamp(u, WALL_MARGIN, ROOM.U - WALL_MARGIN);
    v = Phaser.Math.Clamp(v, WALL_MARGIN, ROOM.V - WALL_MARGIN);
    if (!this.player.activity) {
      for (const b of this.blocks) {
        const u0 = b.u0 - BODY;
        const u1 = b.u1 + BODY;
        const v0 = b.v0 - BODY;
        const v1 = b.v1 + BODY;
        if (u <= u0 || u >= u1 || v <= v0 || v >= v1) continue;
        const push = [u - u0, u1 - u, v - v0, v1 - v];
        const min = Math.min(...push);
        if (min === push[0]) u = u0;
        else if (min === push[1]) u = u1;
        else if (min === push[2]) v = v0;
        else v = v1;
      }
    }
    if (Math.abs(u - p.u) > 1e-4 || Math.abs(v - p.v) > 1e-4) {
      const to = project(u, v);
      sprite.setPosition(to.x, to.y);
    }
  }

  update(time: number, dt: number) {
    this.constrain();
    super.update(time, dt);
  }

  protected onState(state: GameState) {
    const night = this.dayNight ? this.dayNight.night > 0.5 : false;
    for (const f of FURNITURE) {
      const img = this.items[f.id];
      if (!img) continue;
      let tex = typeof f.tex === "string" ? f.tex : f.tex(state);
      if (f.id === "window") tex = night ? "iso-window-night" : "iso-window-day";
      const unlocked = !f.unlock || has(state, f.unlock);
      img.setTexture(unlocked || f.wall || f.decor ? tex : `${tex}-ghost`);
    }
  }

  protected runAction(action: InteractAction) {
    if (action.type !== "talk") return super.runAction(action);
    const state = bridge.state;
    const f = FURNITURE.find((x) => x.label === action.speaker);
    if (!state || !f) return;
    if (f.unlock && !has(state, f.unlock)) {
      const def = UNLOCKS_BY_KEY[f.unlock];
      bridge.emit("dialog", {
        speaker: f.label,
        lines: [`Not yet. Reach ${PILLAR_META[def.pillar].name} level ${def.level} to unlock the ${def.name}.`, def.description],
      });
      return;
    }
    if (f.panel) {
      bridge.emit("open-panel", f.panel);
      return;
    }
    if (f.activity) {
      if (f.use) {
        const to = at(f.use);
        this.player.sprite.setPosition(to.x, to.y);
      }
      this.player.doActivity(f.activity, f.activity === "sleep" ? 6000 : 3500);
      if (f.activity === "sleep") this.sleepZs();
      return;
    }
    if (f.id === "window") {
      const { hour } = localClock();
      bridge.emit("dialog", {
        speaker: "Window",
        lines: [hour >= 19 || hour < 6 ? "Stars over Darwin. A good night to rest and reflect." : "Sunlight over the village. A good day to win."],
      });
    }
  }

  private sleepZs() {
    const e = this.add.particles(this.player.x + 8, this.player.y - 26, "fx-z", {
      speedY: { min: -14, max: -8 },
      speedX: { min: 4, max: 10 },
      lifespan: 1800,
      frequency: 700,
      alpha: { start: 1, end: 0 },
      scale: { start: 0.6, end: 1.2 },
      tint: 0xc9e6ff,
    });
    e.setDepth(100000);
    this.time.delayedCall(6000, () => e.destroy());
  }
}
