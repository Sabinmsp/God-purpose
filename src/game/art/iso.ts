import { Pixels } from "./paint";

/**
 * Isometric (2:1) art for the home. The room lives on a grid of cells; one cell
 * is a 32x16 diamond on screen. `u` runs down and to the right, `v` runs down
 * and to the left, `z` is height in pixels.
 */
export const ROOM = { U: 10, V: 8, wallH: 56, ox: 144, oy: 72, width: 320, height: 232 };

export const project = (u: number, v: number, z = 0) => ({
  x: ROOM.ox + (u - v) * 16,
  y: ROOM.oy + (u + v) * 8 - z,
});

/** Inverse of `project` for points on the floor. */
export const unproject = (x: number, y: number) => {
  const a = (x - ROOM.ox) / 16;
  const b = (y - ROOM.oy) / 8;
  return { u: (a + b) / 2, v: (b - a) / 2 };
};

const OUT = "#1b1424";

export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const ch = (shift: number) => {
    const c = (n >> shift) & 255;
    const v = amount >= 0 ? c + (255 - c) * amount : c * (1 + amount);
    return Math.max(0, Math.min(255, Math.round(v)));
  };
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}

/** Blends a painted pixel (ABGR, as `Pixels.get` returns it) toward a colour. */
function mix(abgr: number, hex: string, amount: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const ch = (under: number, over: number) => Math.round(under + (over - under) * amount).toString(16).padStart(2, "0");
  return `#${ch(abgr & 255, (n >> 16) & 255)}${ch((abgr >> 8) & 255, (n >> 8) & 255)}${ch((abgr >> 16) & 255, n & 255)}`;
}

/** Where each sprite's floor corner sits inside its image (fractions, for setOrigin). */
export const isoOrigin = new Map<string, { x: number; y: number }>();

interface Faces {
  top: string;
  left?: string;
  right?: string;
}
export const faces = (base: string): Required<Faces> => ({ top: shade(base, 0.12), left: shade(base, -0.16), right: shade(base, -0.34) });

/** Draws boxes (and little details) for one piece of furniture, in cell units relative to its corner. */
export class IsoCanvas {
  readonly px: Pixels;
  private lx: number;
  private ly: number;
  constructor(
    private spanU: number,
    private spanV: number,
    private maxZ: number,
  ) {
    const w = Math.ceil((spanU + spanV) * 16) + 4;
    const h = Math.ceil((spanU + spanV) * 8) + maxZ + 4;
    this.px = new Pixels(w, h);
    this.lx = spanV * 16 + 2;
    this.ly = maxZ + 2;
  }

  private pt(u: number, v: number, z: number): [number, number] {
    return [this.lx + (u - v) * 16, this.ly + (u + v) * 8 - z];
  }

  private poly(pts: [number, number][], color: string) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x0 = Math.floor(Math.min(...xs));
    const x1 = Math.ceil(Math.max(...xs));
    const y0 = Math.floor(Math.min(...ys));
    const y1 = Math.ceil(Math.max(...ys));
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const cx = x + 0.5;
        const cy = y + 0.5;
        let pos = 0;
        let neg = 0;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % pts.length];
          const c = (b[0] - a[0]) * (cy - a[1]) - (b[1] - a[1]) * (cx - a[0]);
          if (c > 0) pos++;
          else if (c < 0) neg++;
        }
        if (pos === 0 || neg === 0) this.px.set(x, y, color);
      }
  }

  /** A box whose near-left corner (smallest u, v) is at (u, v, z). */
  box(u: number, v: number, z: number, du: number, dv: number, h: number, c: Faces | string) {
    const f = typeof c === "string" ? faces(c) : { ...faces(c.top), ...c };
    const top = z + h;
    const T = (a: number, b: number) => this.pt(u + a * du, v + b * dv, top);
    const B = (a: number, b: number) => this.pt(u + a * du, v + b * dv, z);
    this.poly([B(1, 0), B(1, 1), T(1, 1), T(1, 0)], f.right);
    this.poly([B(0, 1), B(1, 1), T(1, 1), T(0, 1)], f.left);
    this.poly([T(0, 0), T(1, 0), T(1, 1), T(0, 1)], f.top);
    return this;
  }

  dot(u: number, v: number, z: number, color: string) {
    const [x, y] = this.pt(u, v, z);
    this.px.set(x, y, color);
    return this;
  }

  done(key: string): Pixels {
    this.px.outline(OUT);
    isoOrigin.set(key, { x: this.lx / this.px.w, y: this.ly / this.px.h });
    return this.px;
  }
}

