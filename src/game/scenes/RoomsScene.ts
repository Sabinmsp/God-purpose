import * as Phaser from "phaser";
import type { GameState } from "@/lib/shared/types";
import { ROOM, THEMES, isoOrigin, project } from "../art/iso";
import { play } from "../audio";
import { bridge, type InteriorScene } from "../bridge";
import { Npc } from "../objects/Npc";
import { ROOMS, available, type Furniture } from "../world/interiors";
import { TOWER_FLOORS, TOWER_NAMES, floorStatus, type TowerFloor } from "../world/tower";
import { COMPACT_TOP, COMPACT_WIDTH } from "./WorldScene";


/** Each floor sits right on the one below, so the rooms read as one building. */
const STEP = 204;
/** Space between two towers on a wide screen. */
const GAP = 48;
const CELL_W = ROOM.width + GAP;
/** The elevator runs up the right-hand side of every floor. */
const SHAFT = { x: ROOM.ox + ROOM.U * 16 + 3, w: 11 };
/** Where a floor's lift door is: level with the room's right-hand floor corner. */
const STOP_Y = ROOM.oy + ROOM.U * 8;
const LOBBY_NEON = 0xf2c14e;
/** On a phone the floor buttons and status strip sit under the rooms. */
const BOTTOM = 128;
/** A finger that moves further than this is scrolling, not tapping a room. */
const DRAG = 8;

const baseKey = (f: Furniture) => (typeof f.tex === "string" ? f.tex : "iso-desk-basic");
const hex = (c: string) => parseInt(c.slice(1, 7), 16);
const neonOf = (floor: TowerFloor) => (floor === "village" ? LOBBY_NEON : hex(THEMES[floor].neon));

/**
 * The Four Wins Tower: every isometric room stacked into one lit-up building,
 * floors joined by a glass elevator. Swipe to look around, use the floor
 * buttons to ride the lift, and tap a room (or its button again) to walk in.
 * The lobby at the bottom leads out to the village.
 */
export class RoomsScene extends Phaser.Scene {
  private items: { room: InteriorScene; f: Furniture; img: Phaser.GameObjects.Image }[] = [];
  private signs: Partial<Record<TowerFloor, { status: Phaser.GameObjects.BitmapText; mark: Phaser.GameObjects.Image; frame: Phaser.GameObjects.Graphics; draw: (on?: boolean) => void }>> = {};
  private origins = {} as Record<TowerFloor, { x: number; y: number }>;
  private cars: Phaser.GameObjects.Container[] = [];
  private unsubscribers: (() => void)[] = [];
  /** One tall tower on a phone; three short ones side by side on a wide screen. */
  private cols = 1;
  private dragged = false;
  /** The floor a finger went down on. Taps on the HUD above the canvas never press a room. */
  private pressed: string | null = null;
  private leaving = false;
  private focused: TowerFloor | null = null;
  private riding = false;

  constructor() {
    super("rooms");
  }

  create() {
    this.items = [];
    this.signs = {};
    this.cars = [];
    this.leaving = false;
    this.pressed = null;
    this.focused = null;
    this.riding = false;
    this.cols = this.scale.width < COMPACT_WIDTH ? 1 : 3;
    const rowsPerCol = Math.ceil(TOWER_FLOORS.length / this.cols);
    this.cameras.main.setBackgroundColor("#070a1f");
    this.backdrop();
    TOWER_FLOORS.forEach((floor, i) => {
      const col = Math.floor(i / rowsPerCol);
      const row = i % rowsPerCol;
      const o = { x: col * CELL_W, y: row * STEP + 30 };
      this.origins[floor] = o;
      if (floor === "village") this.lobby(o.x, o.y);
      else this.buildRoom(floor, o.x, o.y);
      this.sign(floor, o.x, o.y, floor === "village" ? "G" : String(TOWER_FLOORS.length - 1 - i));
    });
    for (let c = 0; c < this.cols; c++) this.shaft(c, rowsPerCol);

    const cam = this.cameras.main;
    cam.setRoundPixels(true);
    this.fitView();
    // Start at the top floor, just under the HUD.
    cam.setScroll(0, -1e6);
    this.setupDragScroll();
    this.scale.on("resize", this.fitView, this);
    cam.fadeIn(250, 7, 10, 31);

    this.unsubscribers.push(
      bridge.on("state", (s) => this.applyState(s)),
      bridge.on("go", (to) => this.leave(to)),
      bridge.on("rooms-goto", (floor) => this.ride(floor)),
    );
    // As in WorldScene: a destroyed game never sends SHUTDOWN.
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.unsubscribers.forEach((u) => u()));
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

