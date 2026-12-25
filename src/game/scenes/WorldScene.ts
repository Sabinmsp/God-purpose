import * as Phaser from "phaser";
import { DECORATION_NAMES } from "@/lib/shared/campaign";
import { formatAud } from "@/lib/shared/money";
import { PILLAR_META, type Pillar } from "@/lib/shared/pillars";
import type { GameEvent, GameState } from "@/lib/shared/types";
import { UNLOCKS_BY_KEY, nextUnlocks } from "@/lib/shared/unlocks";
import { play } from "../audio";
import { bridge, type Dialog, type Focus, type SceneName } from "../bridge";
import { chooseZoom, clampUserZoom, frame, loadUserZoom, saveUserZoom } from "../camera";
import type { Activity, Facing } from "../objects/Actor";
import { Npc } from "../objects/Npc";
import { Player } from "../objects/Player";
import { DayNight } from "../systems/DayNight";
import { burst, coinShower, fireworks, floatText, levelUpFx, pillarColor } from "../systems/effects";
import type { InteractAction, Interactable } from "../world/village";
import { NEAR_ENOUGH, clearOf, findPath, type Point } from "../world/walk";

/** Below this canvas width the world is laid out for a phone: the world fills the screen, HUD above, thumbs below. */
export const COMPACT_WIDTH = 600;
/** Phone: pixels covered by the bar at the top and by the joystick and action button at the bottom. */
export const COMPACT_TOP = 76;
export const COMPACT_BOTTOM = 164;

const ACTIVITY_FOR: Record<Pillar, Activity> = {
  mental: "read",
  physical: "exercise",
  spiritual: "meditate",
  financial: "celebrate",
};

/** A finger that travels further (screen pixels) or rests longer (ms) than this is not a tap. */
const TAP_SLOP = 14;
const TAP_MS = 700;
/** Small things are easier to hit than they look, by this many world pixels. */
const TAP_PAD = 6;
/** A walk longer than this (world pixels) is run. */
const RUN_FROM = 70;

type Pixels = Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;

/** Something you can tap to walk up to and use; `id` is its interactable's. */
export interface TapArea {
  id: string;
  /** Hit on its visible pixels. */
  img?: Pixels;
  /** Hit anywhere in a box (signs, people). */
  box?: () => Phaser.Geom.Rectangle;
  depth: number;
}

/** Shared behaviour for every explorable scene (village, home). */
export abstract class WorldScene extends Phaser.Scene {
  protected player!: Player;
  protected npcs: Npc[] = [];
  protected interactables: Interactable[] = [];
  protected dayNight!: DayNight;
  protected solids!: Phaser.Physics.Arcade.StaticGroup;
  private focus: Interactable | null = null;
  private focusArrow!: Phaser.GameObjects.Image;
  private unsubscribers: (() => void)[] = [];
  abstract readonly sceneName: SceneName;

  protected abstract buildWorld(): { width: number; height: number };
  protected abstract spawnPoint(): { x: number; y: number; facing: Facing };
  protected onState(state: GameState): void {
    void state;
  }
  protected npcDialog(_npc: Npc, _state: GameState): Dialog | null {
    return null;
  }
  /** Something that moves and can be interacted with (e.g. a pet); used only when nothing else is in reach. */
  protected dynamicFocus(): Interactable | null {
    return null;
  }