const WOOD = "#9a6a3e";
const DARK_WOOD = "#5e3d24";

export function isoBed(): Pixels {
  const c = new IsoCanvas(2, 3.2, 20);
  c.box(0, 0, 0, 2, 3.2, 6, WOOD);
  c.box(0.1, 0.25, 6, 1.8, 2.8, 4, { top: "#f7f1e3", left: "#e0d8c4", right: "#c9bfa6" });
  c.box(0.1, 1.2, 10, 1.8, 1.85, 1.5, { top: "#5b7bc0", left: "#4a68a6", right: "#3d5a92" });
  c.box(0.25, 0.3, 10, 1.5, 0.7, 2, "#fffdf2");
  c.box(0, 0, 6, 2, 0.2, 14, DARK_WOOD);
  c.box(0, 3.0, 6, 2, 0.2, 4, DARK_WOOD);
  return c.done("iso-bed");
}

export function isoDesk(fancy: boolean, lamp: boolean): Pixels {
  const c = new IsoCanvas(2, 1.2, 28);
  for (const [u, v] of [[0.1, 0.1], [1.75, 0.1], [0.1, 1.0], [1.75, 1.0]]) c.box(u, v, 0, 0.15, 0.1, 10, DARK_WOOD);
  c.box(0, 0, 10, 2, 1.2, 2.5, fancy ? "#6b4a8a" : WOOD);
  const screen = { top: "#26262e", left: "#4a6aa8", right: "#1c1c24" };
  if (fancy) {
    c.box(0.2, 0.25, 12.5, 0.7, 0.12, 9, screen);
    c.box(1.0, 0.25, 12.5, 0.7, 0.12, 9, screen);
  } else {
    c.box(0.6, 0.3, 12.5, 0.8, 0.12, 8, screen);
  }
  c.box(0.8, 0.6, 12.5, 0.5, 0.25, 0.8, "#3b3f4f"); // keyboard
  if (lamp) {
    c.box(1.7, 0.2, 12.5, 0.1, 0.1, 9, "#3a3646");
    c.box(1.55, 0.15, 21, 0.4, 0.3, 3, { top: "#ffe08a", left: "#f2c14e", right: "#c9982e" });
  }
  return c.done(fancy ? "iso-desk-fancy" : lamp ? "iso-desk-lamp" : "iso-desk-basic");
}

export function isoChair(): Pixels {
  const c = new IsoCanvas(0.7, 0.7, 20);
  c.box(0.1, 0.1, 0, 0.1, 0.1, 6, DARK_WOOD);
  c.box(0.5, 0.5, 0, 0.1, 0.1, 6, DARK_WOOD);
  c.box(0, 0, 6, 0.7, 0.7, 2, "#c25a5a");
  c.box(0, 0, 8, 0.7, 0.12, 9, "#b04a4a");
  return c.done("iso-chair");
}

export function isoBookshelf(): Pixels {
  const c = new IsoCanvas(1.8, 0.7, 44);
  c.box(0, 0, 0, 1.8, 0.7, 44, DARK_WOOD);
  const books = ["#c25a5a", "#5b7bc0", "#e0b44e", "#5fa47a", "#8a6aaa", "#d9d2c0"];
  for (let shelf = 0; shelf < 3; shelf++)
    for (let i = 0; i < 6; i++) c.box(0.08 + i * 0.27, 0.36, 4 + shelf * 13, 0.2, 0.3, 9 - ((i + shelf) % 3), books[(i + shelf * 2) % books.length]);
  return c.done("iso-bookshelf");
}

export function isoWardrobe(): Pixels {
  const c = new IsoCanvas(1, 1.4, 48);
  c.box(0, 0, 0, 1, 1.4, 48, "#8a5a36");
  c.box(0.95, 0.1, 6, 0.08, 0.6, 38, "#a67044");
  c.box(0.95, 0.75, 6, 0.08, 0.6, 38, "#a67044");
  c.box(1.0, 0.62, 26, 0.05, 0.06, 4, "#f2c14e");
  return c.done("iso-wardrobe");
}

