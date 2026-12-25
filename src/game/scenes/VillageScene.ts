import * as Phaser from "phaser";
import { questMarker, type QuestMarker } from "@/lib/shared/markers";
import type { WeeklyBoss } from "@/lib/shared/boss";
import { STAGE_NAMES } from "@/lib/shared/campaign";
import { carStage } from "@/lib/shared/money";
import { PILLARS, PILLAR_META, type Pillar } from "@/lib/shared/pillars";
import type { GameState } from "@/lib/shared/types";
import { STAGE_TOP } from "../art/evolution";
import { buildingKey, decorationKey } from "../art/registry";
import { T, TILE } from "../art/tiles";
import { play } from "../audio";
import { bridge } from "../bridge";
import type { Facing } from "../objects/Actor";
import { Critter, type CritterSpec } from "../objects/Critter";
import { Npc } from "../objects/Npc";
import { VillageBoss } from "../objects/Boss";
import { hasPackSprite, showEmote } from "../packSprites";
import { burst, coinShower, floatText, pillarColor } from "../systems/effects";
import { CHEST_SPOT, chestLines, chestOpened, chestStatus, markChestOpened } from "../world/chest";
import { PILLAR_BUILDING, worldStages } from "../world/growth";
import { BOSS_OFFSET, SPOTS, buildVillage, type InteractAction, type Interactable } from "../world/village";
import { WorldScene, type TapArea } from "./WorldScene";

/** Village animals (sprites from the asset pack). They live on open grass, away from doors. */
const CRITTERS: CritterSpec[] = [
  { id: "cat", tex: "na-cat", name: "Miso the cat", x: 704, y: 206, roam: 22, speed: 22, pet: true },
  { id: "dog", tex: "na-dog", name: "Kuma the dog", x: 540, y: 410, roam: 48, speed: 30, pet: true, loyal: true },
  { id: "hen-a", tex: "na-chicken-white", name: "Hen", x: 636, y: 628, roam: 30, speed: 16, skittish: true },
  { id: "hen-b", tex: "na-chicken-brown", name: "Hen", x: 652, y: 648, roam: 30, speed: 16, skittish: true },
  { id: "hen-c", tex: "na-chicken-black", name: "Hen", x: 620, y: 652, roam: 30, speed: 16, skittish: true },
  { id: "frog", tex: "na-frog", name: "Frog", x: 152, y: 664, roam: 9, speed: 34, skittish: true, hops: true },
];

/** Things on the plaza that can be tapped, by sprite. */
const TAP_PROPS: Record<string, string> = { fountain: "fountain", "quest-board": "board", signpost: "signpost" };

/** Open water of the pond, in world pixels (clear of the shore and the waterfall). */
const POND = { x0: 62, x1: 136, y0: 630, y1: 682 };

/** How large (in screen pixels per sign pixel) the name signs are on the map. */
const SIGN_ON_MAP = 1.25;

const LIGHT_TEX = { warm: "glow-warm", cool: "glow-cool", purple: "glow-purple", pink: "glow-pink" } as const;

export class VillageScene extends WorldScene {
  readonly sceneName = "village" as const;
  private buildings: Record<string, Phaser.GameObjects.Image> = {};
  private layer!: Phaser.Tilemaps.TilemapLayer;
  private from?: string;
  private petals?: Phaser.GameObjects.Particles.ParticleEmitter;
  /** Quest markers over the pillar buildings, and which one each shows. */
  private markers: Partial<Record<Pillar, Phaser.GameObjects.Image>> = {};
  private shownMarks: Partial<Record<Pillar, QuestMarker | null>> = {};

  constructor() {
    super("village");
  }

  init(data: { from?: string }) {
    this.from = data?.from;
  }

