import { IsoCanvas, wallSprite } from "./iso";
import type { Pixels } from "./paint";

/**
 * Furniture and wall decorations for the village's isometric interiors:
 * the Mind Temple (library and study), Strength Arena (gym), Spirit Sanctuary
 * and Wealth Kingdom Bank. Everything is drawn from boxes, like the home.
 */
const DARK = "#5e3d24";
const METAL = "#3a3a46";
const BRASS = "#e4c35a";
const BOOKS = ["#c25a5a", "#5b7bc0", "#e0b44e", "#5fa47a", "#8a6aaa", "#d9d2c0", "#c2744a"];

type Arts = Record<string, Pixels>;

// ───────── Mind Temple ─────────

function bookcaseLeft(): Pixels {
  // Against the left wall: the books face +u (the right-hand side on screen).
  const c = new IsoCanvas(0.7, 1.8, 44);
  c.box(0, 0, 0, 0.7, 1.8, 44, DARK);
  for (let shelf = 0; shelf < 3; shelf++)
    for (let i = 0; i < 6; i++) c.box(0.36, 0.08 + i * 0.27, 4 + shelf * 13, 0.3, 0.2, 9 - ((i + shelf) % 3), BOOKS[(i + shelf * 2) % BOOKS.length]);
  return c.done("iso-t-bookcase-l");
}

function readingTable(): Pixels {
  const c = new IsoCanvas(2.2, 1.2, 28);
  for (const [u, v] of [[0.1, 0.1], [2.0, 0.1], [0.1, 1.0], [2.0, 1.0]]) c.box(u, v, 0, 0.12, 0.1, 12, DARK);
  c.box(0, 0, 12, 2.2, 1.2, 2.5, "#b07a48");
  c.box(0.3, 0.3, 14.5, 0.55, 0.45, 1.5, "#c25a5a"); // open book
  c.box(0.9, 0.35, 14.5, 0.5, 0.4, 1.5, "#f2ead0");
  c.box(1.6, 0.2, 14.5, 0.1, 0.1, 9, "#3a3646"); // lamp
  c.box(1.45, 0.1, 23.5, 0.4, 0.3, 3, { top: "#7ad9a0", left: "#4fb27c", right: "#3a8a5e" });
  return c.done("iso-t-table");
}

function counter(base: string, topBase: string, len: number, key: string, extras: (c: IsoCanvas) => void): Pixels {
  const c = new IsoCanvas(len, 0.9, 34);
  c.box(0, 0, 0, len, 0.9, 14, base);
  c.box(-0.05, -0.05, 14, len + 0.1, 1.0, 2.5, topBase);
  extras(c);
  return c.done(key);
}

function globe(): Pixels {
  const c = new IsoCanvas(0.8, 0.8, 34);
  c.box(0.2, 0.2, 0, 0.4, 0.4, 3, DARK);
  c.box(0.35, 0.35, 3, 0.1, 0.1, 14, "#8a5a36");
  c.box(0.1, 0.1, 15, 0.6, 0.6, 12, { top: "#6fb4e0", left: "#3f7fb8", right: "#2f6a9e" });
  c.box(0.25, 0.15, 19, 0.25, 0.1, 5, "#5fa47a");
  return c.done("iso-t-globe");
}

function whiteboard(): Pixels {
  return wallSprite(
    "right",
    44,
    28,
    (r) => {
      r(0, 0, 44, 28, "#8a8f9c");
      r(2, 2, 40, 24, "#f4f6fa");
      r(5, 20, 14, 1, "#5b7bc0");
      r(5, 17, 22, 1, "#5b7bc0");
      r(5, 14, 10, 1, "#c25a5a");
      r(22, 10, 14, 8, "#e0b44e");
      r(24, 12, 10, 1, "#8a6a2e");
      r(24, 15, 6, 1, "#8a6a2e");
      r(5, 6, 30, 1, "#5fa47a");
      r(5, 4, 16, 1, "#5fa47a");
    },
    "iso-t-whiteboard",
  );
}

function painting(): Pixels {
  return wallSprite(
    "left",
    28,
    22,
    (r) => {
      r(0, 0, 28, 22, "#8a5a36");
      r(2, 2, 24, 18, "#9ec8e8");
      r(2, 2, 24, 7, "#6a9a5a");
      r(8, 9, 10, 6, "#f2c14e");
      r(4, 12, 8, 4, "#e0794f");
    },
    "iso-t-painting",
  );
}