export function isoBench(): Pixels {
  const c = new IsoCanvas(2, 1, 18);
  c.box(0.1, 0.1, 0, 0.15, 0.8, 7, "#3a3646");
  c.box(1.75, 0.1, 0, 0.15, 0.8, 7, "#3a3646");
  c.box(0, 0.2, 7, 2, 0.6, 3, "#c25a5a");
  c.box(0.15, 0.2, 10, 1.7, 0.1, 0.1, "#c25a5a");
  c.box(0.3, 0.1, 13, 1.4, 0.1, 0.1, "#3a3646");
  c.box(-0.0, 0.45, 10.5, 2, 0.1, 5, { top: "#4a4a58", left: "#33333f", right: "#26262e" });
  return c.done("iso-weight-bench");
}

export function isoRack(): Pixels {
  const c = new IsoCanvas(1.4, 1.2, 46);
  for (const [u, v] of [[0.05, 0.05], [1.25, 0.05], [0.05, 1.05], [1.25, 1.05]]) c.box(u, v, 0, 0.1, 0.1, 46, "#3a3a46");
  c.box(0.05, 0.05, 36, 1.3, 0.1, 3, "#5a5a68");
  c.box(0.05, 1.05, 36, 1.3, 0.1, 3, "#5a5a68");
  c.box(-0.2, 0.3, 40, 1.8, 0.1, 3, "#8a8a98");
  c.box(-0.2, 0.2, 38, 0.15, 0.3, 7, "#26262e");
  c.box(1.45, 0.2, 38, 0.15, 0.3, 7, "#26262e");
  return c.done("iso-squat-rack");
}

export function isoDumbbells(): Pixels {
  const c = new IsoCanvas(0.9, 0.5, 10);
  c.box(0, 0, 0, 0.9, 0.5, 3, DARK_WOOD);
  for (let i = 0; i < 3; i++) {
    c.box(0.1 + i * 0.28, 0.1, 3, 0.18, 0.3, 4 + i, "#3a3a46");
    c.box(0.15 + i * 0.28, 0.2, 3 + 4 + i, 0.08, 0.1, 1, "#8a8a98");
  }
  return c.done("iso-dumbbells");
}

export function isoPlant(): Pixels {
  const c = new IsoCanvas(0.6, 0.6, 34);
  c.box(0.1, 0.1, 0, 0.4, 0.4, 8, "#c2744a");
  c.box(0.0, 0.0, 8, 0.6, 0.6, 7, "#4f8a4a");
  c.box(0.1, 0.1, 15, 0.4, 0.4, 7, "#5fa456");
  c.box(0.2, 0.2, 22, 0.2, 0.2, 6, "#6fbf62");
  c.dot(0.1, 0.55, 12, "#e8a0b8");
  return c.done("iso-plant");
}

export function isoCushion(): Pixels {
  const c = new IsoCanvas(0.9, 0.9, 6);
  c.box(0.05, 0.05, 0, 0.8, 0.8, 4, { top: "#9a6ab8", left: "#7f55a0", right: "#68428a" });
  c.box(0.25, 0.25, 4, 0.4, 0.4, 1, "#b88ad4");
  return c.done("iso-cushion");
}

export function isoBonsai(): Pixels {
  const c = new IsoCanvas(0.8, 0.8, 30);
  c.box(0.05, 0.05, 0, 0.7, 0.7, 8, "#6b4a2e"); // little table
  c.box(0.2, 0.2, 8, 0.4, 0.4, 4, "#c2744a");
  c.box(0.35, 0.35, 12, 0.1, 0.1, 6, DARK_WOOD);
  c.box(0.1, 0.1, 18, 0.6, 0.6, 6, "#4f8a4a");
  c.box(0.25, 0.25, 24, 0.3, 0.3, 4, "#6fbf62");
  return c.done("iso-bonsai");
}

export function isoPiggy(): Pixels {
  const c = new IsoCanvas(0.7, 0.7, 20);
  c.box(0.1, 0.1, 0, 0.5, 0.5, 8, "#8a5a36"); // stand
  c.box(0.05, 0.05, 8, 0.6, 0.6, 7, { top: "#f5b0c0", left: "#e890a8", right: "#c87088" });
  c.box(0.4, 0.45, 15, 0.1, 0.1, 2, "#26262e"); // coin slot
  c.box(0.62, 0.3, 11, 0.1, 0.2, 3, "#d97890"); // snout
  return c.done("iso-piggy-bank");
}

