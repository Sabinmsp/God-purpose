import * as Phaser from "phaser";
import type { GameState } from "@/lib/shared/types";
import { ROOM, isoOrigin, project } from "../art/iso";
import { bridge, INTERIOR_SCENES, type InteriorScene } from "../bridge";
import { Npc } from "../objects/Npc";
import { ROOMS, has, type Furniture } from "../world/interiors";
import { COMPACT_TOP, COMPACT_WIDTH } from "./WorldScene";

const NAMES: Record<InteriorScene, string> = {
  home: "Home",
  temple: "Mind Temple",
  arena: "Strength Arena",
  sanctuary: "Spirit Sanctuary",
  bank: "Wealth Bank",
};

const COLS = 2;
const GAP = 12;
const CELL_W = ROOM.width + GAP;
const CELL_H = ROOM.height + GAP + 14;
/** Room slots in reading order; the last slot is the way to the village. */
const SLOTS = [...INTERIOR_SCENES, "village"] as const;
const ROWS = Math.ceil(SLOTS.length / COLS);
/** On a phone only the status strip sits under the rooms (there is no joystick here). */
const BOTTOM = 130;

const baseKey = (f: Furniture) => (typeof f.tex === "string" ? f.tex : "iso-desk-basic");

/**
 * All of the isometric rooms side by side on one screen, for phones. It is a
 * look-at-everything view: tap a room to walk into it, or the last tile to go
 * out to the village.
 */
export class RoomsScene extends Phaser.Scene {
  private items: { room: InteriorScene; f: Furniture; img: Phaser.GameObjects.Image }[] = [];
  private unsubscribers: (() => void)[] = [];

  constructor() {
    super("rooms");
  }

  create() {
    this.items = [];
    SLOTS.forEach((slot, i) => {
      const ox = (i % COLS) * CELL_W;
      const oy = Math.floor(i / COLS) * CELL_H + 14;
      if (slot === "village") this.villageTile(ox, oy);
      else this.buildRoom(slot, ox, oy);
    });

    const cam = this.cameras.main;
    cam.setBounds(0, 0, COLS * CELL_W - GAP, ROWS * CELL_H);
    cam.setRoundPixels(true);
    this.fitView();
    this.scale.on("resize", this.fitView, this);
    this.cameras.main.fadeIn(250, 11, 16, 48);

    this.unsubscribers.push(
      bridge.on("state", (s) => this.applyState(s)),
      bridge.on("go", (to) => this.leave(to)),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off("resize", this.fitView, this);
      this.unsubscribers.forEach((u) => u());
      this.unsubscribers = [];
    });
    if (bridge.state) this.applyState(bridge.state);
    bridge.emit("scene", "rooms");
    bridge.emit("focus", null);
    bridge.emit("ready");
  }

  private buildRoom(room: InteriorScene, ox: number, oy: number) {
    const cfg = ROOMS[room];
    const put = (key: string, x: number, y: number, depth: number, origin = { x: 0.5, y: 1 }) =>
      this.add.image(ox + x, oy + y, key).setOrigin(origin.x, origin.y).setDepth(oy + depth);

    put(cfg.room, 0, 0, -10, { x: 0, y: 0 });
    const doorAt = project(cfg.door.u, 0, 0);
    put("iso-door", doorAt.x, doorAt.y, -9, isoOrigin.get("iso-door") ?? { x: 0, y: 1 });

    for (const f of cfg.furniture) {
      const origin = isoOrigin.get(baseKey(f)) ?? { x: 0.5, y: 1 };
      const pos = f.wall ? (f.wall.side === "right" ? project(f.u, 0, f.wall.z) : project(0, f.v, f.wall.z)) : project(f.u, f.v);
      const mid = project(f.u + (f.du ?? 0.7) / 2, f.v + (f.dv ?? 0.7) / 2);
      const depth = f.wall ? -9 : f.flat ? -8 : mid.y + (f.sortBias ?? 0);
      this.items.push({ room, f, img: put(baseKey(f), pos.x, pos.y, depth, origin) });
    }
    for (const n of cfg.npcs) {
      const p = project(n.u, n.v);
      const npc = new Npc(this, { id: n.id, look: n.id, name: n.name, x: ox + p.x, y: oy + p.y, wander: 0, activity: n.activity });
      npc.sprite.setDepth(oy + p.y);
      npc.shadow.setDepth(oy + p.y - 1);
    }

    this.add
      .text(ox + 6, oy + 4, NAMES[room], { fontFamily: "monospace", fontSize: "16px", color: "#f3e6c0", stroke: "#04061a", strokeThickness: 4 })
      .setDepth(oy + 1000);
    this.add
      .zone(ox, oy, ROOM.width, ROOM.height)
      .setOrigin(0, 0)
      .setInteractive({ useHandCursor: true })
      .on("pointerup", () => this.leave(room));
  }

  private villageTile(ox: number, oy: number) {
    const w = ROOM.width;
    const h = ROOM.height;
    this.add.rectangle(ox, oy, w, h, 0x16204a).setOrigin(0, 0).setStrokeStyle(3, 0xf0c04a).setDepth(oy - 10);
    this.add
      .text(ox + w / 2, oy + h / 2, "Village\nTap to go out ▶", { fontFamily: "monospace", fontSize: "20px", color: "#f3e6c0", align: "center", lineSpacing: 8 })
      .setOrigin(0.5)
      .setDepth(oy + 1000);
    this.add
      .zone(ox, oy, w, h)
      .setOrigin(0, 0)
      .setInteractive({ useHandCursor: true })
      .on("pointerup", () => this.leave("village"));
  }

  private leave(to: InteriorScene | "village" | "rooms") {
    if (to === "rooms") return;
    this.cameras.main.fadeOut(220, 11, 16, 48);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.start(to, { from: "rooms" }));
  }

  /** Furniture follows what the player has unlocked, exactly as in the rooms themselves. */
  private applyState(state: GameState) {
    const night = state.now.hour < 6 || state.now.hour >= 18;
    for (const { f, img } of this.items) {
      const tex = typeof f.tex === "string" ? f.tex : f.tex(state, night);
      const unlocked = !f.unlock || has(state, f.unlock);
      img.setTexture(unlocked || f.wall || f.decor ? tex : `${tex}-ghost`);
    }
  }

  private fitView() {
    const { width, height } = this.scale;
    const cam = this.cameras.main;
    const worldW = COLS * CELL_W - GAP;
    const worldH = ROWS * CELL_H;
    const top = width < COMPACT_WIDTH ? COMPACT_TOP : 0;
    const bottom = width < COMPACT_WIDTH ? BOTTOM : 0;
    const h = Math.max(120, height - top - bottom);
    cam.setViewport(0, top, width, h);
    cam.setZoom(Math.floor(Math.min(width / worldW, h / worldH) * 100) / 100);
  }
}