// ───────── Strength Arena ─────────

function treadmill(): Pixels {
  // Runs along u, the console at the high-u end.
  const c = new IsoCanvas(2.0, 1.0, 38);
  c.box(0, 0.1, 0, 2.0, 0.8, 5, "#2a2a34");
  c.box(0.1, 0.2, 5, 1.7, 0.6, 1, { top: "#1b1b24", left: "#1b1b24", right: "#1b1b24" });
  c.box(0.15, 0.2, 6, 1.6, 0.04, 1, "#c25a5a");
  c.box(1.75, 0.1, 5, 0.1, 0.1, 30, "#5a5a68");
  c.box(1.75, 0.8, 5, 0.1, 0.1, 30, "#5a5a68");
  c.box(1.65, 0.05, 30, 0.3, 0.9, 5, { top: "#4a6aa8", left: "#26262e", right: "#1b1b24" });
  return c.done("iso-a-treadmill");
}

function dumbbellRack(): Pixels {
  const c = new IsoCanvas(0.8, 3.0, 20);
  c.box(0.05, 0.05, 0, 0.7, 2.9, 7, METAL);
  c.box(0.05, 0.05, 7, 0.7, 2.9, 3, "#4a4a58");
  for (let i = 0; i < 6; i++) {
    c.box(0.15, 0.1 + i * 0.47, 10, 0.5, 0.2, 5, i % 2 ? "#c25a5a" : "#3a3a46");
    c.box(0.15, 0.1 + i * 0.47, 3, 0.5, 0.2, 4, i % 2 ? "#5b7bc0" : "#3a3a46");
  }
  return c.done("iso-a-dbrack");
}

function heavyBag(): Pixels {
  const c = new IsoCanvas(0.9, 0.9, 52);
  c.box(0.05, 0.05, 0, 0.8, 0.8, 4, METAL);
  c.box(0.4, 0.4, 4, 0.1, 0.1, 46, "#5a5a68");
  c.box(0.2, 0.2, 6, 0.5, 0.5, 26, { top: "#d97a5a", left: "#c25a4a", right: "#a04a3a" });
  c.box(0.2, 0.2, 14, 0.5, 0.5, 2, "#f2c14e");
  return c.done("iso-a-bag");
}

function lockers(): Pixels {
  const c = new IsoCanvas(2.4, 0.7, 48);
  c.box(0, 0, 0, 2.4, 0.7, 48, "#5a6a8a");
  for (let i = 0; i < 4; i++) {
    c.box(0.05 + i * 0.6, 0.66, 4, 0.5, 0.06, 40, { top: "#6a7a9a", left: "#7a8aaa", right: "#4a5a7a" });
    c.box(0.45 + i * 0.6, 0.7, 26, 0.06, 0.04, 6, "#d9dce6");
  }
  return c.done("iso-a-lockers");
}

function waterCooler(): Pixels {
  const c = new IsoCanvas(0.6, 0.6, 46);
  c.box(0.05, 0.05, 0, 0.5, 0.5, 26, "#d9dce6");
  c.box(0.12, 0.12, 26, 0.36, 0.36, 18, { top: "#9ad4f2", left: "#7ac0e4", right: "#5aa0c8" });
  c.box(0.25, 0.5, 14, 0.1, 0.1, 3, "#5b7bc0");
  return c.done("iso-a-cooler");
}

function mat(): Pixels {
  const c = new IsoCanvas(2.4, 1.4, 3);
  c.box(0, 0, 0, 2.4, 1.4, 1.5, { top: "#5b7bc0", left: "#4a68a6", right: "#3d5a92" });
  c.box(0.1, 0.1, 1.5, 2.2, 1.2, 0, { top: "#6a8ad0", left: "#6a8ad0", right: "#6a8ad0" });
  return c.done("iso-a-mat");
}

