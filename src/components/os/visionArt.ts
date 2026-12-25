/**
 * Pixel-art scenery for the living vision board: one small picture for each of your purposes. Only rectangles,
 * discs and triangles are used, exactly like the rest of the world, so every line has a twin in the firmware
 * (src/world_scene.h) when it is ported. Each picture is about 38 px wide and at most 42 px tall, stands on the
 * line y, and starts at x. `lit` turns windows and screens on (evening and night).
 */
import type { FactorId } from "@/lib/shared/lifeos/purpose";

type Rgb = [number, number, number];
export interface Ink {
  rect: (x: number, y: number, w: number, h: number, c: string) => void;
  disc: (cx: number, cy: number, r: number, c: string) => void;
  tri: (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: string) => void;
  /** Turns a colour into what is drawn (day and night tint, haze). */
  shade: (c: Rgb) => string;
}

export const ART_W = 38;
export const ART_H = 42;
const WINDOW = "#ffd98a";

const STONE: Rgb = [214, 206, 190], STONE_D: Rgb = [176, 168, 152], SLATE: Rgb = [92, 104, 132], WOOD: Rgb = [146, 98, 58], WOOD_D: Rgb = [104, 68, 40];
const WHITE: Rgb = [244, 242, 236], GLASS: Rgb = [158, 206, 236], GREEN: Rgb = [58, 140, 84], GREEN_L: Rgb = [92, 176, 104], RED: Rgb = [196, 72, 64];

/** A university: steps, four columns, a pediment and a flag. */
function university({ rect, tri, disc, shade }: Ink, x: number, y: number) {
  rect(x, y - 3, 38, 3, shade(STONE_D));
  rect(x + 2, y - 5, 34, 2, shade(STONE));
  rect(x + 4, y - 23, 30, 18, shade(STONE));
  for (const cx of [6, 14, 22, 30]) rect(x + cx, y - 23, 2, 18, shade(WHITE));
  rect(x + 17, y - 14, 4, 9, shade(SLATE));
  tri(x, y - 23, x + 19, y - 34, x + 38, y - 23, shade(SLATE));
  disc(x + 19, y - 27, 2, shade([232, 190, 76]));
  rect(x + 19, y - 42, 1, 8, shade([110, 110, 120]));
  rect(x + 20, y - 42, 6, 3, shade(RED));
}

/** A developer's workspace: a desk, a laptop with a glowing screen, a lamp and a plant. */
function workspace({ rect, tri, disc, shade }: Ink, x: number, y: number, lit: boolean) {
  rect(x + 1, y - 13, 36, 3, shade(WOOD));
  rect(x + 3, y - 10, 2, 10, shade(WOOD_D));
  rect(x + 33, y - 10, 2, 10, shade(WOOD_D));
  rect(x + 9, y - 15, 17, 2, shade([150, 154, 164]));
  rect(x + 11, y - 29, 13, 14, shade([40, 44, 58]));
  rect(x + 12, y - 28, 11, 12, lit ? "#8fb8ff" : shade([112, 152, 226]));
  rect(x + 13, y - 26, 6, 1, shade([236, 240, 255]));
  rect(x + 13, y - 24, 8, 1, shade([236, 240, 255]));
  rect(x + 13, y - 22, 4, 1, shade([236, 240, 255]));
  rect(x + 30, y - 29, 1, 15, shade([70, 70, 80]));
  tri(x + 26, y - 29, x + 35, y - 29, x + 30, y - 34, shade([230, 120, 70]));
  if (lit) rect(x + 27, y - 28, 7, 1, "#ffe9a8");
  rect(x + 3, y - 18, 6, 5, shade([196, 112, 72]));
  disc(x + 4, y - 21, 3, shade(GREEN));
  disc(x + 8, y - 22, 3, shade(GREEN_L));
}

