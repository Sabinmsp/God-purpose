import { inflateSync } from "node:zlib";

/**
 * Rain radar for the board's little world. Pure code: it reads one Bureau of Meteorology radar picture
 * (a small indexed PNG, Berrimah, 64 km range) and says whether it is raining over a place. The picture is outside
 * data: it is size-limited and checked, and nothing in it is ever treated as an instruction.
 *
 * What a radar sees is rain in the air (an estimate of rain rate), not a gauge on the ground, and a picture is a few
 * minutes old. So the service only uses a FRESH picture and falls back to the forecast otherwise.
 * Images are © Bureau of Meteorology (shown in Device Studio); only the derived level (none, light, heavy) is kept.
 */
export interface Radar {
  id: string;
  /** Where the radar stands (Berrimah, Darwin). */
  lat: number;
  lon: number;
  /** Range in km from the centre to the edge of the picture (64 for IDR634, so 128 km across). */
  rangeKm: number;
  size: number;
}
export const BERRIMAH_64: Radar = { id: "IDR634", lat: -12.4575, lon: 130.9253, rangeKm: 64, size: 512 };
/** A picture older than this is not "now" any more. The Bureau publishes one every 5 to 6 minutes. */
export const MAX_AGE_MIN = 20;
/** Only trust places well inside the picture (the edge is the least reliable part). */
export const MAX_DISTANCE_KM = 55;

export interface Png {
  width: number;
  height: number;
  /** One palette index per pixel. */
  pixels: Uint8Array;
  palette: [number, number, number][];
  /** Palette entries that are fully transparent. */
  transparent: Set<number>;
}

const MAX_SIDE = 1024;
const MAX_INFLATED = 2_000_000;

/** Decodes the kind of PNG the Bureau publishes: indexed colour (1, 2, 4 or 8 bits), not interlaced. Anything else throws. */
export function decodePng(buf: Uint8Array): Png {
  const b = Buffer.from(buf);
  if (b.length < 33 || b.length > 500_000 || !b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error("not a png");
  let width = 0, height = 0, depth = 0, colour = -1, interlace = 1;
  let palette: [number, number, number][] = [];
  const transparent = new Set<number>();
  const idat: Buffer[] = [];
  for (let i = 8; i + 8 <= b.length; ) {
    const len = b.readUInt32BE(i);
    const type = b.toString("latin1", i + 4, i + 8);
    const data = b.subarray(i + 8, i + 8 + len);
    if (len > b.length || data.length !== len) throw new Error("truncated png");
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      colour = data[9];
      interlace = data[12];
    } else if (type === "PLTE") {
      palette = [];
      for (let k = 0; k + 2 < data.length; k += 3) palette.push([data[k], data[k + 1], data[k + 2]]);
    } else if (type === "tRNS") {
      data.forEach((a, k) => {
        if (a === 0) transparent.add(k);
      });
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    i += 12 + len;
  }
  if (colour !== 3 || interlace !== 0 || ![1, 2, 4, 8].includes(depth)) throw new Error("unsupported png");
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || !palette.length) throw new Error("bad png size");
  const stride = Math.ceil((width * depth) / 8);
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: MAX_INFLATED });
  if (raw.length !== (stride + 1) * height) throw new Error("bad png data");
  const rows = Buffer.alloc(stride * height);
  const bpp = 1; // indexed colour: one byte per pixel at most, so the "left" byte is the previous byte
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const cur = raw[y * (stride + 1) + 1 + x];
      const left = x >= bpp ? rows[y * stride + x - bpp] : 0;
      const up = y > 0 ? rows[(y - 1) * stride + x] : 0;
      const ul = y > 0 && x >= bpp ? rows[(y - 1) * stride + x - bpp] : 0;
      let v: number;
      if (f === 0) v = cur;
      else if (f === 1) v = cur + left;
      else if (f === 2) v = cur + up;
      else if (f === 3) v = cur + ((left + up) >> 1);
      else if (f === 4) {
        const p = left + up - ul;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - ul);
        v = cur + (pa <= pb && pa <= pc ? left : pb <= pc ? up : ul);
      } else throw new Error("bad png filter");
      rows[y * stride + x] = v & 255;
    }
  }
  const pixels = new Uint8Array(width * height);
  const mask = (1 << depth) - 1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const bit = x * depth;
      pixels[y * width + x] = (rows[y * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & mask;
    }
  return { width, height, pixels, palette, transparent };
}