function mirror(): Pixels {
  return wallSprite(
    "right",
    64,
    32,
    (r) => {
      r(0, 0, 64, 32, "#d9dce6");
      r(2, 2, 60, 28, "#a8d4ec");
      for (const a of [8, 24, 40, 54]) r(a, 6, 3, 18, "#e8f6ff");
      r(2, 26, 60, 2, "#c4e6f8");
    },
    "iso-a-mirror",
  );
}

function banner(): Pixels {
  return wallSprite(
    "left",
    30,
    28,
    (r) => {
      r(0, 0, 30, 28, "#5e3d24");
      r(2, 2, 26, 24, "#c25a5a");
      r(12, 6, 6, 16, "#f4f6fa");
      r(8, 12, 14, 4, "#f4f6fa");
    },
    "iso-a-banner",
  );
}

// ───────── Spirit Sanctuary ─────────

function altar(): Pixels {
  const c = new IsoCanvas(2.0, 0.8, 36);
  c.box(0, 0, 0, 2.0, 0.8, 14, "#6b4a2e");
  c.box(-0.05, -0.05, 14, 2.1, 0.9, 2, "#8a5a36");
  c.box(0.85, 0.25, 16, 0.3, 0.3, 14, { top: "#f2c14e", left: "#d9a830", right: "#b88a20" }); // statue
  c.box(0.9, 0.3, 30, 0.2, 0.2, 5, "#f2c14e");
  for (const u of [0.25, 1.55]) {
    c.box(u, 0.3, 16, 0.2, 0.2, 9, "#f4f0e0"); // candles
    c.box(u + 0.08, 0.38, 25, 0.04, 0.04, 3, "#ffb347");
  }
  return c.done("iso-s-altar");
}

function zenRug(): Pixels {
  const c = new IsoCanvas(4, 3.2, 2);
  c.box(0, 0, 0, 4, 3.2, 1, { top: "#8a3a3a", left: "#6e2c2c", right: "#5a2424" });
  c.box(0.25, 0.25, 1, 3.5, 2.7, 0, { top: "#e8d8a8", left: "#e8d8a8", right: "#e8d8a8" });
  c.box(0.7, 0.6, 1, 2.6, 2.0, 0, { top: "#8a3a3a", left: "#8a3a3a", right: "#8a3a3a" });
  return c.done("iso-s-rug");
}

function basin(): Pixels {
  const c = new IsoCanvas(1.4, 1.4, 14);
  c.box(0, 0, 0, 1.4, 1.4, 9, "#7a7a86");
  c.box(0.15, 0.15, 9, 1.1, 1.1, 0, { top: "#6fc4e8", left: "#6fc4e8", right: "#6fc4e8" });
  c.box(0.6, 0.6, 9, 0.2, 0.2, 5, "#9a9aa6");
  return c.done("iso-s-basin");
}

function teaTable(): Pixels {
  const c = new IsoCanvas(1.6, 1.0, 14);
  c.box(0.1, 0.1, 0, 0.15, 0.1, 6, DARK);
  c.box(1.35, 0.1, 0, 0.15, 0.1, 6, DARK);
  c.box(0.1, 0.8, 0, 0.15, 0.1, 6, DARK);
  c.box(1.35, 0.8, 0, 0.15, 0.1, 6, DARK);
  c.box(0, 0, 6, 1.6, 1.0, 2, "#6b4a2e");
  c.box(0.3, 0.3, 8, 0.25, 0.25, 4, "#d9d2c0"); // teapot
  c.box(0.9, 0.3, 8, 0.18, 0.18, 2.5, "#d9d2c0");
  c.box(1.1, 0.6, 8, 0.18, 0.18, 2.5, "#d9d2c0");
  return c.done("iso-s-tea");
}

function stoneLantern(): Pixels {
  const c = new IsoCanvas(0.7, 0.7, 40);
  c.box(0.1, 0.1, 0, 0.5, 0.5, 5, "#8a8f9c");
  c.box(0.25, 0.25, 5, 0.2, 0.2, 14, "#9a9faa");
  c.box(0.1, 0.1, 19, 0.5, 0.5, 9, { top: "#ffd98a", left: "#f2c14e", right: "#c9982e" });
  c.box(0, 0, 28, 0.7, 0.7, 4, "#6a6f7c");
  return c.done("iso-s-lantern");
}

