import * as Phaser from "phaser";
import type { WeeklyBoss } from "@/lib/shared/boss";
import { burst, floatText, pillarColor } from "../systems/effects";

const PIP_W = 6;
const PIP_GAP = 2;
/** Height of the boss sprite (a 12×12 icon drawn at 3×). */
const SIZE = 36;

/**
 * This week's boss, standing beside its pillar's building. Its health bar is
 * the wins still needed; every recorded win in its pillar lands a hit, and the
 * win that beats it sends it off in a burst. If it can't be beaten this week
 * it dozes off, because losing costs nothing.
 */
export class VillageBoss {
  readonly sprite: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Ellipse;
  private readonly bar: Phaser.GameObjects.Graphics;
  private aura?: Phaser.GameObjects.Particles.ParticleEmitter;
  private bob?: Phaser.Tweens.Tween;
  private zzz?: Phaser.Time.TimerEvent;
  private gone = false;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly x: number,
    readonly y: number,
    private boss: WeeklyBoss,
    private reduced: boolean,
    entrance: boolean,
  ) {
    this.shadow = scene.add.ellipse(x, y, 26, 8, 0x000000, 0.28).setDepth(y - 1);
    this.sprite = scene.add.image(x, y, `boss-${boss.pillar}`).setOrigin(0.5, 1).setDepth(y);
    this.bar = scene.add.graphics().setDepth(y + 1);
    this.drawBar();
    this.setMood();
    if (entrance && !reduced) {
      this.sprite.setScale(0);
      burst(scene, x, y - 4, "fx-dot", [0x6a5a8a, 0x2a2440, 0xffffff], 24);
      scene.tweens.add({ targets: this.sprite, scale: 1, duration: 600, ease: "Back.easeOut", onComplete: () => this.setMood() });
      floatText(scene, x, y - SIZE - 14, "A new boss appears!", pillarColor(boss.pillar), 200);
    }
  }

  get name() {
    return this.boss.name;
  }

  /** New numbers for the same week's boss. */
  update(next: WeeklyBoss, reduced: boolean) {
    this.reduced = reduced;
    this.boss = next;
    this.drawBar();
    this.setMood();
  }

  /** A recorded win in the boss's pillar. */
  hit(wins: number) {
    if (this.gone) return;
    this.sprite.setTintFill(0xff5a5a);
    this.scene.time.delayedCall(140, () => this.sprite.clearTint());
    floatText(this.scene, this.x, this.y - SIZE - 12, wins > 1 ? `Hit! x${wins}` : "Hit!", 0xff8a8a);
    if (this.reduced) return;
    burst(this.scene, this.x, this.y - SIZE / 2, "fx-spark", [pillarColor(this.boss.pillar), 0xffffff], 16);
    this.scene.tweens.add({ targets: this.sprite, x: this.x + 5, duration: 70, yoyo: true, repeat: 2 });
    this.scene.cameras.main.shake(140, 0.003);
  }

  /** The win that beats it. Calls `done` once it has left. */
  defeat(done: () => void) {
    if (this.gone) return;
    this.gone = true;
    const color = pillarColor(this.boss.pillar);
    floatText(this.scene, this.x, this.y - SIZE - 12, "Boss beaten!", 0xfff1b0);
    floatText(this.scene, this.x, this.y - SIZE - 2, "Trophy sent home", color, 900);
    this.stopMotion();
    this.bar.clear();
    if (this.reduced) {
      this.destroy();
      done();
      return;
    }
    this.sprite.setTintFill(0xffffff);
    this.scene.time.delayedCall(120, () => this.sprite.clearTint());
    this.scene.time.delayedCall(240, () => this.sprite.setTintFill(0xffffff));
    this.scene.time.delayedCall(360, () => this.sprite.clearTint());
    this.scene.time.delayedCall(420, () => {
      burst(this.scene, this.x, this.y - SIZE / 2, "fx-spark", [color, 0xfff1b0, 0xffffff], 50);
      this.scene.tweens.add({
        targets: [this.sprite, this.shadow],
        scale: 0,
        alpha: 0,
        angle: 200,
        duration: 700,
        ease: "Back.easeIn",
        onComplete: () => {
          this.destroy();
          done();
        },
      });
    });
  }

  destroy() {
    this.stopMotion();
    this.sprite.destroy();
    this.shadow.destroy();
    this.bar.destroy();
  }

  private stopMotion() {
    this.bob?.stop();
    this.bob = undefined;
    this.aura?.destroy();
    this.aura = undefined;
    this.zzz?.remove();
    this.zzz = undefined;
  }

  /** Health pips over its head: red for each win still needed. */
  private drawBar() {
    const n = this.boss.needed;
    const w = n * PIP_W + (n - 1) * PIP_GAP;
    const left = Math.round(this.x - w / 2);
    const top = this.y - SIZE - 8;
    this.bar.clear();
    this.bar.fillStyle(0x10152e, 0.85).fillRect(left - 2, top - 2, w + 4, 8);
    for (let i = 0; i < n; i++) this.bar.fillStyle(i < this.boss.hp ? 0xd24a4a : 0x3a3a52, 1).fillRect(left + i * (PIP_W + PIP_GAP), top, PIP_W, 4);
  }

  /** Awake and menacing while it can still be beaten; asleep once it can't. */
  private setMood() {
    if (this.gone) return;
    const asleep = !this.boss.canStillWin;
    this.stopMotion();
    this.sprite.setAlpha(asleep ? 0.75 : 1);
    if (asleep) {
      this.zzz = this.scene.time.addEvent({ delay: 2600, loop: true, callback: () => floatText(this.scene, this.x + 10, this.y - SIZE, "Z", 0xc9ced8) });
      return;
    }
    if (this.reduced) return;
    this.bob = this.scene.tweens.add({ targets: this.sprite, y: this.y - 3, duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    this.aura = this.scene.add
      .particles(this.x, this.y - 6, "fx-dot", {
        emitZone: { type: "random", source: new Phaser.Geom.Rectangle(-14, -4, 28, 8) } as never,
        speedY: { min: -18, max: -6 },
        lifespan: 1400,
        frequency: 260,
        scale: { start: 1, end: 0 },
        alpha: { start: 0.7, end: 0 },
        tint: [0x2a2440, 0x6a5a8a, pillarColor(this.boss.pillar)],
      })
      .setDepth(this.y - 1);
  }
}
