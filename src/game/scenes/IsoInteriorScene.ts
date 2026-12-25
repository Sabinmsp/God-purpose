import * as Phaser from "phaser";
import { PILLAR_META } from "@/lib/shared/pillars";
import type { GameState } from "@/lib/shared/types";
import { ROOM_UPGRADES_BY_ID, upgradeDays } from "@/lib/shared/rooms";
import { UNLOCKS_BY_KEY } from "@/lib/shared/unlocks";
import { ROOM, isoOrigin, project, unproject } from "../art/iso";
import { bridge, type InteriorScene } from "../bridge";
import type { Facing } from "../objects/Actor";
import { Npc } from "../objects/Npc";
import { BODY, ROOMS, WALL_MARGIN, available, built, has, roomFree, type Furniture, type RoomConfig } from "../world/interiors";
import type { InteractAction } from "../world/village";
import { WorldScene, type TapArea } from "./WorldScene";


const at = (p: { u: number; v: number }, z = 0) => project(p.u, p.v, z);
const baseKey = (f: Furniture) => (typeof f.tex === "string" ? f.tex : "iso-desk-basic");

/**
 * An isometric room you can walk around: the home and the village's four
 * buildings. The player moves in screen space as everywhere else; the room is
 * collided in floor space so walls and furniture block along the room's own axes.
 */
export abstract class IsoInteriorScene extends WorldScene {
  protected viewSize = { w: 330, h: 236 };

  /** A phone shows most of the room, big enough to read; the camera follows the player for the rest. */
  protected baseZoom(width: number, height: number, phone: boolean) {
    return phone ? 1.5 : super.baseZoom(width, height, phone);
  }

  /** Only the village has a map; a room is small enough to see as it is. */
  protected toggleMap() {}

  private items: Record<string, Phaser.GameObjects.Image> = {};
  private blocks: { u0: number; v0: number; u1: number; v1: number }[] = [];
  private from?: string;
  abstract readonly sceneName: InteriorScene;

  protected get cfg(): RoomConfig {
    return ROOMS[this.sceneName];
  }

  init(data: { from?: string }) {
    this.from = data?.from;
  }

  protected spawnPoint(): { x: number; y: number; facing: Facing } {
    const pos = bridge.state?.player.position;
    if (!this.from && pos?.scene === this.sceneName && pos.x != null && pos.y != null) {
      return { x: pos.x, y: pos.y, facing: (pos.facing as Facing) ?? "up" };
    }
    return { ...at(this.cfg.spawn), facing: "left" };
  }

  protected buildWorld() {
    const cfg = this.cfg;
    this.items = {};
    this.blocks = [...(cfg.blocks ?? [])];
    this.add.image(0, 0, cfg.room).setOrigin(0, 0).setDepth(-10);

    const door = this.add.image(0, 0, "iso-door");
    this.door = door;
    const doorOrigin = isoOrigin.get("iso-door");
    const dp = project(cfg.door.u, 0, 0);
    door.setOrigin(doorOrigin?.x ?? 0, doorOrigin?.y ?? 1).setPosition(dp.x, dp.y).setDepth(-9);

    for (const f of cfg.furniture) {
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
        verb: f.activity ? "Use" : f.panel ? "Open" : "Look at",
        action: { type: "talk", speaker: f.label, lines: [] },
        arrow: 40,
      });
    }
    for (const n of cfg.npcs) {
      const p = at(n);
      this.npcs.push(new Npc(this, { id: n.id, look: n.id, name: n.name, x: p.x, y: p.y, wander: 0, activity: n.activity }));
      // The keeper in each room is that pillar's AI mentor: talking opens their dialog with "Ask … (AI)".
      this.interactables.push({ id: `npc-${n.id}`, x: p.x, y: p.y + 6, r: 26, label: n.name, verb: "Talk to", action: { type: "npc", npc: n.id }, arrow: 44 });
    }
    // The way out always leads back to the village, in front of this building.
    const exit = at(cfg.door.at);
    this.interactables.push({ id: "door", x: exit.x, y: exit.y, r: 22, label: "the village", verb: "Go out to", action: { type: "scene", scene: "village" }, arrow: 40 });
    return { width: ROOM.width, height: ROOM.height };
  }

  create() {
    super.create();
    for (const l of this.cfg.lights) {
      const p = project(l.u, l.v, l.z);
      this.dayNight.addLight(p.x, p.y, l.size, l.tex);
    }
    this.cameras.main.fadeIn(250, 11, 16, 48);
  }

  /** Rooms have narrow gaps between the furniture. */
  protected walkCell = 4;

  private door?: Phaser.GameObjects.Image;

  protected tapAreas(): TapArea[] {
    const areas: TapArea[] = this.door ? [{ id: "door", img: this.door, depth: this.door.depth }] : [];
    for (const f of this.cfg.furniture) {
      // A plain rug is floor to walk on, not a thing to use.
      if (f.decor || (f.flat && !f.panel && !f.activity)) continue;
      // The faint outline of something still to come doesn't catch taps meant for the floor.
      if (!bridge.state || !available(bridge.state, f)) continue;
      const img = this.items[f.id];
      areas.push({ id: f.id, img, depth: img.depth });
    }
    return areas;
  }

  /** The same floor and furniture limits as `constrain`, with a little room to spare. */
  protected canStand(x: number, y: number) {
    const { u, v } = unproject(x, y);
    return roomFree(this.blocks, u, v) && super.canStand(x, y);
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
    for (const f of this.cfg.furniture) {
      const img = this.items[f.id];
      if (!img) continue;
      const tex = typeof f.tex === "string" ? f.tex : f.tex(state, night);
      img.setTexture(available(state, f) || f.wall || f.decor ? tex : `${tex}-ghost`);
    }
  }

  protected runAction(action: InteractAction) {
    if (action.type !== "talk") return super.runAction(action);
    const state = bridge.state;
    const f = this.cfg.furniture.find((x) => x.label === action.speaker);
    if (!state || !f) return;
    if (f.unlock && !has(state, f.unlock)) {
      const def = UNLOCKS_BY_KEY[f.unlock];
      bridge.emit("dialog", {
        speaker: f.label,
        lines: [`Not yet. Reach ${PILLAR_META[def.pillar].name} level ${def.level} to unlock the ${def.name}.`, def.description],
      });
      return;
    }
    if (f.upgrade && !built(state, f.upgrade)) {
      const up = ROOM_UPGRADES_BY_ID[f.upgrade];
      const left = upgradeDays(up) - state.campaign.progress.pillarDays[up.pillar];
      bridge.emit("dialog", {
        speaker: up.name,
        lines: [
          `Not built yet. Win ${PILLAR_META[up.pillar].name} on ${left} more day${left === 1 ? "" : "s"} (${upgradeDays(up)} in all) and the ${up.name} appears here.`,
          up.description,
        ],
      });
      return;
    }
    // A station plays its activity and opens the screen where the real work is logged.
    if (f.panel && !f.activity) {
      bridge.emit("open-panel", f.panel);
      return;
    }
    if (f.activity) {
      if (f.panel) bridge.emit("open-panel", f.panel);
      if (f.use) {
        const to = at(f.use);
        this.player.sprite.setPosition(to.x, to.y);
      }
      this.player.doActivity(f.activity, f.activity === "sleep" ? 6000 : 3500);
      if (f.activity === "sleep") this.sleepZs();
      return;
    }
    const lines = typeof f.lines === "function" ? f.lines(state) : f.lines;
    if (lines) bridge.emit("dialog", { speaker: f.label, lines });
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