function shoji(): Pixels {
  return wallSprite(
    "right",
    40,
    34,
    (r) => {
      r(0, 0, 40, 34, "#6b4a2e");
      r(2, 2, 36, 30, "#f6efd8");
      for (const a of [12, 25]) r(a, 2, 2, 30, "#6b4a2e");
      for (const b of [11, 22]) r(2, b, 36, 2, "#6b4a2e");
    },
    "iso-s-shoji",
  );
}

function scroll(): Pixels {
  return wallSprite(
    "left",
    18,
    34,
    (r) => {
      r(0, 0, 18, 34, "#6b4a2e");
      r(2, 2, 14, 30, "#f2e8cc");
      r(6, 10, 2, 16, "#26262e");
      r(8, 14, 4, 2, "#26262e");
      r(6, 24, 6, 2, "#26262e");
      r(11, 5, 3, 3, "#c25a5a");
    },
    "iso-s-scroll",
  );
}

// ───────── Wealth Kingdom Bank ─────────

function tellerCounter(): Pixels {
  return counter("#6b4a2e", "#3a2f22", 4.0, "iso-b-counter", (c) => {
    // Brass grille rail and coin stacks.
    c.box(0, 0, 16.5, 4.0, 0.06, 12, { top: BRASS, left: "#c9a53a", right: "#a68a2a" });
    for (let i = 0; i < 4; i++) c.box(0.3 + i * 0.9, 0.3, 16.5, 0.2, 0.2, 2 + i, { top: "#ffe08a", left: BRASS, right: "#c9a53a" });
    c.box(3.2, 0.4, 16.5, 0.5, 0.35, 2, "#c25a5a"); // ledger
  });
}

function safe(): Pixels {
  const c = new IsoCanvas(1.0, 1.0, 30);
  c.box(0, 0, 0, 1.0, 1.0, 28, { top: "#6a7a8a", left: "#5a6a7a", right: "#4a5a6a" });
  c.box(0.1, 0.96, 4, 0.78, 0.06, 20, { top: "#8a9aaa", left: "#7a8a9a", right: "#6a7a8a" });
  c.box(0.4, 1.0, 11, 0.2, 0.05, 6, BRASS);
  return c.done("iso-b-safe");
}

function carCase(): Pixels {
  const c = new IsoCanvas(1.4, 1.0, 34);
  c.box(0, 0, 0, 1.4, 1.0, 10, "#3a3a46");
  c.box(0.1, 0.1, 10, 1.2, 0.8, 0.5, "#d9dce6");
  c.box(0.2, 0.25, 10.5, 0.9, 0.5, 4, { top: "#e0794f", left: "#c25a3a", right: "#a04a2a" }); // little car
  c.box(0.45, 0.28, 14.5, 0.4, 0.44, 3, "#9ad4f2");
  c.box(0.05, 0.05, 11, 1.3, 0.9, 0, { top: "#c4e6f8", left: "#c4e6f8", right: "#c4e6f8" });
  return c.done("iso-b-car");
}

function waitingBench(): Pixels {
  const c = new IsoCanvas(2.4, 0.8, 22);
  c.box(0.1, 0.1, 0, 0.15, 0.6, 8, DARK);
  c.box(2.15, 0.1, 0, 0.15, 0.6, 8, DARK);
  c.box(0, 0, 8, 2.4, 0.8, 3, { top: "#a86a4a", left: "#8a5238", right: "#6e4028" });
  c.box(0, 0, 11, 2.4, 0.15, 10, { top: "#a86a4a", left: "#8a5238", right: "#6e4028" });
  return c.done("iso-b-bench");
}

function vaultDoor(): Pixels {
  return wallSprite(
    "right",
    48,
    48,
    (r) => {
      r(0, 0, 48, 48, "#4a5260");
      for (let a = 0; a < 48; a++)
        for (let b = 0; b < 48; b++) {
          const d = Math.hypot(a - 24, b - 24);
          if (d < 21) r(a, b, 1, 1, d < 17 ? "#8a96a6" : "#aab4c4");
        }
      r(22, 8, 4, 32, "#6a7686");
      r(8, 22, 32, 4, "#6a7686");
      r(20, 20, 8, 8, BRASS);
      r(22, 22, 4, 4, "#c9a53a");
    },
    "iso-b-vault",
  );
}