  update() {
    if (!this.riding) this.setFocus(this.floorInView());
  }

  // ── Building ───────────────────────────────────────────────

  /** Night sky with drifting stars and a far-off skyline, behind the tower. */
  private backdrop() {
    const w = this.worldSize();
    const reduced = this.reduced();
    const r = new Phaser.Math.RandomDataGenerator(["four-wins-tower"]);
    for (let i = 0; i < 140; i++) {
      const star = this.add
        .rectangle(r.between(-160, w.w + 160), r.between(-200, w.h + 200), 1, 1, r.pick([0xffffff, 0xbfd4ff, 0xfff1b0]), r.realInRange(0.3, 0.9))
        .setScrollFactor(0.4)
        .setDepth(-2000);
      if (!reduced && i % 3 === 0) this.tweens.add({ targets: star, alpha: 0.1, duration: r.between(900, 2400), yoyo: true, repeat: -1, delay: r.between(0, 2000) });
    }
    // Distant towers with lit windows on both sides, for a city at night.
    const city = this.add.graphics().setScrollFactor(0.6).setDepth(-1900);
    for (let x = -220; x < w.w + 220; x += r.between(26, 44)) {
      const bw = r.between(18, 34);
      const bh = r.between(120, 420);
      const base = w.h + 60;
      city.fillStyle(0x0d1233, 1).fillRect(x, base - bh, bw, bh);
      for (let wy = base - bh + 8; wy < base - 6; wy += 9)
        for (let wx = x + 4; wx < x + bw - 4; wx += 6) if (r.frac() < 0.22) city.fillStyle(r.pick([0x5ff0e0, 0xf2c14e, 0x8f7cf0]), 0.55).fillRect(wx, wy, 2, 3);
    }
  }

  private buildRoom(room: InteriorScene, ox: number, oy: number) {
    const cfg = ROOMS[room];
    const put = (key: string, x: number, y: number, depth: number, origin = { x: 0.5, y: 1 }) =>
      this.add.image(ox + x, oy + y, key).setOrigin(origin.x, origin.y).setDepth(oy + depth);

    // A soft coloured glow behind the room, like light spilling out of a cutaway.
    const glow = this.add.graphics().setDepth(oy - 20);
    glow.fillStyle(neonOf(room), 0.07).fillEllipse(ox + ROOM.ox, oy + ROOM.oy + 50, ROOM.width + 40, 210);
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
    this.tapZone(room, ox, oy);
  }

  /** The ground floor: a glowing pad that takes you out to the village. */
  private lobby(ox: number, oy: number) {
    const { U, V } = ROOM;
    const c = (u: number, v: number) => {
      const p = project(u, v);
      return new Phaser.Math.Vector2(ox + p.x, oy + p.y);
    };
    const g = this.add.graphics().setDepth(oy - 10);
    const floor = [c(0, 0), c(U, 0), c(U, V), c(0, V)];
    g.fillStyle(0x10163a, 1).fillPoints(floor, true);
    // A faint grid on the lobby floor.
    g.lineStyle(1, 0x2a3470, 0.7);
    for (let u = 1; u < U; u++) g.lineBetween(c(u, 0).x, c(u, 0).y, c(u, V).x, c(u, V).y);
    for (let v = 1; v < V; v++) g.lineBetween(c(0, v).x, c(0, v).y, c(U, v).x, c(U, v).y);
    g.lineStyle(2, LOBBY_NEON, 0.9).strokePoints(floor, true);
    // The portal: rings that pulse on the middle of the floor.
    const mid = c(U / 2, V / 2);
    const ring = (s: number, a: number) => this.add.ellipse(mid.x, mid.y, 120 * s, 60 * s).setStrokeStyle(2, 0x5ff0e0, a).setDepth(oy + 50);
    const rings = [ring(1, 0.9), ring(0.7, 0.7), ring(0.4, 0.5)];
    if (!this.reduced()) rings.forEach((r, i) => this.tweens.add({ targets: r, scale: 1.12, alpha: 0.25, duration: 1100, yoyo: true, repeat: -1, delay: i * 250 }));
    this.add
      .bitmapText(mid.x, mid.y - 36, "pixel", "VILLAGE")
      .setOrigin(0.5)
      .setScale(2)
      .setTint(0xfff1b0)
      .setDepth(oy + 60);
    this.add
      .bitmapText(mid.x, mid.y - 18, "pixel", "TAP TO GO OUT")
      .setOrigin(0.5)
      .setTint(0x5ff0e0)
      .setDepth(oy + 60);
    this.tapZone("village", ox, oy);
  }

