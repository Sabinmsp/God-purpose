export interface Point {
  x: number;
  y: number;
}

/** The floor of a place, as path finding sees it. */
export interface Ground {
  width: number;
  height: number;
  /** Size of a step, in world pixels. */
  cell: number;
  /** Whether the character's feet can be at this point. */
  free: (x: number, y: number) => boolean;
}

/**
 * The way from one point to another around walls and furniture (A*), as a few
 * straight lines. When the exact spot can't be reached (a tap on a tree or the
 * pond) it leads to the closest spot that can. Empty when already there.
 */
export function findPath(g: Ground, from: Point, to: Point): Point[] {
  const cols = Math.ceil(g.width / g.cell);
  const rows = Math.ceil(g.height / g.cell);
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max - 1, Math.floor(v / g.cell)));
  const centre = (i: number): Point => ({ x: ((i % cols) + 0.5) * g.cell, y: (Math.floor(i / cols) + 0.5) * g.cell });
  const start = clamp(from.y, rows) * cols + clamp(from.x, cols);
  const goal = clamp(to.y, rows) * cols + clamp(to.x, cols);

  const known = new Map<number, boolean>();
  const free = (i: number) => {
    let f = known.get(i);
    if (f === undefined) {
      const c = centre(i);
      known.set(i, (f = g.free(c.x, c.y)));
    }
    return f;
  };
  const left = (i: number) => Math.hypot((i % cols) - (goal % cols), Math.floor(i / cols) - Math.floor(goal / cols));

  const cost = new Map<number, number>([[start, 0]]);
  const came = new Map<number, number>();
  const done = new Set<number>();
  const open = new Heap();
  open.push(start, left(start));
  let best = start;
  for (let at = open.pop(); at !== undefined; at = open.pop()) {
    if (done.has(at)) continue;
    done.add(at);
    if (left(at) < left(best)) best = at;
    if (at === goal) break;
    const cx = at % cols;
    const cy = Math.floor(at / cols);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const next = y * cols + x;
        if (done.has(next) || !free(next)) continue;
        // No squeezing diagonally between two corners.
        if (dx && dy && (!free(cy * cols + x) || !free(y * cols + cx))) continue;
        const c = cost.get(at)! + Math.hypot(dx, dy);
        if (c >= (cost.get(next) ?? Infinity)) continue;
        cost.set(next, c);
        came.set(next, at);
        open.push(next, c + left(next));
      }
  }

  const steps: Point[] = [];
  for (let i = best; i !== start; i = came.get(i)!) steps.unshift(centre(i));
  if (best === goal && g.free(to.x, to.y)) {
    if (steps.length) steps[steps.length - 1] = { ...to };
    else steps.push({ ...to });
  }

  // Straighten: skip every corner that can be walked past in a straight line.
  const path: Point[] = [];
  let here = from;
  for (let i = 0; i < steps.length; ) {
    let far = i;
    for (let j = steps.length - 1; j > i; j--)
      if (clear(g, here, steps[j])) {
        far = j;
        break;
      }
    path.push((here = steps[far]));
    i = far + 1;
  }
  return path;
}

function clear(g: Ground, a: Point, b: Point) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2);
  for (let i = 0; i <= n; i++) if (!g.free(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n)) return false;
  return true;
}

/** Smallest-first queue. */
class Heap {
  private items: { id: number; p: number }[] = [];
  push(id: number, p: number) {
    const a = this.items;
    let i = a.push({ id, p }) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (a[up].p <= a[i].p) break;
      [a[up], a[i]] = [a[i], a[up]];
      i = up;
    }
  }
  pop(): number | undefined {
    const a = this.items;
    if (!a.length) return undefined;
    const top = a[0].id;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        let s = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < a.length && a[c].p < a[s].p) s = c;
        if (s === i) break;
        [a[s], a[i]] = [a[i], a[s]];
        i = s;
      }
    }
    return top;
  }
}

/** The character's collision box, measured from the feet (see `Actor.applyMetrics`), with a pixel to spare. */
const HALF_W = 6;
const UP = 7;
const DOWN = 1;

/** Whether feet at (x, y) stay clear of a solid box. */
export const clearOf = (x: number, y: number, b: { left: number; right: number; top: number; bottom: number }) =>
  x + HALF_W <= b.left || x - HALF_W >= b.right || y + DOWN <= b.top || y - UP >= b.bottom;

/** At the end of the way, a thing this many times its own reach away can still be used. */
export const NEAR_ENOUGH = 1.4;