function wallClock(): Pixels {
  return wallSprite(
    "right",
    20,
    20,
    (r) => {
      r(0, 0, 20, 20, BRASS);
      for (let a = 0; a < 20; a++) for (let b = 0; b < 20; b++) if (Math.hypot(a - 9.5, b - 9.5) < 8) r(a, b, 1, 1, "#f4f0e0");
      r(9, 9, 1, 6, "#26262e");
      r(9, 9, 5, 1, "#26262e");
    },
    "iso-b-clock",
  );
}

function rateBoard(): Pixels {
  return wallSprite(
    "left",
    40,
    28,
    (r) => {
      r(0, 0, 40, 28, "#2a2a34");
      r(2, 2, 36, 24, "#1c3a2c");
      for (let row = 0; row < 4; row++) {
        r(5, 20 - row * 5, 14, 1, "#e8f2e0");
        r(26, 20 - row * 5, 8, 1, row % 2 ? "#7ad9a0" : "#e4c35a");
      }
    },
    "iso-b-rates",
  );
}

export function buildBuildingArt(): Arts {
  const list: Pixels[] = [
    bookcaseLeft(),
    readingTable(),
    counter("#5e3d24", "#8a5a36", 2.6, "iso-t-counter", (c) => {
      c.box(0.3, 0.3, 16.5, 0.5, 0.4, 3, "#c25a5a");
      c.box(0.4, 0.35, 19.5, 0.5, 0.4, 3, "#5b7bc0");
      c.box(1.9, 0.4, 16.5, 0.2, 0.2, 3, BRASS); // bell
    }),
    globe(),
    whiteboard(),
    painting(),
    treadmill(),
    dumbbellRack(),
    heavyBag(),
    lockers(),
    waterCooler(),
    mat(),
    mirror(),
    banner(),
    counter("#3a3a46", "#c25a5a", 2.0, "iso-a-counter", (c) => {
      c.box(0.3, 0.3, 16.5, 0.5, 0.4, 1.5, "#f4f6fa"); // clipboard
      c.box(1.2, 0.35, 16.5, 0.3, 0.3, 5, { top: "#7ad9a0", left: "#4fb27c", right: "#3a8a5e" }); // shaker
    }),
    altar(),
    zenRug(),
    basin(),
    teaTable(),
    stoneLantern(),
    shoji(),
    scroll(),
    tellerCounter(),
    safe(),
    carCase(),
    waitingBench(),
    vaultDoor(),
    wallClock(),
    rateBoard(),
  ];
  // Each sprite registered its own key through `done` / `wallSprite`; return them by key.
  const out: Arts = {};
  const keys = [
    "iso-t-bookcase-l", "iso-t-table", "iso-t-counter", "iso-t-globe", "iso-t-whiteboard", "iso-t-painting",
    "iso-a-treadmill", "iso-a-dbrack", "iso-a-bag", "iso-a-lockers", "iso-a-cooler", "iso-a-mat", "iso-a-mirror", "iso-a-banner", "iso-a-counter",
    "iso-s-altar", "iso-s-rug", "iso-s-basin", "iso-s-tea", "iso-s-lantern", "iso-s-shoji", "iso-s-scroll",
    "iso-b-counter", "iso-b-safe", "iso-b-car", "iso-b-bench", "iso-b-vault", "iso-b-clock", "iso-b-rates",
  ];
  keys.forEach((k, i) => (out[k] = list[i]));
  return out;
}

// ───────── Room upgrades (built as each pillar's building grows) ─────────

const GREEN = { top: "#7ad9a0", left: "#4fb27c", right: "#3a8a5e" };
const SCREEN = { top: "#1c2a44", left: "#5fd0ff", right: "#2a8ab8" };
const GOLD = { top: "#ffe27a", left: "#e4c35a", right: "#b08a2a" };

function readingLamp(): Pixels {
  const c = new IsoCanvas(0.5, 0.5, 48);
  c.box(0.1, 0.1, 0, 0.3, 0.3, 2, METAL);
  c.box(0.21, 0.21, 2, 0.08, 0.08, 34, METAL);
  c.box(0.02, 0.02, 34, 0.46, 0.46, 9, { top: "#fff1b0", left: "#f2c14e", right: "#c9942e" });
  return c.done("iso-up-t-lamp");
}