  /** A holographic sign over each floor: number, name and how today is going there. */
  private sign(floor: TowerFloor, ox: number, oy: number, level: string) {
    const neon = neonOf(floor);
    const name = floor === "village" ? "LOBBY" : TOWER_NAMES[floor].toUpperCase();
    const x = ox + 8;
    const y = oy + 4;
    const H = 40;
    const frame = this.add.graphics().setDepth(oy + 2000);
    this.add.bitmapText(x + 12, y + H / 2 + 1, "pixel", level).setOrigin(0.5).setScale(2).setTint(0x070a1f).setDepth(oy + 2001);
    const title = this.add.bitmapText(x + 28, y + 5, "pixel", name).setScale(2).setTint(neon).setDepth(oy + 2001);
    const mark = this.add.image(x + 28, y + 30, "mark-quest").setOrigin(0, 0.5).setScale(0.5).setDepth(oy + 2001).setVisible(false);
    const status = this.add.bitmapText(x + 28, y + 26, "pixel", "").setTint(0xc9ced8).setDepth(oy + 2001);
    let on = false;
    const draw = (focus = on) => {
      on = focus;
      const w = Math.max(title.width, status.x - x - 28 + status.width) + 36;
      frame.clear();
      frame.fillStyle(0x070a1f, 0.85).fillRoundedRect(x, y, w, H, 4);
      frame.lineStyle(on ? 2 : 1, neon, on ? 1 : 0.55).strokeRoundedRect(x, y, w, H, 4);
      frame.fillStyle(neon, 1).fillRoundedRect(x + 3, y + 3, 18, H - 6, 3);
    };
    draw(false);
    this.signs[floor] = { status, mark, frame, draw };
  }

  /** The glass lift up the side of a tower, with a door light on every floor. */
  private shaft(col: number, rows: number) {
    const x = col * CELL_W + SHAFT.x;
    const top = 30 + ROOM.oy + ROOM.U * 8 - ROOM.wallH;
    const bottom = 30 + (rows - 1) * STEP + STOP_Y + 6;
    const g = this.add.graphics().setDepth(-500);
    g.fillStyle(0x5ff0e0, 0.08).fillRect(x, top, SHAFT.w, bottom - top);
    g.lineStyle(1, 0x5ff0e0, 0.7).lineBetween(x, top, x, bottom).lineBetween(x + SHAFT.w, top, x + SHAFT.w, bottom);
    for (let r = 0; r < rows; r++) {
      const y = 30 + r * STEP + STOP_Y;
      g.fillStyle(0x5ff0e0, 0.9).fillRect(x - 3, y - 1, 3, 2);
    }
    // A pulse of light travelling down the shaft every few seconds.
    if (!this.reduced()) {
      const pulse = this.add.rectangle(x + SHAFT.w / 2, top, 3, 10, 0xbffcf4, 0.9).setDepth(-499);
      this.tweens.add({ targets: pulse, y: bottom, duration: 2600, repeat: -1, repeatDelay: 900, ease: "Sine.easeIn" });
    }
    const car = this.add.container(x + SHAFT.w / 2, top + 30).setDepth(-498);
    car.add([this.add.rectangle(0, 0, SHAFT.w - 2, 16, 0x1a2350).setStrokeStyle(1, 0xfff1b0), this.add.rectangle(0, -4, SHAFT.w - 5, 4, 0xfff1b0, 0.9)]);
    this.cars[col] = car;
  }

  private tapZone(floor: TowerFloor, ox: number, oy: number) {
    this.add
      .zone(ox, oy, ROOM.width, STEP)
      .setOrigin(0, 0)
      .setInteractive({ useHandCursor: true })
      .on("pointerdown", (p: Phaser.Input.Pointer) => (this.pressed = this.onCanvas(p) ? floor : null))
      .on("pointerup", () => this.pressed === floor && !this.dragged && this.leave(floor));
  }

  // ── Riding the lift ────────────────────────────────────────