/** 0 not rain (empty, text, outlines), 1 light (pale blue to blue echoes), 2 heavy (teal, green, yellow, orange, red). */
const LIGHT = ["245,245,255", "180,180,255", "120,120,255", "20,20,255"];
const HEAVY = ["0,216,195", "0,150,144", "0,102,102", "255,255,0", "255,200,0", "255,150,0", "255,100,0", "255,0,0"];
export function echoClass(rgb: [number, number, number]): 0 | 1 | 2 {
  const k = rgb.join(",");
  return LIGHT.includes(k) ? 1 : HEAVY.includes(k) ? 2 : 0;
}

const KM_PER_DEG_LAT = 111.2;
/** Kilometres east and north of the radar. */
export function kmFrom(radar: Radar, lat: number, lon: number): { east: number; north: number } {
  return { east: (lon - radar.lon) * KM_PER_DEG_LAT * Math.cos((radar.lat * Math.PI) / 180), north: (lat - radar.lat) * KM_PER_DEG_LAT };
}
export function distanceKm(radar: Radar, lat: number, lon: number): number {
  const d = kmFrom(radar, lat, lon);
  return Math.hypot(d.east, d.north);
}
/** The picture pixel for a place (the picture's centre is the radar, north is up, size px = 2 x range). */
export function pixelFor(radar: Radar, lat: number, lon: number): { x: number; y: number } {
  const d = kmFrom(radar, lat, lon);
  const pxPerKm = radar.size / (2 * radar.rangeKm);
  return { x: Math.round(radar.size / 2 + d.east * pxPerKm), y: Math.round(radar.size / 2 - d.north * pxPerKm) };
}

export interface RainReading {
  level: 0 | 1 | 2;
  /** How many echo pixels were found around the place (for the explanation). */
  lightPx: number;
  heavyPx: number;
}
/**
 * Is it raining over the place? Looks at a small window (about 2 km each way): a single speck is noise (insects,
 * clutter), so light rain needs a few echo pixels and heavy rain a couple of strong ones.
 */
export function rainAt(png: Png, radar: Radar, lat: number, lon: number, windowKm = 2): RainReading | null {
  if (png.width !== radar.size || png.height !== radar.size) return null;
  if (distanceKm(radar, lat, lon) > MAX_DISTANCE_KM) return null;
  const c = pixelFor(radar, lat, lon);
  const r = Math.max(1, Math.round(windowKm * (radar.size / (2 * radar.rangeKm))));
  const cls = png.palette.map((rgb, i) => (png.transparent.has(i) ? 0 : echoClass(rgb)));
  let lightPx = 0, heavyPx = 0;
  for (let y = c.y - r; y <= c.y + r; y++)
    for (let x = c.x - r; x <= c.x + r; x++) {
      if (x < 0 || y < 0 || x >= png.width || y >= png.height) continue;
      const k = cls[png.pixels[y * png.width + x]];
      if (k === 1) lightPx++;
      else if (k === 2) heavyPx++;
    }
  const level: 0 | 1 | 2 = heavyPx >= 2 ? 2 : lightPx + heavyPx >= 3 ? 1 : 0;
  return { level, lightPx, heavyPx };
}

/** "IDR634.T.202612180019.png" -> the picture's time (UTC, ms). */
export function stampOf(name: string): number | null {
  const m = /^IDR[0-9A-Z]{3}\.T\.(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\.png$/.exec(name);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return Number.isFinite(t) ? t : null;
}
export const isFresh = (stampMs: number, nowMs: number) => nowMs - stampMs <= MAX_AGE_MIN * 60_000 && stampMs - nowMs < 10 * 60_000;