  protected spawnPoint(): { x: number; y: number; facing: Facing } {
    const pos = bridge.state?.player.position;
    if (this.from === "home") return { x: SPOTS.spawn.x, y: SPOTS.spawn.y + 4, facing: "down" };
    // Stepping out of a pillar building puts you on the path in front of its door.
    if (this.from === "temple" || this.from === "arena" || this.from === "sanctuary" || this.from === "bank") {
      return { x: SPOTS[this.from].x, y: SPOTS[this.from].y + 42, facing: "down" };
    }
    if (pos && pos.scene === "village" && pos.x != null && pos.y != null) {
      return { x: pos.x, y: pos.y, facing: (pos.facing as Facing) ?? "down" };
    }
    return { x: SPOTS.spawn.x, y: SPOTS.spawn.y, facing: "down" };
  }

  protected buildWorld() {
    const v = buildVillage();
    const map = this.make.tilemap({ data: v.ground, tileWidth: TILE, tileHeight: TILE });
    const tiles = map.addTilesetImage("tiles", "tiles", TILE, TILE, 0, 0)!;
    this.layer = map.createLayer(0, tiles, 0, 0)!.setDepth(-10);

    // Animated water: swap tiles every half second.
    let phase = false;
    this.time.addEvent({
      delay: 600,
      loop: true,
      callback: () => {
        phase = !phase;
        this.layer.replaceByIndex(phase ? T.WATER_A : T.WATER_B, phase ? T.WATER_B : T.WATER_A);
        this.layer.replaceByIndex(phase ? T.SHORE_A : T.SHORE_B, phase ? T.SHORE_B : T.SHORE_A);
      },
    });

    this.tapProps = [];
    for (const p of v.props) {
      const obj = p.anim ? this.add.sprite(p.x, p.y, p.anim).play(p.anim) : this.add.image(p.x, p.y, p.key);
      obj.setOrigin(0.5, 1).setDepth(p.flat ? -5 : p.y);
      if (p.key === "ai-bot") this.setupAiCompanion(obj);
      const id = TAP_PROPS[p.key];
      if (id) this.tapProps.push({ id, img: obj, depth: p.y });
    }
    for (const c of v.colliders) this.addSolid(c.x, c.y, c.w, c.h);

    this.buildings.home = this.add.image(SPOTS.home.x, SPOTS.home.y, "home").setOrigin(0.5, 1).setDepth(SPOTS.home.y);
    for (const p of PILLARS) {
      const spot = SPOTS[PILLAR_BUILDING[p]];
      this.buildings[p] = this.add.image(spot.x, spot.y, buildingKey(p, 0)).setOrigin(0.5, 1).setDepth(spot.y);
    }
    this.decorSlots = v.decorSlots as Record<Pillar, { x: number; y: number }[]>;
    this.lanternSlots = v.lanternSlots;
    this.decorations = { mental: [], physical: [], spiritual: [], financial: [] };
    this.lanterns = [];
    this.stageAuras = {};
    this.shownStages = {};
    this.boss = undefined;
    this.bossSolid = undefined;
    this.shownBoss = null;
    this.live = false;
    this.plates = {};
    this.signs = [];
    const roof = (img: Phaser.GameObjects.Image, headroom: number) => img.y - (img.height - headroom) * 0.66;
    this.makePlate(SPOTS.home.x, roof(this.buildings.home, 0), "Home", null, 0xf2c14e);
    for (const p of PILLARS) {
      const b = this.buildings[p];
      this.plates[p] = this.makePlate(b.x, roof(b, STAGE_TOP), STAGE_NAMES[p][0], PILLAR_META[p].name, pillarColor(p));
      this.markers[p] = this.add.image(Math.round(b.x), Math.round(roof(b, STAGE_TOP)) - 3, "mark-quest").setOrigin(0.5, 1).setDepth(200011).setVisible(false);
    }
    this.shownMarks = {};
    // Short, so all of it fits beside the home on a phone.
    this.makePlate(SPOTS.ai.x, SPOTS.ai.y - 57, "AI", null, 0x5ff0e0);
    this.aiSign = this.signs.at(-1);
    this.buildings.vault = this.add.image(SPOTS.vault.x, SPOTS.vault.y, "vault-0").setOrigin(0.5, 1).setDepth(SPOTS.vault.y);
    this.buildings.garage = this.add.image(SPOTS.garage.x, SPOTS.garage.y, "garage-0").setOrigin(0.5, 1).setDepth(SPOTS.garage.y);

    this.interactables = v.interact;
    for (const spawn of v.npcs) this.npcs.push(new Npc(this, spawn));
    this.addVillageLife();

    this.ambient();
    // Lights are added after DayNight exists (see create override).
    this.pendingLights = v.lights;
    return { width: v.width, height: v.height };
  }

