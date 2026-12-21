import * as Phaser from "phaser";
import { bridge, isSceneName } from "../bridge";
import { queuePackSprites, registerPackSprites } from "../packSprites";
import { queuePixelLab, registerPixelLab } from "../pixellab";
import { buildAllTextures } from "../textures";
import { COMPACT_WIDTH } from "./WorldScene";

/** Draws all procedural art, loads optional PixelLab and asset-pack sprites, then enters the scene the player last stood in. */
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
    // A phone starts on the all-rooms overview; the village is one tap away.
    const scene = isSceneName(saved) && saved !== "village" ? saved : this.scale.width < COMPACT_WIDTH ? "rooms" : "village";
    this.scene.start(scene);
  }
}