  create() {
    this.npcs = [];
    this.interactables = [];
    this.solids = this.physics.add.staticGroup();
    const { width, height } = this.buildWorld();
    this.worldSize = { w: width, h: height };
    this.physics.world.setBounds(0, 0, width, height);

    const spawn = this.spawnPoint();
    this.player = new Player(this, spawn.x, spawn.y, spawn.facing, this.sceneName);
    this.physics.add.collider(this.player.sprite, this.solids);
    for (const npc of this.npcs) {
      this.physics.add.collider(npc.sprite, this.solids);
      this.physics.add.collider(this.player.sprite, npc.sprite);
    }

    const cam = this.cameras.main;
    cam.setBounds(0, 0, width, height);
    cam.startFollow(this.player.sprite, true, 0.15, 0.15);
    cam.setRoundPixels(true);
    this.userZoom = loadUserZoom();
    this.mapView = false;
    this.fitZoom();
    this.scale.on("resize", this.fitZoom, this);
    this.setupZoomInput();
    this.setupTapToWalk();

    this.dayNight = new DayNight(this);
    this.dayNight.onChange = (n) => this.player?.setNight(n);
    this.focusArrow = this.add.image(0, 0, "arrow").setDepth(150000).setVisible(false);

    const kb = this.input.keyboard!;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName ?? "";
      if (bridge.blocked || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
      const key = e.key.toLowerCase();
      // A button that has the focus answers Enter and Space itself.
      if (key === "e" || (tag !== "BUTTON" && (key === "enter" || key === " "))) this.interact();
      if (key === "q") bridge.emit("open-panel", "quests");
      if (key === "m" || (key === "escape" && this.mapView)) this.toggleMap();
    };
    kb.on("keydown", onKey);

    this.unsubscribers.push(
      bridge.on("state", (s) => this.applyState(s)),
      bridge.on("events", (ev) => this.playEvents(ev)),
      bridge.on("interact", () => this.interact()),
      bridge.on("toggle-map", () => this.toggleMap()),
      bridge.on("go", (to) => {
        this.player.savePosition();
        this.scene.start(to, { from: this.sceneName });
      }),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.teardown());
    // Closing the whole game (going to the Today list) destroys a scene without shutting it down first; without this
    // the old scene keeps listening and swallows the next "go".
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.unsubscribers.forEach((u) => u()));
    if (bridge.state) this.applyState(bridge.state);
    bridge.emit("scene", this.sceneName);
    bridge.emit("ready");
  }

  private teardown() {
    this.player?.savePosition();
    this.unsubscribers.forEach((u) => u());
    this.unsubscribers = [];
    this.scale.off("resize", this.fitZoom, this);
    this.dayNight?.destroy();
    bridge.emit("focus", null);
    bridge.emit("map-view", false);
  }

  /** World area (px) a desktop screen shows at the default zoom. */
  protected viewSize = { w: 340, h: 260 };

  /** The whole world in pixels. */
  protected worldSize = { w: 0, h: 0 };

  /** The player's own zoom (pinch or wheel), remembered on this device. */
  protected userZoom = 1;
  /** Showing the whole place at once. */
  protected mapView = false;

  /** Comfortable zoom before the player's own: big enough to see the characters clearly. */
  protected baseZoom(width: number, height: number, phone: boolean) {
    if (phone) return 2;
    return Math.max(2, Math.min(6, Math.floor(Math.min(width / this.viewSize.w, height / this.viewSize.h) * 2) / 2));
  }

  protected viewInsets() {
    const { width, height } = this.scale;
    const phone = width < COMPACT_WIDTH;
    return { width, height, phone, top: phone ? COMPACT_TOP : 0, bottom: phone ? COMPACT_BOTTOM : 0 };
  }

  protected fitZoom() {
    const v = this.viewInsets();
    const cam = this.cameras.main;
    const world = { w: this.worldSize.w || this.viewSize.w, h: this.worldSize.h || this.viewSize.h };
    // The canvas fills the screen; the bar and the controls float over the world's edges.
    cam.setViewport(0, 0, v.width, v.height);
    const zoom = chooseZoom(this.baseZoom(v.width, v.height - v.top - v.bottom, v.phone), this.userZoom, v, world, this.mapView);
    cam.setZoom(zoom);
    const f = frame(v, world, zoom);
    cam.setBounds(f.bounds.x, f.bounds.y, f.bounds.w, f.bounds.h);
    cam.setFollowOffset(0, f.followOffsetY);
    bridge.emit("map-view", this.mapView);
  }

  protected zoomBy(factor: number) {
    const before = this.cameras.main.zoom;
    if (this.mapView && factor > 1) {
      // Leaving the map returns to the player's normal zoom.
      this.mapView = false;
    } else {
      this.userZoom = clampUserZoom(this.userZoom * factor);
      saveUserZoom(this.userZoom);
    }
    this.fitZoom();
    // Zooming out past "whole world in view" means the map.
    if (factor < 1 && this.cameras.main.zoom === before && !this.mapView) this.toggleMap();
  }

  protected toggleMap() {
    this.mapView = !this.mapView;
    this.fitZoom();
  }

  /** Mouse wheel and two-finger pinch on the world. */
  private setupZoomInput() {
    this.input.addPointer(1);
    this.input.on("wheel", (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      if (bridge.blocked || dy === 0) return;
      this.zoomBy(dy > 0 ? 1 / 1.1 : 1.1);
    });
    let pinch: number | null = null;
    this.input.on("pointermove", () => {
      const a = this.input.pointer1;
      const b = this.input.pointer2;
      // Both fingers on the world itself (not one on the joystick).
      const canvas = this.game.canvas;
      if (!a?.isDown || !b?.isDown || a.downElement !== canvas || b.downElement !== canvas) {
        pinch = null;
        return;
      }
      const d = Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y);
      if (pinch && d > 0 && Math.abs(d / pinch - 1) > 0.04) {
        this.mapView = false;
        this.userZoom = clampUserZoom(this.userZoom * (d / pinch));
        saveUserZoom(this.userZoom);
        this.fitZoom();
        pinch = d;
      } else if (!pinch) pinch = d;
    });
    this.input.on("pointerup", () => (pinch = null));
  }

  protected addSolid(x: number, y: number, w: number, h: number) {
    const zone = this.add.zone(x, y, w, h);
    this.solids.add(zone);
    return zone;
  }

  private applyState(state: GameState) {
    this.player.applyState(state);
    this.onState(state);
  }

  // ── Tap to walk ───────────────────────────────────────────────────────
  private walk: { path: Point[]; to: Point; targetId?: string; tries: number; still: number; last: Point } | null = null;
  /** Size of a step when looking for a way, in world pixels. */
  protected walkCell = 8;
  private walkMark?: Phaser.GameObjects.Ellipse;

  /** Things in this scene that can be tapped, besides its people. */
  protected tapAreas(): TapArea[] {
    return [];
  }

  /** The thing with this id, where it is right now. */
  protected findInteractable(id: string): Interactable | null {
    const npc = this.npcs.find((n) => `npc:${n.spawn.id}` === id);
    if (npc) return { id, x: npc.x, y: npc.y, r: 26, label: npc.spawn.name, verb: "Talk to", action: { type: "npc", npc: npc.spawn.id } };
    return this.interactables.find((i) => i.id === id) ?? null;
  }

  /** Whether the character's feet fit here. */
  protected canStand(x: number, y: number): boolean {
    if (x < 8 || y < 8 || x > this.worldSize.w - 8 || y > this.worldSize.h - 2) return false;
    for (const s of this.solids.getChildren()) if (!clearOf(x, y, s.body as Phaser.Physics.Arcade.StaticBody)) return false;
    for (const n of this.npcs) if (!clearOf(x, y, n.sprite.body as Phaser.Physics.Arcade.Body)) return false;
    return true;
  }

  /** Tap the ground to walk there; tap a building, a person or a thing to walk up to it and use it. */
  private setupTapToWalk() {
    this.walk = null;
    this.walkMark = this.add.ellipse(0, 0, 18, 10).setStrokeStyle(2, 0xfff1b0, 0.95).setDepth(-4).setVisible(false);
    let down: { x: number; y: number; id: number; at: number } | null = null;
    this.input.on("pointerdown", (p: Phaser.Input.Pointer, over: unknown[]) => {
      // A second finger means a pinch, and what is tapped by itself (the robot) already answers.
      const fingers = [this.input.pointer1, this.input.pointer2].filter((f) => f?.isDown && f.downElement === this.game.canvas).length;
      down = fingers > 1 || over.length || bridge.blocked || p.downElement !== this.game.canvas || (p.button ?? 0) > 0 ? null : { x: p.x, y: p.y, id: p.id, at: p.downTime };
    });
    this.input.on("pointerup", (p: Phaser.Input.Pointer) => {
      const d = down;
      if (!d || d.id !== p.id) return;
      down = null;
      if (bridge.blocked || p.upTime - d.at > TAP_MS || Phaser.Math.Distance.Between(p.x, p.y, d.x, d.y) > TAP_SLOP) return;
      const at = this.cameras.main.getWorldPoint(p.x, p.y);
      const id = this.tapped(at.x, at.y);
      // On the map, a tap says where to go: back to the normal view, already on the way.
      if (this.mapView) this.toggleMap();
      this.walkTo(at, id);
    });
  }

  /** The front-most thing under the finger. */
  private tapped(x: number, y: number): string | undefined {
    const people = this.npcs.map((n): TapArea => ({ id: `npc:${n.spawn.id}`, box: () => new Phaser.Geom.Rectangle(n.x - 9, n.y - 32, 18, 34), depth: n.y }));
    const areas = [...this.tapAreas(), ...people].sort((a, b) => b.depth - a.depth);
    const exact = areas.find((a) => (a.box ? a.box().contains(x, y) : a.img!.visible && this.onPixel(a.img!, x, y)));
    if (exact) return exact.id;
    return areas.find((a) => {
      const b = a.box ? a.box() : a.img!.getBounds();
      return Math.min(b.width, b.height) <= 40 && Phaser.Geom.Rectangle.Inflate(Phaser.Geom.Rectangle.Clone(b), TAP_PAD, TAP_PAD).contains(x, y);
    })?.id;
  }

  private onPixel(img: Pixels, x: number, y: number) {
    const b = img.getBounds();
    if (!b.contains(x, y)) return false;
    const px = Math.floor((x - b.x) / img.scaleX);
    return (this.textures.getPixelAlpha(img.flipX ? img.width - 1 - px : px, Math.floor((y - b.y) / img.scaleY), img.texture.key, img.frame.name) ?? 255) > 20;
  }

  private walkTo(at: Point, targetId?: string, tries = 0) {
    const target = targetId ? this.findInteractable(targetId) : null;
    const to = target ? { x: target.x, y: target.y } : { x: at.x, y: at.y };
    const from = { x: this.player.x, y: this.player.y };
    const path = findPath({ width: this.worldSize.w, height: this.worldSize.h, cell: this.walkCell, free: (x, y) => this.canStand(x, y) }, from, to);
    this.walk = { path, to, targetId: target ? targetId : undefined, tries, still: 0, last: from };
    const end = target ? to : path.at(-1);
    if (tries || !end) return;
    this.walkMark?.setPosition(end.x, end.y).setVisible(true).setScale(1);
    if (this.walkMark && !this.player.reducedMotion) {
      this.tweens.killTweensOf(this.walkMark);
      this.walkMark.setScale(1.8);
      this.tweens.add({ targets: this.walkMark, scale: 1, duration: 260, ease: "Quad.easeOut" });
    }
  }

  private stopWalk() {
    this.walk = null;
    this.player.guide = null;
    this.walkMark?.setVisible(false);
  }

  /** Follows the path a tap made, and uses the tapped thing on arrival. */
  private stepWalk(dt: number) {
    const w = this.walk;
    if (!w) return;
    if (this.player.steering || bridge.blocked) return this.stopWalk();
    const here = { x: this.player.x, y: this.player.y };
    const gap = (p: Point) => Phaser.Math.Distance.Between(here.x, here.y, p.x, p.y);
    const target = w.targetId ? this.findInteractable(w.targetId) : null;
    if (target && gap(target) < target.r * 0.85) {
      this.stopWalk();
      this.runAction(target.action);
      return;
    }
    while (w.path.length && gap(w.path[0]) < 2.5) w.path.shift();
    if (gap(w.last) > 3) {
      w.last = here;
      w.still = 0;
    } else w.still += dt;
    const stuck = w.still > 600;
    if (!w.path.length || stuck) {
      // As near as anyone can get (a plant behind the sofa) is near enough.
      if (target && gap(target) < target.r * NEAR_ENOUGH && Phaser.Math.Distance.BetweenPoints(w.to, target) < 4 && !stuck) {
        this.stopWalk();
        return this.runAction(target.action);
      }
      // Someone stood in the way, or who you were walking to has moved on: look again, a few times at most.
      if ((stuck || target) && w.tries < 4) return this.walkTo(w.to, w.targetId, w.tries + 1);
      return this.stopWalk();
    }
    let left = gap(w.path[0]);
    for (let i = 1; i < w.path.length; i++) left += Phaser.Math.Distance.BetweenPoints(w.path[i - 1], w.path[i]);
    this.player.guide = { ...w.path[0], run: left > RUN_FROM || (this.player.guide?.run ?? false) };
  }

  update(time: number, dt: number) {
    this.stepWalk(dt);
    this.player.update(dt);
    let nearest: Interactable | null = null;
    let best = Infinity;
    for (const it of this.interactables) {
      const d = Phaser.Math.Distance.Between(this.player.x, this.player.y, it.x, it.y);
      if (d < it.r && d < best) {
        best = d;
        nearest = it;
      }
    }
    for (const npc of this.npcs) {
      const d = Phaser.Math.Distance.Between(this.player.x, this.player.y, npc.x, npc.y);
      const near = d < 26;
      npc.update(dt, near);
      if (near && d < best) {
        best = d;
        nearest = { id: `npc:${npc.spawn.id}`, x: npc.x, y: npc.y, r: 26, label: npc.spawn.name, verb: "Talk to", action: { type: "npc", npc: npc.spawn.id } };
      }
    }
    nearest ??= this.dynamicFocus();
    if (nearest?.id === this.focus?.id) {
      this.focus = nearest; // same thing, but it may have moved
    } else {
      this.focus = nearest;
      const f: Focus | null = nearest ? { id: nearest.id, label: nearest.label, verb: nearest.verb } : null;
      bridge.emit("focus", f);
    }
    if (this.focus) {
      const target = this.focus.action.type === "npc" ? this.npcs.find((n) => `npc:${n.spawn.id}` === this.focus!.id) : null;
      this.focusArrow
        .setVisible(true)
        .setPosition(target ? target.x : this.focus.x, this.arrowY() + Math.round(Math.sin(time / 160) * 1.5));
    } else {
      this.focusArrow.setVisible(false);
    }
  }

  private arrowY() {
    if (!this.focus) return 0;
    if (this.focus.action.type === "npc") {
      const n = this.npcs.find((x) => `npc:${x.spawn.id}` === this.focus!.id);
      return (n?.y ?? this.focus.y) - 38;
    }
    return this.focus.y - (this.focus.arrow ?? 34);
  }

  interact() {
    if (bridge.blocked || !this.focus) return;
    this.runAction(this.focus.action);
  }

  protected runAction(action: InteractAction) {
    const state = bridge.state;
    switch (action.type) {
      case "panel":
        play("open");
        bridge.emit("open-panel", action.panel);
        break;
      case "scene":
        play("door");
        this.player.savePosition();
        this.cameras.main.fadeOut(220, 11, 16, 48);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () =>
          this.scene.start(action.scene, { from: this.sceneName }),
        );
        break;
      case "talk":
        play("click");
        bridge.emit("dialog", { speaker: action.speaker, lines: action.lines });
        break;
      case "npc": {
        const npc = this.npcs.find((n) => n.spawn.id === action.npc);
        if (!npc || !state) return;
        npc.faceToward(this.player.x, this.player.y);
        const dialog = this.npcDialog(npc, state) ?? defaultNpcDialog(npc.spawn.id, npc.spawn.name, state);
        play("click");
        bridge.emit("dialog", dialog);
        break;
      }
    }
  }

  /** Visual feedback for real changes reported by the server. */
  private playEvents(events: GameEvent[]) {
    const reduced = this.player.reducedMotion;
    const { x, y } = this.player;
    let delay = 0;
    let levelled = false;
    for (const e of events) {
      switch (e.type) {
        case "action":
          this.player.doActivity(ACTIVITY_FOR[e.pillar], 2200);
          if (e.pillar === "financial") coinShower(this, x, y, reduced);
          break;
        case "xp":
          floatText(this, x, y - 34, `+${e.amount} ${PILLAR_META[e.pillar].name} XP`, pillarColor(e.pillar), delay);
          delay += 250;
          break;
        case "levelup":
          levelled = true;
          this.time.delayedCall(600, () => {
            levelUpFx(this, this.player.x, this.player.y, e.pillar === "overall" ? `Level ${e.level}!` : `${PILLAR_META[e.pillar].name} Lv ${e.level}!`, pillarColor(e.pillar), reduced);
            this.player.doActivity("levelup", 2600);
          });
          break;
        case "unlock":
          this.time.delayedCall(1400, () => {
            burst(this, this.player.x, this.player.y - 16, "fx-spark", [0xfff1b0, 0xffffff], 18, reduced);
            floatText(this, this.player.x, this.player.y - 46, `Unlocked: ${UNLOCKS_BY_KEY[e.key]?.name ?? e.key}`, 0xfff1b0);
          });
          break;
        case "achievement":
          burst(this, x, y - 16, "fx-spark", [0xf2c14e, 0xffffff], 10, reduced);
          break;
        case "pr":
          floatText(this, x, y - 52, `New PR! ${e.exercise} ${e.weightKg}kg`, 0xff9a4a, delay);
          delay += 250;
          break;
        case "cap":
          floatText(this, x, y - 52, "Daily cap reached", 0xc9ced8, delay);
          break;
        case "decoration":
          floatText(this, x, y - 52, `${DECORATION_NAMES[e.pillar]} grows`, pillarColor(e.pillar), delay + 400);
          // Winning a pillar for the day lands with a small jolt and a ring of sparks.
          this.time.delayedCall(delay + 300, () => {
            burst(this, this.player.x, this.player.y - 12, "fx-spark", [pillarColor(e.pillar), 0xffffff], 18, reduced);
            if (!reduced) this.cameras.main.shake(220, 0.0045);
          });
          delay += 250;
          break;
        case "stage":
          floatText(this, x, y - 64, `${e.name} unlocked`, pillarColor(e.pillar), delay + 900);
          break;
        case "fourwins":
          levelled = true;
          this.time.delayedCall(700, () => {
            fireworks(this, this.player.x, this.player.y, "Four Wins!", `Day ${e.day} complete`, reduced);
            this.player.doActivity("celebrate", 3200);
          });
          break;
        case "evolve":
          this.time.delayedCall(3200, () => {
            levelUpFx(this, this.player.x, this.player.y, `You are ${e.title}`, 0xf2c14e, reduced);
            this.player.doActivity("levelup", 2600);
          });
          break;
      }
    }
    if (!levelled && events.some((e) => e.type === "xp")) this.time.delayedCall(2300, () => this.player.activity || this.player.doActivity("celebrate", 1500));
  }
}