  private critters: Critter[] = [];
  private chest?: Phaser.GameObjects.Sprite;
  private chestReady = false;

  /** Animals, pond life and the daily chest. Each piece is skipped if its sprite isn't installed. */
  private addVillageLife() {
    this.critters = [];
    for (const spec of CRITTERS) {
      if (!hasPackSprite(this, spec.tex)) continue;
      const c = new Critter(this, spec);
      this.physics.add.collider(c.sprite, this.solids);
      this.critters.push(c);
    }

    // Fish glide under the surface of the pond.
    ["na-fish-red", "na-fish-yellow", "na-fish-red"].forEach((tex, i) => {
      if (!hasPackSprite(this, tex)) return;
      const y = POND.y0 + 8 + i * 18;
      const fish = this.add.sprite(i % 2 ? POND.x1 : POND.x0, y, tex, 0).setDepth(-6).setAlpha(0.75).setFlipX(i % 2 === 1);
      this.tweens.add({
        targets: fish,
        x: i % 2 ? POND.x0 : POND.x1,
        duration: 5200 + i * 1400,
        ease: "Sine.easeInOut",
        yoyo: true,
        repeat: -1,
        hold: 500,
        repeatDelay: 500,
        onYoyo: () => fish.toggleFlipX(),
        onRepeat: () => fish.toggleFlipX(),
      });
      this.tweens.add({ targets: fish, y: y + 4, duration: 1700 + i * 300, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    });
    if (hasPackSprite(this, "na-ripple")) {
      this.time.addEvent({
        delay: 1500,
        loop: true,
        callback: () => {
          const ripple = this.add.sprite(Phaser.Math.Between(POND.x0, POND.x1), Phaser.Math.Between(POND.y0, POND.y1), "na-ripple").setDepth(-7).setAlpha(0.8);
          ripple.play("na-ripple").once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => ripple.destroy());
        },
      });
    }

    this.chest = undefined;
    this.chestReady = false;
    if (hasPackSprite(this, "na-chest")) {
      this.chest = this.add.sprite(CHEST_SPOT.x, CHEST_SPOT.y, "na-chest", 0).setOrigin(0.5, 1).setDepth(CHEST_SPOT.y);
      this.addSolid(CHEST_SPOT.x, CHEST_SPOT.y - 4, 14, 8);
      this.interactables.push({ id: "chest", x: CHEST_SPOT.x, y: CHEST_SPOT.y + 4, r: 20, label: "Daily Chest", verb: "Open", action: { type: "chest" }, arrow: 26 });
      // A chest that can be opened asks for attention.
      this.time.addEvent({
        delay: 2600,
        loop: true,
        callback: () => {
          if (!this.chestReady || !this.chest) return;
          showEmote(this, this.chest, "star", 18, 900);
          this.tweens.add({ targets: this.chest, y: CHEST_SPOT.y - 2, duration: 110, yoyo: true, repeat: 1 });
        },
      });
    }
  }

  /** The chest is shut until today's four pillars are won, and stays open once opened that day. */
  private syncChest(state: GameState) {
    if (!this.chest) return;
    const c = chestStatus(state);
    const opened = c.unlocked && chestOpened(state.player.name, c.date);
    this.chest.setFrame(opened ? 1 : 0);
    this.chestReady = c.unlocked && !opened;
  }

  private openChest() {
    const state = bridge.state;
    if (!state || !this.chest) return;
    const c = chestStatus(state);
    const opened = chestOpened(state.player.name, c.date);
    if (c.unlocked && !opened) {
      markChestOpened(state.player.name, c.date);
      this.syncChest(state);
      const reduced = state.player.settings.reducedMotion;
      play("fanfare");
      coinShower(this, CHEST_SPOT.x, CHEST_SPOT.y, reduced);
      burst(this, CHEST_SPOT.x, CHEST_SPOT.y - 10, "fx-spark", [0xf2c14e, 0xfff1b0, 0xffffff], 22, reduced);
      floatText(this, CHEST_SPOT.x, CHEST_SPOT.y - 30, "Four Wins chest opened!", 0xf2c14e);
    } else {
      play(c.unlocked ? "click" : "error");
      if (!c.unlocked) this.tweens.add({ targets: this.chest, x: CHEST_SPOT.x + 1, duration: 45, yoyo: true, repeat: 3 });
    }
    bridge.emit("dialog", { speaker: "Daily Chest", lines: chestLines(c, opened) });
  }

  private petFocus = (c: Critter): Interactable => ({ id: `pet:${c.spec.id}`, x: c.x, y: c.y, r: 24, label: c.spec.name, verb: "Pet", action: { type: "pet", id: c.spec.id }, arrow: 26 });

  protected dynamicFocus(): Interactable | null {
    const c = this.critters.find((x) => x.spec.pet && Phaser.Math.Distance.Between(this.player.x, this.player.y, x.x, x.y) <= 24);
    return c ? this.petFocus(c) : null;
  }

  protected findInteractable(id: string) {
    const pet = this.critters.find((c) => `pet:${c.spec.id}` === id);
    return pet ? this.petFocus(pet) : super.findInteractable(id);
  }

  private tapProps: TapArea[] = [];

  protected tapAreas(): TapArea[] {
    const areas: TapArea[] = [...this.tapProps];
    const doorOf = (key: string) => PILLAR_BUILDING[key as Pillar] ?? key;
    for (const [key, img] of Object.entries(this.buildings)) areas.push({ id: doorOf(key), img, depth: img.depth });
    // The name signs lead to the same doors (on the map they are the easiest thing to hit).
    ["home", ...PILLARS, "ai"].forEach((key, i) => {
      const sign = this.signs[i];
      if (sign?.visible) areas.push({ id: doorOf(key), box: () => sign.getBounds(), depth: sign.depth });
    });
    for (const c of this.critters) if (c.spec.pet) areas.push({ id: `pet:${c.spec.id}`, img: c.sprite, depth: c.y });
    if (this.chest) areas.push({ id: "chest", img: this.chest, depth: CHEST_SPOT.y });
    const boss = this.boss;
    if (boss) areas.push({ id: "boss", box: () => new Phaser.Geom.Rectangle(boss.x - 14, boss.y - 36, 28, 38), depth: boss.y });
    return areas;
  }

  protected runAction(action: InteractAction) {
    if (action.type === "chest") return this.openChest();
    if (action.type === "boss") return this.faceBoss();
    if (action.type === "pet") {
      if (this.critters.find((c) => c.spec.id === action.id)?.pet()) play("pet");
      return;
    }
    super.runAction(action);
  }

  update(time: number, dt: number) {
    super.update(time, dt);
    for (const c of this.critters) c.update(dt, this.player);
  }

  private pendingLights: { x: number; y: number; size: number; color: keyof typeof LIGHT_TEX }[] = [];

  create() {
    super.create();
    for (const l of this.pendingLights) this.dayNight.addLight(l.x, l.y, l.size, LIGHT_TEX[l.color]);
    // Warm house and temple windows at night.
    for (const [x, y] of [[490, 200], [530, 200], [240, 200], [176, 200], [208, 520], [232, 520]]) this.dayNight.addLight(x, y, 36, "glow-warm");
    this.cameras.main.fadeIn(250, 11, 16, 48);
  }

  private plates: Partial<Record<Pillar, (title: string) => void>> = {};
  private signs: Phaser.GameObjects.Container[] = [];
  private aiSign?: Phaser.GameObjects.Container;
  private signScale = 1;

  /** On the map the village is small, so its name signs and marks are drawn bigger to stay readable. */
  protected fitZoom() {
    super.fitZoom();
    this.signScale = this.mapView ? Math.max(1, SIGN_ON_MAP / this.cameras.main.zoom) : 1;
    for (const sign of [...this.signs, ...Object.values(this.markers)]) sign.setScale(this.signScale);
    // The robot stands right beside the home; when the signs are enlarged, only one of the two fits.
    this.aiSign?.setVisible(this.signScale === 1);
  }

  /**
   * Name sign floating over a place. It sits above the night overlay so it
   * stays readable after dark. Returns a setter for the title.
   */
  private makePlate(x: number, top: number, title: string, sub: string | null, accent: number) {
    const bg = this.add.graphics();
    const head = this.add.bitmapText(0, 4, "pixel", "").setOrigin(0.5, 0).setLetterSpacing(-1).setTint(0xfff1b0);
    const tail = sub ? this.add.bitmapText(0, 13, "pixel", sub.toUpperCase()).setOrigin(0.5, 0).setLetterSpacing(-1).setTint(accent) : null;
    const h = sub ? 26 : 17;
    const set = (text: string) => {
      head.setText(text.toUpperCase());
      const w = Math.ceil(Math.max(head.width, tail?.width ?? 0) / 2) * 2 + 10;
      bg.clear()
        .fillStyle(0x04061a, 1)
        .fillRoundedRect(-w / 2 - 1, -1, w + 2, h + 3, 3)
        .fillStyle(0x0b1030, 0.94)
        .fillRoundedRect(-w / 2, 0, w, h, 2)
        .lineStyle(1, accent, 0.85)
        .strokeRoundedRect(-w / 2 + 1.5, 1.5, w - 3, h - 3, 2);
    };
    set(title);
    this.signs.push(this.add.container(Math.round(x), Math.round(top), tail ? [bg, head, tail] : [bg, head]).setDepth(200010));
    return set;
  }

  /** Four Wins AI: click/tap opens the chat; a bobbing bubble shows it can talk. */
  private setupAiCompanion(bot: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite) {
    bot.setInteractive({ useHandCursor: true, pixelPerfect: false });
    bot.on("pointerdown", () => {
      if (bridge.blocked) return;
      play("open");
      bridge.emit("open-panel", "ai");
    });
    const bubble = this.add.image(bot.x + 9, bot.y - 34, "chat-bubble").setDepth(bot.y + 1);
    this.tweens.add({ targets: bubble, y: bubble.y - 3, yoyo: true, repeat: -1, duration: 700, ease: "Sine.easeInOut" });
    bubble.setInteractive({ useHandCursor: true }).on("pointerdown", () => !bridge.blocked && bridge.emit("open-panel", "ai"));
  }

  private ambient() {
    // Chimney smoke
    this.add
      .particles(SPOTS.home.x + 20, SPOTS.home.y - 70, "fx-dot", {
        speedY: { min: -14, max: -8 },
        speedX: { min: -3, max: 6 },
        lifespan: 2600,
        frequency: 450,
        scale: { start: 1.5, end: 3 },
        alpha: { start: 0.45, end: 0 },
        tint: 0xd9d4cc,
      })
      .setDepth(5000);
    // Butterflies over the meadow and around the plaza
    for (const [x, y, tint] of [[180, 320, 0xf7a8c4], [600, 470, 0xfff1b0], [300, 700, 0xb49be8], [760, 360, 0x8fd3ff]] as const) {
      const b = this.add.image(x, y, "fx-petal").setTint(tint).setDepth(9000);
      this.tweens.add({ targets: b, x: x + Phaser.Math.Between(-40, 40), y: y + Phaser.Math.Between(-24, 24), duration: 2600, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      this.tweens.add({ targets: b, scaleX: 0.3, duration: 140, yoyo: true, repeat: -1 });
    }
    // Falling blossom around the sanctuary
    this.petals = this.add
      .particles(0, 0, "fx-petal", {
        x: { min: 60, max: 360 },
        y: 420,
        speedY: { min: 10, max: 22 },
        speedX: { min: -8, max: 12 },
        lifespan: 9000,
        frequency: 700,
        rotate: { min: 0, max: 360 },
        tint: [0xf7a8c4, 0xffd6e6],
        alpha: { start: 0.9, end: 0.2 },
      })
      .setDepth(9001);
  }

  // ── Real-life growth ──────────────────────────────────────────────────
  private decorSlots!: Record<Pillar, { x: number; y: number }[]>;
  private lanternSlots: { x: number; y: number }[] = [];
  private decorations!: Record<Pillar, Phaser.GameObjects.Image[]>;
  private lanterns: { img: Phaser.GameObjects.Image; light: Phaser.GameObjects.Image }[] = [];
  private stageAuras: Partial<Record<Pillar, Phaser.GameObjects.Particles.ParticleEmitter>> = {};
  private shownStages: Partial<Record<Pillar, number>> = {};
  /** False while applying the first state: growth that already existed appears without fanfare. */
  private live = false;

  /** Pops a new world object into place so the change is noticeable. */
  private grow(obj: Phaser.GameObjects.Image) {
    if (!this.live || this.player?.reducedMotion) return;
    obj.setScale(0);
    this.tweens.add({ targets: obj, scale: 1, duration: 520, ease: "Back.easeOut" });
    burst(this, obj.x, obj.y - 6, "fx-spark", [0xfff1b0, 0xffffff], 10);
  }

  private syncGrowth(state: GameState) {
    const progress = state.campaign.progress;
    const stages = worldStages(state);

    for (const p of PILLARS) {
      const building = this.buildings[p];
      const stage = stages[p];
      if (this.shownStages[p] !== stage) {
        const upgraded = this.live && this.shownStages[p] !== undefined && stage > this.shownStages[p]!;
        building.setTexture(buildingKey(p, stage));
        this.shownStages[p] = stage;
        this.plates[p]?.(STAGE_NAMES[p][stage]);
        // The button at the door uses the name on the sign, so you can tell it is the same place.
        const door = this.interactables.find((i) => i.id === PILLAR_BUILDING[p]);
        if (door) door.label = STAGE_NAMES[p][stage];
        if (upgraded) this.celebrateBuilding(p, building);
        this.stageAuras[p]?.destroy();
        delete this.stageAuras[p];
        if (stage >= 4) {
          this.stageAuras[p] = this.add
            .particles(building.x, building.y - building.height * 0.55, stage >= 5 ? "fx-spark" : "fx-dot", {
              emitZone: { type: "random", source: new Phaser.Geom.Rectangle(-50, -40, 100, 70) } as never,
              speedY: { min: -14, max: -4 },
              lifespan: 1800,
              frequency: stage >= 5 ? 160 : 360,
              scale: { start: 1, end: 0 },
              alpha: { start: 0.9, end: 0 },
              tint: [pillarColor(p), 0xfff1b0],
              blendMode: Phaser.BlendModes.ADD,
            })
            .setDepth(building.depth + 1);
        }
      }

      // One decoration per real day won in this pillar.
      const want = Math.min(progress.pillarDays[p], this.decorSlots[p].length);
      const list = this.decorations[p];
      while (list.length < want) {
        const slot = this.decorSlots[p][list.length];
        const img = this.add.image(slot.x, slot.y, decorationKey(p, list.length)).setOrigin(0.5, 1).setDepth(slot.y);
        list.push(img);
        this.grow(img);
      }
      while (list.length > want) list.pop()!.destroy();
    }

    // One victory lantern per complete Four Wins day.
    const lanternsWanted = Math.min(progress.fourWinsDays, this.lanternSlots.length);
    while (this.lanterns.length < lanternsWanted) {
      const slot = this.lanternSlots[this.lanterns.length];
      const img = this.add.image(slot.x, slot.y, "victory-lantern").setOrigin(0.5, 1).setDepth(slot.y);
      const light = this.dayNight.addLight(slot.x, slot.y - 14, 46, "glow-gold");
      this.lanterns.push({ img, light });
      this.grow(img);
    }
    while (this.lanterns.length > lanternsWanted) {
      const l = this.lanterns.pop()!;
      l.img.destroy();
      this.dayNight.removeLight(l.light);
    }

    if (this.petals) this.petals.frequency = stages.spiritual >= 5 ? 200 : stages.spiritual >= 3 ? 380 : 700;

    bridge.emit("world", {
      decorations: PILLARS.reduce((n, p) => n + this.decorations[p].length, 0),
      lanterns: this.lanterns.length,
      stages,
      marks: Object.fromEntries(PILLARS.map((p) => [p, questMarker(state, p)])),
    });
    // Upgrades earned while away from the village (say, ticking missions on the Today screen) play when you come back.
    if (!this.live) {
      const seen = loadSeenStages(state.player.name);
      const missed = PILLARS.filter((p) => seen && seen[p] !== undefined && stages[p] > seen[p]);
      missed.forEach((p, i) => this.time.delayedCall(900 + i * 3200, () => this.celebrateBuilding(p, this.buildings[p])));
    }
    saveSeenStages(state.player.name, stages);
    this.live = true;
  }

  /**
   * A building upgrade is a moment: the camera goes to the building, it rises
   * out of a puff of dust into its new form, and the camera comes back. With
   * reduced motion it is just the new building and its name.
   */
  private celebrateBuilding(p: Pillar, building: Phaser.GameObjects.Image) {
    const reduced = this.player?.reducedMotion;
    const name = STAGE_NAMES[p][this.shownStages[p] ?? 0];
    const top = building.y - building.height - 4;
    if (reduced) {
      floatText(this, building.x, top, `${name}!`, pillarColor(p));
      return;
    }
    const cam = this.cameras.main;
    const rise = () => {
      burst(this, building.x, building.y - 4, "fx-dot", [0xd9c3a0, 0xb89f7c, 0xffffff], 26);
      building.setScale(1, 0.55);
      this.tweens.add({
        targets: building,
        scaleY: 1.08,
        duration: 460,
        ease: "Back.easeOut",
        onComplete: () => {
          building.setTintFill(0xffffff);
          this.time.delayedCall(120, () => building.clearTint());
          this.tweens.add({ targets: building, scaleY: 1, duration: 180, ease: "Sine.easeOut" });
          burst(this, building.x, building.y - building.height / 2, "fx-spark", [pillarColor(p), 0xfff1b0, 0xffffff], 44);
          floatText(this, building.x, top, `${name}!`, pillarColor(p));
          play("levelup");
        },
      });
    };
    const target = { x: building.x, y: building.y - building.height / 2 };
    if (cam.worldView.contains(target.x, target.y)) {
      rise();
      return;
    }
    // Off screen: pan over, celebrate, pan back and carry on following the player.
    const offset = { x: cam.followOffset.x, y: cam.followOffset.y };
    cam.stopFollow();
    cam.pan(target.x, target.y, 700, "Sine.easeInOut", true, (_c: Phaser.Cameras.Scene2D.Camera, t: number) => {
      if (t < 1) return;
      rise();
      this.time.delayedCall(2000, () =>
        cam.pan(this.player.x, this.player.y - offset.y, 600, "Sine.easeInOut", true, (_c2: Phaser.Cameras.Scene2D.Camera, t2: number) => {
          if (t2 === 1) cam.startFollow(this.player.sprite, true, 0.15, 0.15, offset.x, offset.y);
        }),
      );
    });
  }

  // ── The weekly boss ───────────────────────────────────────────────────
  private boss?: VillageBoss;
  private bossSolid?: Phaser.GameObjects.Zone;
  private shownBoss: WeeklyBoss | null = null;

  /**
   * Keeps the boss in step with the record: it appears on Monday, takes a hit
   * for each day its pillar is won, and leaves when it's beaten. Changes that
   * already happened before this visit just show their result.
   */
  private syncBoss(b: WeeklyBoss, live: boolean) {
    const prev = this.shownBoss;
    const reduced = this.player.reducedMotion;
    const newWeek = !prev || prev.weekStart !== b.weekStart || prev.pillar !== b.pillar;
    if (newWeek) {
      this.boss?.destroy();
      this.boss = undefined;
      if (!b.beaten) {
        const home = this.buildings[b.pillar];
        const off = BOSS_OFFSET[b.pillar];
        this.boss = new VillageBoss(this, home.x + off.x, home.y + off.y, b, reduced, live && Boolean(prev));
      }
    } else if (this.boss && !prev.beaten && b.beaten) {
      const leaving = this.boss;
      this.boss = undefined;
      if (live) leaving.defeat(() => {});
      else leaving.destroy();
    } else if (this.boss) {
      if (live && b.wins > prev.wins) this.boss.hit(b.wins - prev.wins);
      this.boss.update(b, reduced);
    }
    this.shownBoss = b;

    // You walk around it, not through it.
    if (this.boss && !this.bossSolid) this.bossSolid = this.addSolid(this.boss.x, this.boss.y - 3, 18, 6);
    if (!this.boss && this.bossSolid) {
      this.solids.remove(this.bossSolid, true, true);
      this.bossSolid = undefined;
    }

    this.interactables = this.interactables.filter((i) => i.id !== "boss");
    if (this.boss) this.interactables.push({ id: "boss", x: this.boss.x, y: this.boss.y, r: 30, label: b.name, verb: "Face", action: { type: "boss" }, arrow: 50 });
  }

  /** What the boss says, from this week's recorded wins. */
  private faceBoss() {
    const b = bridge.state?.boss;
    if (!b) return;
    const pillar = PILLAR_META[b.pillar].name;
    play("click");
    bridge.emit("dialog", {
      speaker: b.name,
      lines: [
        b.taunt,
        b.beaten
          ? "You beat me this week. Fine."
          : b.canStillWin
            ? `${pillar} won on ${b.wins} of the ${b.needed} days I need this week. ${b.hp} more and I'm gone. ${b.daysLeft} day${b.daysLeft === 1 ? "" : "s"} left.`
            : `I can't be beaten this week any more. No harm done: I'll be back on Monday, or someone else will.`,
        b.reason,
      ],
      action: !b.beaten && b.canStillWin ? { label: `Fight: log a ${pillar} win`, panel: b.pillar } : undefined,
    });
  }

  /**
   * "!" over each building with missions still open today (red where the boss
   * waits), and a ✓ that pops in when the pillar is won.
   */
  private syncMarkers(state: GameState, live: boolean) {
    const reduced = this.player.reducedMotion;
    for (const p of PILLARS) {
      const m = this.markers[p];
      if (!m) continue;
      const kind = questMarker(state, p);
      const was = this.shownMarks[p];
      if (was === kind) continue;
      this.shownMarks[p] = kind;
      m.setVisible(kind !== null);
      if (!kind) continue;
      m.setTexture(`mark-${kind}`);
      if (!reduced && !m.getData("bob")) {
        m.setData("bob", true);
        this.tweens.add({ targets: m, y: m.y - 4, duration: 700 + PILLARS.indexOf(p) * 60, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      }
      if (live && was !== undefined && kind === "quest-done" && !reduced) {
        m.setScale(0);
        this.tweens.add({ targets: m, scale: this.signScale, duration: 480, ease: "Back.easeOut" });
        burst(this, m.x, m.y - 12, "fx-spark", [0x5fd068, 0xffffff], 12);
      }
    }
  }

  protected onState(state: GameState) {
    const live = this.live;
    this.syncGrowth(state);
    this.syncBoss(state.boss, live);
    this.syncChest(state);
    this.syncMarkers(state, live);

    const tuition = state.savings.goals.find((g) => g.key === "tuition");
    const car = state.savings.goals.find((g) => g.key === "car");
    const vaultLevel = tuition ? Math.min(10, Math.floor(tuition.progress * 10 + (tuition.balanceCents > 0 ? 0.999 : 0))) : 0;
    this.buildings.vault?.setTexture(`vault-${vaultLevel}`);
    this.buildings.garage?.setTexture(`garage-${car ? carStage(car.progress) : 0}`);
  }
}


const SEEN_KEY = "fw-seen-stages";

/** The building stages this device last showed, so an upgrade earned elsewhere still gets its moment here. */
function loadSeenStages(player: string): Partial<Record<Pillar, number>> | null {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "null") as { player: string; stages: Record<Pillar, number> } | null;
    return raw && raw.player === player ? raw.stages : null;
  } catch {
    return null;
  }
}

function saveSeenStages(player: string, stages: Record<Pillar, number>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify({ player, stages }));
  } catch {
    /* the next visit just won't replay it */
  }
}