function codingStation(): Pixels {
  const c = new IsoCanvas(1.8, 1.0, 40);
  for (const [u, v] of [[0.1, 0.1], [1.6, 0.1], [0.1, 0.8], [1.6, 0.8]]) c.box(u, v, 0, 0.1, 0.1, 14, METAL);
  c.box(0, 0, 14, 1.8, 1.0, 2.5, "#2e3444");
  for (let i = 0; i < 3; i++) {
    c.box(0.15 + i * 0.55, 0.15, 16.5, 0.45, 0.08, 15, SCREEN);
    c.box(0.33 + i * 0.55, 0.25, 16.5, 0.1, 0.1, 3, METAL);
  }
  c.box(0.6, 0.55, 16.5, 0.6, 0.25, 1, "#d9d2c0"); // keyboard
  return c.done("iso-up-t-coding");
}

function aiLab(): Pixels {
  const c = new IsoCanvas(1.6, 1.4, 52);
  for (let i = 0; i < 2; i++) {
    c.box(0.05 + i * 0.8, 0.05, 0, 0.7, 0.6, 46, "#2a2e3a");
    for (let row = 0; row < 6; row++) {
      c.dot(0.25 + i * 0.8, 0.65, 8 + row * 6, row % 2 ? "#7ad9a0" : "#5fd0ff");
      c.dot(0.45 + i * 0.8, 0.65, 8 + row * 6, row % 3 ? "#f2c14e" : "#7ad9a0");
    }
  }
  c.box(0.3, 0.85, 0, 1.0, 0.5, 14, "#3a3a46");
  c.box(0.45, 0.9, 14, 0.7, 0.08, 10, { top: "#1c2a44", left: "#b48cff", right: "#7a5ad0" });
  return c.done("iso-up-t-ailab");
}

function kettlebells(): Pixels {
  const c = new IsoCanvas(0.8, 0.5, 14);
  for (let i = 0; i < 3; i++) {
    c.box(0.05 + i * 0.26, 0.12, 0, 0.22, 0.22, 7 - i, "#3a3a46");
    c.box(0.1 + i * 0.26, 0.17, 7 - i, 0.12, 0.12, 3, METAL);
  }
  return c.done("iso-up-a-kettlebells");
}

function pullupRig(): Pixels {
  const c = new IsoCanvas(1.8, 0.9, 46);
  for (const [u, v] of [[0.05, 0.05], [1.65, 0.05], [0.05, 0.75], [1.65, 0.75]]) c.box(u, v, 0, 0.1, 0.1, 42, "#c25a5a");
  c.box(0, 0.05, 42, 1.8, 0.1, 3, METAL);
  c.box(0, 0.75, 42, 1.8, 0.1, 3, METAL);
  c.box(0.6, 0.4, 24, 0.08, 0.08, 18, "#d9d2c0");
  c.box(1.1, 0.4, 24, 0.08, 0.08, 18, "#d9d2c0");
  c.box(0.55, 0.35, 20, 0.18, 0.18, 4, "#5e3d24");
  c.box(1.05, 0.35, 20, 0.18, 0.18, 4, "#5e3d24");
  return c.done("iso-up-a-pullup");
}

function podium(): Pixels {
  const c = new IsoCanvas(1.6, 1.2, 40);
  c.box(0.55, 0.1, 0, 0.5, 1.0, 16, GOLD);
  c.box(0.05, 0.1, 0, 0.5, 1.0, 10, { top: "#e8eef6", left: "#b8c4d2", right: "#8a98aa" });
  c.box(1.05, 0.1, 0, 0.5, 1.0, 7, { top: "#e0a070", left: "#c27a4a", right: "#94582e" });
  c.box(0.7, 0.45, 16, 0.2, 0.2, 6, "#5e3d24");
  c.box(0.62, 0.38, 22, 0.36, 0.36, 8, GOLD); // trophy cup
  return c.done("iso-up-a-podium");
}

