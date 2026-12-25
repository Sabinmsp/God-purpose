import * as Phaser from "phaser";
import { bridge, isSceneName } from "../bridge";
import { queuePackSprites, registerPackSprites } from "../packSprites";
import { queuePixelLab, registerPixelLab } from "../pixellab";
import { buildAllTextures } from "../textures";

const OPENED = "fw-village-opened";

/** True the first time the world is shown in this tab (a new visit, not a refresh). */
function newVisit() {
  try {
    const seen = sessionStorage.getItem(OPENED);
    sessionStorage.setItem(OPENED, "1");
    return !seen;
  } catch {
    return true; // storage blocked: the village is always a good place to start
  }
}

/** Draws all procedural art, loads optional PixelLab and asset-pack sprites, then enters the world. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super("boot");
  }

  preload() {
    // Missing PixelLab art is fine: the procedural sprites are always available.
    queuePixelLab(this);
    // Animals, emotes and the daily chest from the asset pack; also optional.
    queuePackSprites(this);
  }

  create() {
    buildAllTextures(this);
    registerPixelLab(this);
    registerPackSprites(this);
    const saved = bridge.state?.player.position.scene;
    // Every new visit starts in the village (outside the room you left); a refresh keeps you in that room.
    const room = isSceneName(saved) && saved !== "village" ? saved : null;
    if (newVisit() || !room) this.scene.start("village", room ? { from: room } : {});
    else this.scene.start(room);
  }
}
