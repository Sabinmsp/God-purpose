import * as Phaser from "phaser";
import type { GameState } from "@/lib/shared/types";
import { ROOM, isoOrigin, project } from "../art/iso";
import { bridge, INTERIOR_SCENES, type InteriorScene } from "../bridge";
import { Npc } from "../objects/Npc";
import { ROOMS, available, type Furniture } from "../world/interiors";
import { COMPACT_TOP, COMPACT_WIDTH } from "./WorldScene";

const NAMES: Record<InteriorScene, string> = {
  home: "Home",
  temple: "Mind Temple",
  arena: "Strength Arena",
  sanctuary: "Spirit Sanctuary",
  bank: "Wealth Bank",
};

const GAP = 12;
const CELL_W = ROOM.width + GAP;
const CELL_H = ROOM.height + GAP + 14;
/** Room slots in reading order; the last slot is the way to the village. */
const SLOTS = [...INTERIOR_SCENES, "village"] as const;
/** On a phone only the status strip sits under the rooms (there is no joystick here). */
const BOTTOM = 76;
/** A finger that moves further than this is scrolling, not tapping a room. */
const DRAG = 8;

const baseKey = (f: Furniture) => (typeof f.tex === "string" ? f.tex : "iso-desk-basic");

/**
 * All of the isometric rooms side by side on one screen, for phones. It is a
 * look-at-everything view: tap a room to walk into it, or the last tile to go
 * out to the village.
 */
export class RoomsScene extends Phaser.Scene {
  private items: { room: InteriorScene; f: Furniture; img: Phaser.GameObjects.Image }[] = [];
  private unsubscribers: (() => void)[] = [];
  /** One room per row on a phone, so each is big enough to see; two side by side on a wide screen. */
  private cols = 2;
  private dragged = false;
  /** The room a finger went down on. Taps on the HUD above the canvas never press a room. */
  private pressed: string | null = null;
  private leaving = false;

  constructor() {
    super("rooms");
  }

  create() {
    this.items = [];
    this.leaving = false;
    this.pressed = null;
    this.cols = this.scale.width < COMPACT_WIDTH ? 1 : 2;
    SLOTS.forEach((slot, i) => {
      const ox = (i % this.cols) * CELL_W;
      const oy = Math.floor(i / this.cols) * CELL_H + 14;
      if (slot === "village") this.villageTile(ox, oy);
      else this.buildRoom(slot, ox, oy);
    });

    const cam = this.cameras.main;
    cam.setRoundPixels(true);
    this.fitView();
    // Start at the first room, just under the HUD.
    cam.setScroll(0, -1e6);
    this.setupDragScroll();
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
      .on("pointerdown", (p: Phaser.Input.Pointer) => (this.pressed = this.onCanvas(p) ? room : null))
      .on("pointerup", () => this.pressed === room && !this.dragged && this.leave(room));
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
      .on("pointerdown", (p: Phaser.Input.Pointer) => (this.pressed = this.onCanvas(p) ? "village" : null))
      .on("pointerup", () => this.pressed === "village" && !this.dragged && this.leave("village"));
  }

  private leave(to: InteriorScene | "village" | "rooms") {
    if (to === "rooms" || this.leaving) return;
    this.leaving = true;
    this.cameras.main.fadeOut(220, 11, 16, 48);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.start(to, { from: "rooms" }));
  }

  /** Furniture follows what the player has unlocked, exactly as in the rooms themselves. */
  private applyState(state: GameState) {
    const night = state.now.hour < 6 || state.now.hour >= 18;
    for (const { f, img } of this.items) {
      const tex = typeof f.tex === "string" ? f.tex : f.tex(state, night);
      img.setTexture(available(state, f) || f.wall || f.decor ? tex : `${tex}-ghost`);
    }
  }

  private worldSize() {
    return { w: this.cols * CELL_W - GAP, h: Math.ceil(SLOTS.length / this.cols) * CELL_H };
  }

  private fitView() {
    const { width, height } = this.scale;
    const cam = this.cameras.main;
    const world = this.worldSize();
    const phone = width < COMPACT_WIDTH;
    const top = phone ? COMPACT_TOP : 0;
    const bottom = phone ? BOTTOM : 0;
    cam.setViewport(0, 0, width, height);
    // A phone fills its width with one room and scrolls down through the rest.
    const zoom = phone ? Math.floor(((width - 16) / world.w) * 100) / 100 : Math.floor(Math.min(width / world.w, height / world.h) * 100) / 100;
    cam.setZoom(zoom);
    const vw = width / zoom;
    const t = top / zoom;
    const b = bottom / zoom;
    const vh = height / zoom;
    const fits = world.h <= vh - t - b;
    cam.setBounds(-(vw - world.w) / 2, fits ? -(t + (vh - t - b - world.h) / 2) : -t, vw, fits ? vh : world.h + t + b);
  }

  /** Phaser also hears presses on the HTML buttons over the canvas; only presses on the world itself count. */
  private onCanvas(p: Phaser.Input.Pointer) {
    return p.downElement === this.game.canvas;
  }

  /** Swipe up and down to look through the rooms. */
  private setupDragScroll() {
    let start: { y: number; scroll: number } | null = null;
    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      // A press on the HUD above the canvas doesn't scroll the rooms.
      start = this.onCanvas(p) ? { y: p.y, scroll: this.cameras.main.scrollY } : null;
      this.dragged = false;
    });
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (!start || !p.isDown) return;
      const dy = p.y - start.y;
      if (Math.abs(dy) > DRAG) this.dragged = true;
      if (this.dragged) this.cameras.main.setScroll(this.cameras.main.scrollX, start.scroll - dy / this.cameras.main.zoom);
    });
    this.input.on("wheel", (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      const cam = this.cameras.main;
      cam.setScroll(cam.scrollX, cam.scrollY + dy / cam.zoom);
    });
    // Let the room's own pointerup see whether this was a drag first.
    this.input.on("pointerup", () =>
      this.time.delayedCall(0, () => {
        start = null;
        this.pressed = null;
      }),
    );
  }
}
