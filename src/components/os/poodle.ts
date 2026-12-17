/**
 * The apricot poodle from the ESP32 firmware (src/fourwins/poodle_anim.cpp),
 * ported to canvas so the virtual device shows the same dog as the real one.
 * It is drawn on an 80×45 pixel grid and shown at 1.5× like the Focus screen.
 */
import type { PetState } from "@/lib/shared/lifeos/score";

const W = 80;
const H = 45;
const APRICOT = "#f2ac70", APR_LT = "#fcd09e", APR_DK = "#d48852", OUTLINE = "#8c502c", INK = "#100a08";
const GLINT = "#ffffff", TONGUE = "#f06e82", DEFAULT_COLLAR = "#28aaa0", TAG = "#fad23c", HEART = "#eb3c5a", ZZZ = "#ffffff";

type Mood = "cheerful" | "sitting" | "resting" | "happy" | "grumpy";

const MOOD: Record<PetState, Mood> = {
  idle: "sitting",
  focused: "cheerful",
  happy: "happy",
  celebrating: "happy",
  grumpy: "grumpy",
  resting: "resting",
  sleeping: "resting",
};

const Z = 1.25, AX = 43, AY = 37, BX = 40, BY = 41;
const DX = (x: number) => BX + (x - AX) * Z;
const DY = (y: number) => BY + (y - AY) * Z;

let COLLAR = DEFAULT_COLLAR;

export interface DrawOptions {
  /** Size in half-pixels per art pixel: 3 = 1.5x (the default), 2 = 1.0x. */
  scale?: number;
  /** Face left instead of right. */
  flip?: boolean;
  /** Collar or bandana colour. */
  collar?: string;
}

export class Poodle {
  private dog: string[] = new Array(W * H).fill("");
  private hopStart = -10_000;
  private nextBlink = 2000;
  private nextCheerHop = 0;
  private headX = 0;
  private headY = 0;