  /** The floor nearest the middle of the visible band. */
  private floorInView(): TowerFloor {
    const cam = this.cameras.main;
    const { top, bottom } = this.insets();
    const cy = cam.midPoint.y + (top - bottom) / 2 / cam.zoom;
    const cx = cam.midPoint.x;
    let best: TowerFloor = TOWER_FLOORS[0];
    let dist = Infinity;
    for (const f of TOWER_FLOORS) {
      const o = this.origins[f];
      const d = Math.abs(o.y + STEP / 2 + 20 - cy) + (this.cols > 1 ? Math.abs(o.x + ROOM.width / 2 - cx) : 0);
      if (d < dist) {
        dist = d;
        best = f;
      }
    }
    return best;
  }

  private setFocus(floor: TowerFloor) {
    if (floor === this.focused) return;
    if (this.focused) this.signs[this.focused]?.draw(false);
    this.focused = floor;
    this.signs[floor]?.draw(true);
    const col = Math.floor(TOWER_FLOORS.indexOf(floor) / Math.ceil(TOWER_FLOORS.length / this.cols));
    const car = this.cars[col];
    const y = this.origins[floor].y + STOP_Y - 8;
    if (car) {
      this.tweens.killTweensOf(car);
      if (this.reduced()) car.y = y;
      else this.tweens.add({ targets: car, y, duration: 380, ease: "Sine.easeInOut" });
    }
    bridge.emit("rooms-focus", floor);
  }

  /** Glide the view to a floor (the floor buttons). */
  private ride(floor: TowerFloor) {
    const o = this.origins[floor];
    if (!o) return;
    const cam = this.cameras.main;
    const { top, bottom } = this.insets();
    const y = o.y + STEP / 2 + 20 - (top - bottom) / 2 / cam.zoom;
    const x = this.cols > 1 ? o.x + ROOM.width / 2 : cam.midPoint.x;
    play("whoosh");
    this.riding = true;
    this.setFocus(floor);
    cam.pan(x, y, this.reduced() ? 0 : 520, "Sine.easeInOut", true, (_c: unknown, progress: number) => {
      if (progress >= 1) this.riding = false;
    });
  }

  private leave(to: InteriorScene | "village" | "rooms") {
    if (to === "rooms" || this.leaving) return;
    this.leaving = true;
    play("door");
    this.cameras.main.fadeOut(220, 7, 10, 31);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.start(to, { from: "rooms" }));
  }

  // ── State ──────────────────────────────────────────────────

  /** Furniture follows what the player has unlocked, and each sign shows today's record for its floor. */
  private applyState(state: GameState) {
    const night = state.now.hour < 6 || state.now.hour >= 18;
    for (const { f, img } of this.items) {
      const tex = typeof f.tex === "string" ? f.tex : f.tex(state, night);
      img.setTexture(available(state, f) || f.wall || f.decor ? tex : `${tex}-ghost`);
    }
    for (const floor of TOWER_FLOORS) {
      const sign = this.signs[floor];
      if (!sign) continue;
      const { text, mark } = floorStatus(state, floor);
      sign.status.setText(text);
      sign.mark.setVisible(Boolean(mark));
      if (mark) {
        sign.mark.setTexture(`mark-${mark}`);
        sign.status.setX(sign.mark.x + 15);
      } else sign.status.setX(sign.mark.x);
      sign.draw();
    }
  }

  // ── View ───────────────────────────────────────────────────

  private reduced() {
    const s = bridge.state;
    return Boolean(s?.player.settings.reducedMotion) || (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true);
  }

  private insets() {
    const phone = this.scale.width < COMPACT_WIDTH;
    // A wide screen keeps its status cards and the floor buttons above the towers.
    return { phone, top: phone ? COMPACT_TOP : 196, bottom: phone ? BOTTOM : 100 };
  }

  private worldSize() {
    const rows = Math.ceil(TOWER_FLOORS.length / this.cols);
    return { w: this.cols * CELL_W - GAP, h: (rows - 1) * STEP + ROOM.height + 40 };
  }

  private fitView() {
    const { width, height } = this.scale;
    const cam = this.cameras.main;
    const world = this.worldSize();
    const { phone, top, bottom } = this.insets();
    cam.setViewport(0, 0, width, height);
    // A phone fills its width with the tower and scrolls up and down it.
    const zoom = phone ? Math.floor(((width - 12) / world.w) * 100) / 100 : Math.floor(Math.min((width - 24) / world.w, (height - top - bottom) / world.h, 2) * 100) / 100;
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

  /** Swipe up and down to look through the tower. */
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
      if (this.dragged) {
        this.riding = false;
        this.cameras.main.setScroll(this.cameras.main.scrollX, start.scroll - dy / this.cameras.main.zoom);
      }
    });
    this.input.on("wheel", (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      const cam = this.cameras.main;
      this.riding = false;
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