/** NPC lines are built only from stored data — never invented progress. */
export function defaultNpcDialog(id: string, name: string, s: GameState): Dialog {
  const lvl = (p: Pillar) => s.stats.pillars[p].level;
  const next = (p: Pillar) => nextUnlocks({ mental: lvl("mental"), physical: lvl("physical"), spiritual: lvl("spiritual"), financial: lvl("financial") }).find((u) => u.pillar === p);
  const nextLine = (p: Pillar) => {
    const n = next(p);
    return n ? `Reach ${PILLAR_META[p].name} level ${n.level} to unlock the ${n.name}.` : `You've unlocked everything in this pillar. Legendary.`;
  };
  switch (id) {
    case "guide":
      return {
        speaker: name,
        lines: [`Welcome, ${s.player.name}. I only speak from what you've actually logged.`, "Ask me anything about your four pillars."],
        action: { label: "Ask The Guide", panel: "guide" },
      };
    case "librarian":
      return {
        speaker: name,
        lines: [`Mental level ${lvl("mental")} · ${s.today.xpToday.mental} Mental XP earned today.`, nextLine("mental")],
        action: { label: "Enter Mind Temple", panel: "mental" },
        ask: { label: "Ask Iris (AI)", mentor: "iris" },
      };
    case "coach": {
      const b = s.body;
      const lines = [
        b.workoutsTotal
          ? `This week: ${b.workoutsThisWeek} workout${b.workoutsThisWeek === 1 ? "" : "s"} logged. ${b.workoutsTotal} all-time.`
          : "No workouts logged yet. Log your first session inside the Arena!",
      ];
      if (s.today.rest.physical || s.today.rest.all) lines.push("Rest day today — recovery builds strength too.");
      else lines.push(nextLine("physical"));
      return { speaker: name, lines, action: { label: "Enter Strength Arena", panel: "physical" }, ask: { label: "Ask Rafa (AI)", mentor: "rafa" } };
    }
    case "keeper":
      return {
        speaker: name,
        lines: [
          `Spiritual level ${lvl("spiritual")}. Your streak: ${s.stats.streak.current} day${s.stats.streak.current === 1 ? "" : "s"}.`,
          "Rest days never break a streak here. Breathe.",
        ],
        action: { label: "Enter Sanctuary", panel: "spiritual" },
        ask: { label: "Ask Hana (AI)", mentor: "hana" },
      };
    case "banker": {
      const t = s.savings.goals.find((g) => g.key === "tuition");
      const c = s.savings.goals.find((g) => g.key === "car");
      return {
        speaker: name,
        lines: [
          t ? `Tuition Vault: ${Math.floor(t.progress * 100)}% — ${formatAud(t.balanceCents)} of ${formatAud(t.targetCents, { whole: true })}.` : "",
          c ? `Car Vault: ${Math.floor(c.progress * 100)}% — ${formatAud(c.balanceCents)} of ${formatAud(c.targetCents, { whole: true })}.` : "",
          "Only balances you record count here.",
        ].filter(Boolean),
        action: { label: "Enter the Bank", panel: "financial" },
        ask: { label: "Ask Otto (AI)", mentor: "otto" },
      };
    }
    default:
      return { speaker: name, lines: ["Hello!"] };
  }
}
