import { describe, expect, it } from "vitest";
import { SPOTS, buildVillage } from "@/game/world/village";
import { ROOM, project, unproject } from "@/game/art/iso";
import { ROOMS, roomFree } from "@/game/world/interiors";
import { NEAR_ENOUGH, clearOf, findPath, type Ground, type Point } from "@/game/world/walk";

const open: Ground = { width: 200, height: 200, cell: 8, free: () => true };
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Every point along the way, checked finely. */
function walked(from: Point, path: Point[], check: (p: Point) => void) {
  let a = from;
  for (const b of path) {
    for (let i = 0; i <= 40; i++) check({ x: a.x + ((b.x - a.x) * i) / 40, y: a.y + ((b.y - a.y) * i) / 40 });
    a = b;
  }
}

describe("tap to walk", () => {
  it("goes straight there when nothing is in the way", () => {
    expect(findPath(open, { x: 20, y: 20 }, { x: 171, y: 93 })).toEqual([{ x: 171, y: 93 }]);
  });

  it("walks around a wall without touching it", () => {
    const g = { ...open, free: (x: number, y: number) => !(x > 90 && x < 110 && y < 160) };
    const from = { x: 20, y: 20 };
    const path = findPath(g, from, { x: 180, y: 20 });
    expect(path.length).toBeGreaterThan(1);
    expect(path.at(-1)).toEqual({ x: 180, y: 20 });
    walked(from, path, (p) => expect(g.free(p.x, p.y)).toBe(true));
  });

  it("gets as close as it can to a spot nobody can stand on", () => {
    const g = { ...open, free: (x: number, y: number) => far({ x, y }, { x: 100, y: 100 }) > 30 };
    const end = findPath(g, { x: 20, y: 100 }, { x: 100, y: 100 }).at(-1)!;
    expect(g.free(end.x, end.y)).toBe(true);
    expect(far(end, { x: 100, y: 100 })).toBeLessThan(42);
  });

  it("stays put when already there", () => {
    expect(findPath({ ...open, free: () => false }, { x: 20, y: 20 }, { x: 100, y: 100 })).toEqual([]);
  });

  it("reaches everything in the village that can be used, from the front door of the home", () => {
    const v = buildVillage();
    const boxes = v.colliders.map((c) => ({ left: c.x - c.w / 2, right: c.x + c.w / 2, top: c.y - c.h / 2, bottom: c.y + c.h / 2 }));
    const g: Ground = { width: v.width, height: v.height, cell: 8, free: (x, y) => boxes.every((b) => clearOf(x, y, b)) };
    for (const it of [...v.interact, ...v.npcs.map((n) => ({ ...n, r: 26 }))]) {
      const path = findPath(g, SPOTS.spawn, it);
      const end = path.at(-1) ?? SPOTS.spawn;
      expect(far(end, it), it.id).toBeLessThan(it.r * 0.85);
      walked(SPOTS.spawn, path, (p) => expect(g.free(p.x, p.y), it.id).toBe(true));
    }
  });

  it("reaches everything in every room, from the door you come in by", () => {
    for (const room of Object.values(ROOMS)) {
      const solid = room.furniture.filter((f) => f.solid && f.du && f.dv).map((f) => ({ u0: f.u, v0: f.v, u1: f.u + f.du!, v1: f.v + f.dv! }));
      const blocks = [...(room.blocks ?? []), ...solid];
      const free = (x: number, y: number) => {
        const { u, v } = unproject(x, y);
        return roomFree(blocks, u, v);
      };
      const from = project(room.spawn.u, room.spawn.v);
      const things = [
        ...room.furniture.filter((f) => !f.decor).map((f) => ({ id: f.id, at: f.at, r: f.wall ? 30 : 24 })),
        ...room.npcs.map((n) => ({ id: n.id, at: n, r: 26 })),
        { id: "door", at: room.door.at, r: 22 },
      ];
      for (const t of things) {
        const to = project(t.at.u, t.at.v);
        const end = findPath({ width: ROOM.width, height: ROOM.height, cell: 4, free }, from, to).at(-1) ?? from;
        expect(far(end, to), `${room.scene}: ${t.id}`).toBeLessThan(t.r * NEAR_ENOUGH);
      }
    }
  });
});