/** Your own business: a small shop with a striped awning, a sign and an open door. */
function business({ rect, tri, shade }: Ink, x: number, y: number, lit: boolean) {
  rect(x + 3, y - 22, 32, 22, shade([232, 214, 178]));
  for (let i = 0; i < 9; i++) rect(x + 1 + i * 4, y - 26, 4, 5, shade(i % 2 ? WHITE : RED));
  rect(x + 8, y - 36, 22, 8, shade([60, 66, 86]));
  rect(x + 10, y - 34, 18, 4, shade([236, 190, 80]));
  rect(x + 14, y - 33, 2, 2, shade([60, 66, 86]));
  rect(x + 18, y - 33, 2, 2, shade([60, 66, 86]));
  rect(x + 22, y - 33, 2, 2, shade([60, 66, 86]));
  rect(x + 15, y - 14, 8, 14, shade(WOOD_D));
  rect(x + 5, y - 17, 8, 8, lit ? WINDOW : shade(GLASS));
  rect(x + 25, y - 17, 8, 8, lit ? WINDOW : shade(GLASS));
  tri(x + 30, y - 36, x + 30, y - 42, x + 36, y - 39, shade([80, 176, 120]));
  rect(x + 30, y - 36, 1, 6, shade([90, 90, 100]));
}

/** Your future home: a cottage with a chimney, lit windows and a little tree. */
function home({ rect, tri, disc, shade }: Ink, x: number, y: number, lit: boolean) {
  rect(x + 4, y - 17, 28, 17, shade([236, 198, 150]));
  tri(x, y - 17, x + 18, y - 33, x + 36, y - 17, shade([176, 78, 66]));
  rect(x + 26, y - 32, 4, 10, shade([140, 90, 74]));
  rect(x + 15, y - 11, 6, 11, shade(WOOD_D));
  rect(x + 7, y - 13, 6, 6, lit ? WINDOW : shade(GLASS));
  rect(x + 23, y - 13, 6, 6, lit ? WINDOW : shade(GLASS));
  rect(x + 35, y - 9, 2, 9, shade(WOOD_D));
  disc(x + 36, y - 13, 5, shade(GREEN));
  rect(x, y - 2, 4, 2, shade(GREEN_L));
}

/** Strength: a small gym with a dumbbell on its wall, and a trail marker and tree beside it. */
function strength({ rect, disc, shade }: Ink, x: number, y: number) {
  rect(x + 1, y - 20, 24, 20, shade(SLATE));
  rect(x, y - 22, 26, 3, shade([66, 74, 96]));
  rect(x + 4, y - 17, 18, 9, shade(WHITE));
  rect(x + 7, y - 13, 12, 2, shade([60, 66, 80]));
  rect(x + 5, y - 16, 3, 8, shade([60, 66, 80]));
  rect(x + 18, y - 16, 3, 8, shade([60, 66, 80]));
  rect(x + 11, y - 7, 4, 7, shade(WOOD_D));
  rect(x + 31, y - 16, 1, 16, shade(WOOD_D));
  rect(x + 31, y - 16, 7, 4, shade(GREEN));
  rect(x + 32, y - 15, 4, 1, shade(WHITE));
  disc(x + 29, y - 24, 5, shade(GREEN_L));
  rect(x + 28, y - 20, 2, 5, shade(WOOD_D));
}

/** Faith: a quiet sunrise over a low hill, with a bench on top. */
function faith({ rect, tri, disc, shade }: Ink, x: number, y: number) {
  disc(x + 19, y - 13, 9, shade([255, 214, 120]));
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.12 + (0.76 * i) / 6);
    const dx = Math.cos(a), dy = -Math.sin(a);
    rect(x + 19 + dx * 13 - 0.5, y - 13 + dy * 13 - 0.5, 1, 1, shade([255, 226, 150]));
    rect(x + 19 + dx * 16 - 0.5, y - 13 + dy * 16 - 0.5, 1, 1, shade([255, 226, 150]));
  }
  tri(x - 2, y, x + 19, y - 15, x + 40, y, shade([70, 128, 86]));
  rect(x + 14, y - 15, 10, 1, shade(WOOD_D));
  rect(x + 14, y - 14, 1, 2, shade(WOOD_D));
  rect(x + 23, y - 14, 1, 2, shade(WOOD_D));
}

/** Draws the picture for one purpose. */
export function drawVision(id: FactorId, ink: Ink, x: number, y: number, lit: boolean) {
  if (id === "education") university(ink, x, y);
  else if (id === "macbook") workspace(ink, x, y, lit);
  else if (id === "career") business(ink, x, y, lit);
  else if (id === "freedom") home(ink, x, y, lit);
  else if (id === "health") strength(ink, x, y);
  else faith(ink, x, y);
}