export function isoSofa(): Pixels {
  const c = new IsoCanvas(3, 1.2, 24);
  c.box(0, 0, 0, 3, 1.2, 9, { top: "#5a8a78", left: "#4a7464", right: "#3a5c50" });
  c.box(0, 0, 9, 3, 0.35, 12, { top: "#6a9a88", left: "#4a7464", right: "#3a5c50" });
  c.box(0, 0, 9, 0.3, 1.2, 6, "#4a7464");
  c.box(2.7, 0, 9, 0.3, 1.2, 6, "#4a7464");
  c.box(0.35, 0.4, 9, 1.15, 0.8, 2, "#7aae9a");
  c.box(1.5, 0.4, 9, 1.15, 0.8, 2, "#7aae9a");
  return c.done("iso-sofa");
}

export function isoRug(): Pixels {
  const c = new IsoCanvas(3.2, 2.4, 2);
  c.box(0, 0, 0, 3.2, 2.4, 1, { top: "#7a4a6e", left: "#5e3858", right: "#4a2c46" });
  c.box(0.25, 0.25, 1, 2.7, 1.9, 0, { top: "#d9a36a", left: "#d9a36a", right: "#d9a36a" });
  c.box(0.45, 0.45, 1, 2.3, 1.5, 0, { top: "#a85a6a", left: "#a85a6a", right: "#a85a6a" });
  return c.done("iso-rug");
}

/** Wall decoration drawn on the wall plane, in (a along the wall, b up) pixels. */
export function wallSprite(side: "right" | "left", aLen: number, bLen: number, paint: (rect: (a: number, b: number, w: number, h: number, color: string) => void) => void, key: string): Pixels {
  const px = new Pixels(aLen + 2, bLen + Math.ceil(aLen / 2) + 2);
  const base = bLen + 1; // canvas row of (a=0, b=0)
  const put = (a: number, b: number, color: string) => {
    const x = side === "right" ? a : aLen - a;
    px.set(x + 0, base - b + Math.floor(a / 2), color);
  };
  paint((a, b, w, h, color) => {
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) put(a + i, b + j, color);
  });
  px.outline(OUT);
  isoOrigin.set(key, { x: side === "right" ? 0 : aLen / px.w, y: base / px.h });
  return px;
}

export function isoWindow(night: boolean): Pixels {
  return wallSprite(
    "right",
    26,
    28,
    (r) => {
      r(0, 0, 26, 28, "#f7f1e3");
      r(2, 2, 22, 24, night ? "#16204a" : "#8fd3ff");
      if (night) {
        for (const [a, b] of [[5, 20], [13, 12], [19, 21], [9, 7]]) r(a, b, 1, 1, "#fff1b0");
        r(16, 14, 4, 4, "#e8e4c8");
      } else {
        r(2, 2, 22, 7, "#c9ecff");
        r(6, 16, 8, 3, "#ffffff");
        r(15, 19, 6, 2, "#ffffff");
      }
      r(12, 2, 2, 24, "#f7f1e3");
      r(2, 13, 22, 2, "#f7f1e3");
    },
    night ? "iso-window-night" : "iso-window-day",
  );
}

export function isoTrophies(n: number): Pixels {
  return wallSprite(
    "left",
    36,
    30,
    (r) => {
      r(0, 2, 36, 26, "#5e3d24");
      r(2, 4, 32, 22, "#7a5232");
      r(0, 14, 36, 2, "#5e3d24");
      const gold = ["#f2c14e", "#d9d2c0", "#c2744a", "#8fd3ff", "#f2c14e", "#e890a8", "#5fc4a4", "#b49be8", "#f2c14e", "#ff9a4a"];
      for (let i = 0; i < Math.min(n, 10); i++) {
        const row = i < 5 ? 0 : 1;
        const a = 4 + (i % 5) * 6;
        const b = row === 0 ? 16 : 5;
        r(a, b, 4, 5, gold[i]);
        r(a + 1, b + 5, 2, 2, gold[i]);
      }
    },
    `iso-trophies-${n}`,
  );
}

/** Above the bed at home: a plaque with one small trophy for each weekly boss beaten. */
export function isoBossShelf(n: number): Pixels {
  return wallSprite(
    "right",
    34,
    22,
    (r) => {
      r(0, 0, 34, 22, "#3a2a1a");
      r(1, 1, 32, 20, "#5a3f7a");
      r(0, 6, 34, 2, "#3a2a1a");
      // A banner strip with a tiny skull-shaped badge.
      r(13, 16, 8, 4, "#d9d2c0");
      r(14, 17, 2, 1, "#3a2a1a");
      r(18, 17, 2, 1, "#3a2a1a");
      const cups = ["#f2c14e", "#d9d2c0", "#e0794f", "#8fd3ff", "#f2c14e", "#b49be8"];
      for (let i = 0; i < Math.min(n, 6); i++) {
        const a = 3 + i * 5;
        r(a, 10, 4, 4, cups[i]);
        r(a + 1, 8, 2, 2, cups[i]);
      }
    },
    `iso-boss-shelf-${n}`,
  );
}