  private px(x: number, y: number, c: string) {
    if (x >= 0 && x < W && y >= 0 && y < H) this.dog[y * W + x] = c;
  }
  private ellipse(cx: number, cy: number, rx: number, ry: number, c: string) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.px(x, y, c);
      }
  }
  private dEllipse(cx: number, cy: number, rx: number, ry: number, c: string) {
    this.ellipse(DX(cx), DY(cy), rx * Z, ry * Z, c);
  }
  private dDisc(cx: number, cy: number, r: number, c: string) {
    this.dEllipse(cx, cy, r, r, c);
  }
  private dLine(x0: number, y0: number, x1: number, y1: number, r: number, c: string) {
    for (let i = 0; i <= 16; i++) this.dDisc(x0 + ((x1 - x0) * i) / 16, y0 + ((y1 - y0) * i) / 16, r, c);
  }
  private dpx(x: number, y: number, c: string) {
    const gx = Math.trunc(x), gy = Math.trunc(y);
    for (let yy = Math.floor(DY(gy)); yy < Math.floor(DY(gy + 1)); yy++)
      for (let xx = Math.floor(DX(gx)); xx < Math.floor(DX(gx + 1)); xx++) this.px(xx, yy, c);
  }

  private texture() {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (this.dog[i] !== APRICOT) continue;
        if ((x * 7 + y * 13) % 11 === 0 || (x * 3 + y * 5) % 17 === 0) this.dog[i] = APR_LT;
        else if ((x * 5 + y * 3) % 13 === 0) this.dog[i] = APR_DK;
      }
  }

  private outline() {
    const d = this.dog, edge: number[] = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!d[i] && ((x > 0 && d[i - 1]) || (x < W - 1 && d[i + 1]) || (y > 0 && d[i - W]) || (y < H - 1 && d[i + W]))) edge.push(i);
      }
    for (const i of edge) d[i] = OUTLINE;
  }

  private sprite(rows: string[], x: number, y: number, c: string) {
    rows.forEach((row, r) => [...row].forEach((ch, col) => ch === "X" && this.px(x + col, y + r, c)));
  }

  private face(hx: number, hy: number, eyesClosed: boolean, tongue: boolean, now: number) {
    const ex = Math.trunc(hx) + 2, ey = Math.trunc(hy - 1);
    if (eyesClosed || (now > this.nextBlink && now < this.nextBlink + 140)) {
      for (const dx of [-1, 0, 1]) this.dpx(ex + dx, ey + 1, INK);
    } else {
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) this.dpx(ex + dx, ey + dy, INK);
      this.dpx(ex, ey, GLINT);
    }
    if (now > this.nextBlink + 140) this.nextBlink = now + 2500 + Math.random() * 2500;
    const nx = Math.trunc(hx + 9), ny = Math.trunc(hy + 1);
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) this.dpx(nx + dx, ny + dy, INK);
    if (tongue) {
      this.dpx(nx - 2, hy + 4, TONGUE);
      this.dpx(nx - 1, hy + 4, TONGUE);
      this.dpx(nx - 1, hy + 5, TONGUE);
    }
    this.dpx(ex + 3, ey + 3, APR_LT);
  }

  private earCollar(hx: number, hy: number, wag: number) {
    this.dEllipse(hx - 3 + wag * 0.6, hy + 3, 2.6, 5.5, APR_DK);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (this.dog[y * W + x] === APR_DK && (x + y) % 4 === 0 && y > DY(hy)) this.dog[y * W + x] = APRICOT;
    for (let x = Math.trunc(hx) - 4; x <= Math.trunc(hx) + 1; x++) this.dpx(x, hy + 6, COLLAR);
    this.dpx(Math.trunc(hx) - 1, hy + 7, TAG);
  }

  private upright(t: number, hop: number, sitting: boolean, cheerful: boolean, now: number) {
    const bob = sitting ? Math.sin(t * 1.5) * 0.4 : Math.abs(Math.sin(t * 4));
    const oy = -hop - bob;
    const wag = Math.sin(t * (sitting ? 6 : cheerful ? 14 : 10)) * 0.5;
    const legA = !sitting && Math.sin(t * 4) > 0 ? 1 : 0;
    const legB = !sitting && !legA ? 1 : 0;

    const tx = 27 - 5 * Math.sin(0.5 + wag), ty = 23 + oy - 5 * Math.cos(0.5 + wag);
    this.dLine(29, 25 + oy, tx, ty, 0.8, APR_DK);
    this.dDisc(tx, ty, 2.8, APRICOT);

    if (sitting) {
      this.dDisc(33, 30 + oy, 6, APRICOT);
      this.dEllipse(40, 27 + oy, 7, 7, APRICOT);
      this.dLine(45, 30 + oy, 45, 36 - hop, 0.9, APR_DK);
      this.dDisc(45.5, 36.5 - hop, 1.8, APRICOT);
      this.dLine(48, 30 + oy, 48, 36 - hop, 0.9, APR_DK);
      this.dDisc(48.5, 36.5 - hop, 1.8, APRICOT);
      this.dDisc(34, 36 - hop, 2.4, APRICOT);
    } else {
      const lx = [30, 33, 45, 48], lift = [legA, legB, legB, legA];
      lx.forEach((x, i) => {
        const fy = 36 - lift[i] - hop;
        this.dLine(x, 28 + oy, x, fy, 0.9, APR_DK);
        this.dDisc(x + 0.5, fy + 0.5, 1.8, APRICOT);
      });
      this.dEllipse(38, 26 + oy, 11, 5.5, APRICOT);
      this.dDisc(29, 25 + oy, 4.5, APRICOT);
    }
    this.dDisc(47, 24 + oy, 5, APRICOT);
    const hx = sitting ? 50 : 52, hy = (sitting ? 16 : 17) + oy;
    this.headX = hx;
    this.headY = hy;
    this.dDisc(hx, hy, 6, APRICOT);
    this.dDisc(hx - 1, hy - 6, 4, APRICOT);
    this.dEllipse(hx + 6, hy + 2, 4, 3, APRICOT);
    this.texture();
    this.earCollar(hx, hy, wag);
    this.face(hx, hy, false, cheerful || hop > 0 || !sitting, now);
  }

  private grumpy(t: number) {
    const ex = Math.trunc(this.headX) + 2, ey = Math.trunc(this.headY - 1);
    for (let y = ey; y <= ey + 1; y++) for (let x = ex; x <= ex + 1; x++) this.dpx(x, y, APRICOT);
    for (const [x, y] of [[ex, ey + 1], [ex + 1, ey + 1], [ex - 1, ey - 1], [ex, ey - 1], [ex + 1, ey]]) this.dpx(x, y, INK);
    const cy = DY(this.headY - 8) + Math.sin(t * 2) * 0.6, cx = DX(this.headX + 8);
    this.ellipse(cx - 3, cy + 1, 2.2, 2.2, "#6e6e7a");
    this.ellipse(cx, cy, 2.8, 2.8, "#9696a0");
    this.ellipse(cx + 3, cy + 1, 2.2, 2.2, "#6e6e7a");
    if (t % 3 < 0.35) for (const [dx, dy] of [[0, 3], [-1, 4], [0, 5]]) this.px(Math.trunc(cx) + dx, Math.trunc(cy) + dy, TAG);
  }

  private lying(t: number, now: number) {
    const breathe = Math.sin(t * 1.6) * 0.35;
    this.dDisc(25, 33, 2.8, APRICOT);
    this.dEllipse(38, 32 - breathe * 0.5, 12, 4.6 + breathe, APRICOT);
    this.dDisc(28, 31.5, 4.5, APRICOT);
    this.dDisc(46, 31, 4.6, APRICOT);
    this.dEllipse(53, 35, 4.5, 1.7, APRICOT);
    const hx = 53, hy = 27;
    this.dDisc(hx, hy, 6, APRICOT);
    this.dDisc(hx - 1, hy - 6, 4, APRICOT);
    this.dEllipse(hx + 6, hy + 2, 4, 3, APRICOT);
    this.texture();
    this.earCollar(hx, hy, 0);
    this.face(hx, hy, true, false, now);
    for (let i = 0; i < 3; i++) {
      const ph = (t * 0.5 + i / 3) % 1;
      this.sprite(["XXXX", "..X.", ".X..", "XXXX"], Math.trunc(DX(hx + 6) + ph * 6), Math.trunc(DY(hy - 7) - ph * 9), ZZZ);
    }
  }

  /** Draw at (x0, y0) on a 135-wide screen. `now` is in milliseconds. */
  draw(ctx: CanvasRenderingContext2D, x0: number, y0: number, now: number, state: PetState, celebrating: boolean, still = false, opts: DrawOptions = {}) {
    COLLAR = opts.collar ?? DEFAULT_COLLAR;
    const sc = opts.scale ?? 3;
    this.dog.fill("");
    const at = still ? 1000 : now;
    const t = at / 1000;
    const mood = MOOD[state];
    const cel = celebrating || state === "celebrating";
    if (cel && at - this.hopStart >= 650) this.hopStart = at;
    if (mood === "cheerful" && !cel && !still && at > this.nextCheerHop) {
      this.hopStart = at;
      this.nextCheerHop = at + 4000 + Math.random() * 3000;
    }
    const hopT = (at - this.hopStart) / 600;
    const hop = !still && hopT < 1 ? Math.sin(hopT * Math.PI) * 3 : 0;

    if (mood === "resting" && !cel) this.lying(t, at);
    else {
      const sits = (mood === "sitting" || mood === "happy" || mood === "grumpy") && !cel;
      this.upright(t, hop, sits, mood === "cheerful" || mood === "happy" || cel, at);
      if (mood === "grumpy" && !cel) this.grumpy(t);
    }
    this.outline();
    if (cel) {
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.8 + i / 3) % 1;
        this.sprite([".X.X.", "XXXXX", ".XXX.", "..X.."], 68 + (i % 2) * 5 + Math.trunc(Math.sin(t * 3 + i) * 1.5), 31 - Math.trunc(ph * 16), HEART);
      }
    }

    const CROP_X = 8;
    for (let y = 0; y < H; y++) {
      const sy = y0 + Math.floor((y * sc) / 2), sh = y0 + Math.floor(((y + 1) * sc) / 2) - sy;
      for (let x = CROP_X; x < W; x++) {
        const gx = opts.flip ? W - 1 - x + CROP_X : x;   // mirror inside the same 72-column window
        let c = this.dog[y * W + x];
        if (!c && y >= 41 && y <= 42 && x >= Math.trunc(DX(25)) && x <= Math.trunc(DX(56))) c = "#221e1c";
        if (!c) continue;
        const sx = x0 + Math.floor(((gx - CROP_X) * sc) / 2), sw = x0 + Math.floor(((gx + 1 - CROP_X) * sc) / 2) - sx;
        ctx.fillStyle = c;
        ctx.fillRect(sx, sy, sw, sh);
      }
    }
  }
}