function prayerBell(): Pixels {
  const c = new IsoCanvas(0.6, 0.6, 48);
  c.box(0.05, 0.25, 0, 0.1, 0.1, 44, DARK);
  c.box(0.45, 0.25, 0, 0.1, 0.1, 44, DARK);
  c.box(0, 0.22, 44, 0.6, 0.16, 3, DARK);
  c.box(0.18, 0.18, 22, 0.24, 0.24, 18, GOLD);
  c.box(0.27, 0.27, 18, 0.06, 0.06, 4, BRASS);
  return c.done("iso-up-s-bell");
}

function lotusPond(): Pixels {
  const c = new IsoCanvas(1.8, 1.2, 12);
  c.box(0, 0, 0, 1.8, 1.2, 4, { top: "#8a8478", left: "#6a6458", right: "#4e4a40" });
  c.box(0.12, 0.12, 4, 1.56, 0.96, 0.5, { top: "#3f7fb8", left: "#2f6a9e", right: "#2f6a9e" });
  for (const [u, v] of [[0.4, 0.3], [1.0, 0.6], [1.3, 0.25]]) {
    c.box(u, v, 4.5, 0.3, 0.25, 0.5, GREEN);
    c.box(u + 0.08, v + 0.06, 5, 0.14, 0.12, 3, { top: "#ffd6e8", left: "#f2a0c8", right: "#d07aa8" });
  }
  return c.done("iso-up-s-pond");
}

function treeOfLight(): Pixels {
  const c = new IsoCanvas(1.0, 1.0, 64);
  c.box(0.1, 0.1, 0, 0.8, 0.8, 5, { top: "#8a8478", left: "#6a6458", right: "#4e4a40" });
  c.box(0.42, 0.42, 5, 0.16, 0.16, 26, "#8a5a36");
  c.box(0.05, 0.05, 28, 0.9, 0.9, 16, { top: "#b8f0d0", left: "#7ad9a0", right: "#4fb27c" });
  c.box(0.2, 0.2, 44, 0.6, 0.6, 12, { top: "#d8fff0", left: "#9ae8c0", right: "#6fc49a" });
  for (const [u, v, z] of [[0.1, 0.9, 34], [0.9, 0.3, 38], [0.5, 0.95, 46], [0.85, 0.85, 30]]) c.dot(u, v, z, "#fff1b0");
  return c.done("iso-up-s-tree");
}

function coinStacks(): Pixels {
  const c = new IsoCanvas(0.8, 0.6, 20);
  [6, 12, 9, 15].forEach((h, i) => c.box(0.05 + (i % 2) * 0.38, 0.05 + Math.floor(i / 2) * 0.28, 0, 0.3, 0.24, h, GOLD));
  return c.done("iso-up-b-coins");
}

function marketScreen(): Pixels {
  const c = new IsoCanvas(1.0, 0.7, 50);
  c.box(0.4, 0.3, 0, 0.2, 0.2, 22, METAL);
  c.box(0.05, 0.25, 22, 0.9, 0.1, 24, { top: "#1c2a44", left: "#0f1a2e", right: "#2a8ab8" });
  for (let i = 0; i < 5; i++) c.dot(0.15 + i * 0.16, 0.36, 28 + ((i * 7) % 12), i % 2 ? "#7ad9a0" : "#5fd0ff");
  return c.done("iso-up-b-ticker");
}

function goldReserve(): Pixels {
  const c = new IsoCanvas(1.4, 1.0, 30);
  c.box(0, 0, 0, 1.4, 1.0, 10, "#3a3a46");
  for (let row = 0; row < 3; row++) for (let i = 0; i < 3 - row; i++) c.box(0.15 + i * 0.4 + row * 0.2, 0.25, 10 + row * 5, 0.35, 0.5, 5, GOLD);
  return c.done("iso-up-b-gold");
}

/** The upgrade sprites, by key (`iso-up-<id>`). */
export function buildUpgradeArt(): Arts {
  const list = [readingLamp(), codingStation(), aiLab(), kettlebells(), pullupRig(), podium(), prayerBell(), lotusPond(), treeOfLight(), coinStacks(), marketScreen(), goldReserve()];
  const keys = ["t-lamp", "t-coding", "t-ailab", "a-kettlebells", "a-pullup", "a-podium", "s-bell", "s-pond", "s-tree", "b-coins", "b-ticker", "b-gold"];
  return Object.fromEntries(keys.map((k, i) => [`iso-up-${k}`, list[i]]));
}