export function isoDoor(): Pixels {
  return wallSprite(
    "right",
    22,
    42,
    (r) => {
      r(0, 0, 22, 42, "#5e3d24");
      r(2, 0, 18, 40, "#8a5a36");
      r(4, 3, 6, 15, "#9a6a3e");
      r(12, 3, 6, 15, "#9a6a3e");
      r(4, 21, 6, 15, "#9a6a3e");
      r(12, 21, 6, 15, "#9a6a3e");
      r(16, 18, 2, 3, "#f2c14e");
    },
    "iso-door",
  );
}

export interface RoomTheme {
  key: string;
  floorA: string;
  floorB: string;
  seam: string;
  pattern: "planks" | "tiles" | "tatami" | "rubber";
  wallRight: string;
  wallLeft: string;
  /** Skirting along the bottom of both walls. */
  skirt: string;
  trim: string;
  slabRight: string;
  slabLeft: string;
  /** LED strip colour: a glowing line under the ceiling trim and along the floor. */
  neon: string;
}

export const THEMES: Record<string, RoomTheme> = {
  home: { key: "iso-room-home", floorA: "#b6834f", floorB: "#a8774a", seam: "#8a5a36", pattern: "planks", wallRight: "#d9c3a0", wallLeft: "#b89f7c", skirt: "#8a6a4a", trim: "#f2e8d0", slabRight: "#4a2f1c", slabLeft: "#5e3d24", neon: "#ffd166" },
  temple: { key: "iso-room-temple", floorA: "#7b87a8", floorB: "#6a7698", seam: "#505b7a", pattern: "tiles", wallRight: "#9aa6c8", wallLeft: "#7d89ab", skirt: "#3e4868", trim: "#d8def0", slabRight: "#2c3350", slabLeft: "#3a4466", neon: "#8f7cf0" },
  arena: { key: "iso-room-arena", floorA: "#3e3e4a", floorB: "#363642", seam: "#2a2a34", pattern: "rubber", wallRight: "#a0a4b0", wallLeft: "#82869a", skirt: "#c25a5a", trim: "#d9dce6", slabRight: "#22222c", slabLeft: "#2c2c38", neon: "#ff6a4a" },
  sanctuary: { key: "iso-room-sanctuary", floorA: "#cdbd8a", floorB: "#c0af7c", seam: "#9c8c5e", pattern: "tatami", wallRight: "#efe3c4", wallLeft: "#d9ccaa", skirt: "#6b4a2e", trim: "#8a5a36", slabRight: "#4a2f1c", slabLeft: "#5e3d24", neon: "#5fe0b8" },
  bank: { key: "iso-room-bank", floorA: "#ddd6c4", floorB: "#c9c1ab", seam: "#a69e88", pattern: "tiles", wallRight: "#5f8070", wallLeft: "#4c6a5c", skirt: "#3a2f22", trim: "#e4c35a", slabRight: "#2e4036", slabLeft: "#3a5246", neon: "#f2c14e" },
};

/** Floor, two back walls and the room's slab edge, in one image. */
export function isoRoom(theme: RoomTheme = THEMES.home): Pixels {
  const p = new Pixels(ROOM.width, ROOM.height);
  const { U, V, wallH, ox, oy } = ROOM;
  const trimTop = theme.trim;

  // Walls: right wall along v = 0, left wall along u = 0.
  for (let a = 0; a < U * 16; a++) {
    const yb = oy + Math.floor(a / 2);
    const panelEdge = a % 32 === 0;
    for (let b = 0; b < wallH; b++) {
      let c = b < 5 ? theme.skirt : b === 5 ? shade(theme.skirt, 0.25) : b >= wallH - 2 ? trimTop : theme.wallRight;
      if (b >= 5 && b < wallH - 2 && panelEdge) c = shade(theme.wallRight, -0.1);
      p.set(ox + a, yb - b, c);
    }
  }
  for (let a = 0; a < V * 16; a++) {
    const yb = oy + Math.floor(a / 2);
    const panelEdge = a % 32 === 0;
    for (let b = 0; b < wallH; b++) {
      let c = b < 5 ? shade(theme.skirt, -0.2) : b === 5 ? theme.skirt : b >= wallH - 2 ? shade(trimTop, -0.08) : theme.wallLeft;
      if (b >= 5 && b < wallH - 2 && panelEdge) c = shade(theme.wallLeft, -0.1);
      p.set(ox - a - 1, yb - b, c);
    }
  }
  // Wall corner and the cut ends of both walls.
  for (let b = 0; b < wallH; b++) p.set(ox, oy - b, trimTop);
  for (let b = 0; b < wallH; b++) for (const x of [ox + U * 16 - 1, ox - V * 16]) p.set(x, oy + (x > ox ? U : V) * 8 - b, trimTop);

  // LED strips: a bright line under the ceiling trim and one along the skirting,
  // each with a soft halo, so every room glows like a lit-up cutaway.
  const glow = (hex: string, alpha: number) => `${hex}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
  const strip = (x: number, yb: number, b: number) => {
    p.set(x, yb - b, shade(theme.neon, 0.45));
    for (const [d, a] of [[1, 0.55], [2, 0.25], [-1, 0.55], [-2, 0.25]] as const) {
      const y = yb - b + d;
      const under = p.get(x, y);
      if (under) p.set(x, y, mix(under, theme.neon, a));
      else p.set(x, y, glow(theme.neon, a * 0.6));
    }
  };
  for (let a = 1; a < U * 16 - 1; a++) {
    const yb = oy + Math.floor(a / 2);
    strip(ox + a, yb, wallH - 5);
    strip(ox + a, yb, 7);
  }
  for (let a = 1; a < V * 16 - 1; a++) {
    const yb = oy + Math.floor(a / 2);
    strip(ox - a - 1, yb, wallH - 5);
    strip(ox - a - 1, yb, 7);
  }

  // Floor.
  for (let y = 0; y < ROOM.height; y++)
    for (let x = 0; x < ROOM.width; x++) {
      const { u, v } = unproject(x + 0.5, y + 0.5);
      if (u < 0 || v < 0 || u >= U || v >= V) continue;
      let c: string;
      if (theme.pattern === "planks") {
        const row = Math.floor(v * 2);
        const seam = Math.abs(v * 2 - row) < 0.06;
        const stagger = Math.floor(u * 1.5 + (row % 3) * 0.7) % 2;
        const joint = Math.abs((u * 1.5 + (row % 3) * 0.7) % 1) < 0.05;
        c = row % 2 ? theme.floorB : theme.floorA;
        if (stagger) c = shade(c, -0.05);
        if (seam || joint) c = theme.seam;
      } else if (theme.pattern === "tatami") {
        // Straw mats two cells by one, alternating direction.
        const mu = Math.floor(u / 2);
        const mv = Math.floor(v / 2);
        const horizontal = (mu + mv) % 2 === 0;
        const lu = horizontal ? u - mu * 2 : v - mv * 2;
        const lv = horizontal ? v - mv * 2 : u - mu * 2;
        c = Math.floor(lv * 6) % 2 ? theme.floorA : theme.floorB;
        if (lu < 0.05 || lu > 1.95 || lv < 0.05) c = theme.seam;
      } else {
        const cu = Math.floor(u);
        const cv = Math.floor(v);
        c = (cu + cv) % 2 ? theme.floorA : theme.floorB;
        const line = theme.pattern === "rubber" ? 0.04 : 0.035;
        if (Math.abs(u - Math.round(u)) < line || Math.abs(v - Math.round(v)) < line) c = theme.seam;
      }
      p.set(x, y, c);
    }
  // The slab's front edges, so the room reads as a block.
  const edge = (x0: number, y0: number, len: number, dir: 1 | -1, base: string) => {
    for (let i = 0; i < len; i++) {
      const x = x0 + i;
      const y = y0 + dir * Math.floor(i / 2);
      for (let t = 0; t < 5; t++) p.set(x, y + t, t < 4 ? base : shade(base, -0.4));
    }
  };
  edge(ox - V * 16, oy + V * 8, U * 16, 1, theme.slabLeft);
  edge(ox + (U - V) * 16, oy + (U + V) * 8, V * 16, -1, theme.slabRight);
  // A thin neon line along the slab's front edges.
  for (let i = 0; i < U * 16; i++) p.set(ox - V * 16 + i, oy + V * 8 + Math.floor(i / 2) + 2, shade(theme.neon, 0.2));
  for (let i = 0; i < V * 16; i++) p.set(ox + (U - V) * 16 + i, oy + (U + V) * 8 - Math.floor(i / 2) + 2, shade(theme.neon, -0.1));
  p.outline(OUT);
  return p;
}
