import { describe, expect, it } from "vitest";
import V from "./journey-vectors.json";
import { DogFsm, type DogState } from "@/components/os/journey/dogFsm";
import { Rng, hash32, seedFromDate } from "@/components/os/journey/rng";
import * as G from "@/components/os/journey/worldGen";
import * as D from "@/components/os/journey/dayNight";
import * as E from "@/components/os/journey/weatherEnv";
import * as P from "@/components/os/journey/particles";

/**
 * Endless Journey must be the SAME world in the browser simulator and on the board. The numbers in
 * journey-vectors.json were produced by this TypeScript; the ESP32 firmware's C++ is tested against the
 * same file (esp32: test/host/journey_test.cpp). If one side drifts, a test fails on that side.
 */
const KINDS = ["palm", "rain", "banana", "fern", "bush"];
const PROPS = ["bench", "lamp", "shelter", "stall", "umbrella", "driftwood", "cafe", "bollard", "pond", "sign", "flowerbed"];
const NAMES: DogState[] = ["walk", "run", "sit", "play", "chase", "stretch", "sleep", "celebrate", "rest"];
const u = (n: number) => n >>> 0;

describe("journey: shared numbers (same on the board)", () => {
  it("hash32", () => {
    for (const [a, b, c, out] of V.hash) expect(hash32(a, b, c)).toBe(out);
  });
  it("Rng stream", () => {
    for (const row of V.rng) {
      const r = new Rng(row[0]);
      for (let i = 1; i <= 5; i++) expect(r.next()).toBe(row[i]);
      for (let i = 6; i <= 10; i++) expect(r.below(100)).toBe(row[i]);
    }
  });
  it("seed from a date", () => {
    for (const [y, m, d, out] of V.seedDate) expect(seedFromDate(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`)).toBe(out);
  });
  it("noise, the far layer and the low layer of every place", () => {
    for (const [sd, layer, x, cell, out] of V.noise) expect(G.noise1(sd, layer, x, cell)).toBe(out);
    for (const [sd, x, b, far, low] of V.far) expect([G.farTopOf(sd, x, G.BIOMES[b]), G.hillTopOf(sd, x, G.BIOMES[b])]).toEqual([far, low]);
    for (const [sd, xp, xw, far, low] of V.farblend) expect([G.farTop(sd, xp, xw), G.hillTop(sd, 31, xw)]).toEqual([far, low]);
  });
  it("props, boats and buildings", () => {
    for (const [sd, cell, b, any, x, y, kind] of V.prop) {
      const p = G.propInCell(sd, cell, G.BIOMES[b]);
      expect(p ? [1, p.x, p.y, PROPS.indexOf(p.kind)] : [0, 0, 0, 0]).toEqual([any, x, y, kind]);
    }
    for (const [sd, cell, any, x, kind, row] of V.boat) {
      const b = G.boatInCell(sd, cell);
      expect(b ? [1, b.x, b.kind, b.row] : [0, 0, 0, 0]).toEqual([any, x, kind, row]);
    }
    for (const [sd, cell, any, x, w, h, tone] of V.building) {
      const b = G.buildingInCell(sd, cell);
      expect(b ? [1, b.x, b.w, b.h, b.tone] : [0, 0, 0, 0, 0]).toEqual([any, x, w, h, tone]);
    }
  });
  it("trees and details", () => {
    for (const [sd, layer, cell, b, any, x, kind, size] of V.tree) {
      const t = G.treeInCell(sd, layer as 0 | 1, cell, G.BIOMES[b]);
      expect(t ? 1 : 0).toBe(any);
      if (t) expect([t.x, KINDS.indexOf(t.kind), t.size]).toEqual([x, kind, size]);
    }
    for (const [sd, cell, any, x, y, kind, colour] of V.detail) {
      const d = G.detailInCell(sd, cell);
      expect(d ? 1 : 0).toBe(any);
      if (d) expect([d.x, d.y, ["flower", "rock", "tuft"].indexOf(d.kind), d.colour]).toEqual([x, y, kind, colour]);
    }
  });
  it("clouds, weather, environments", () => {
    for (const [sd, i, y, size, speed, phase] of V.cloud) expect(G.cloudSpec(sd, i)).toEqual({ y, size, speed, phase });
    for (const [sd, cell, any, x, y, w] of V.puddle) {
      const p = G.puddleInCell(sd, cell);
      expect(p ? [1, p.x, p.y, p.w] : [0, 0, 0, 0]).toEqual([any, x, y, w]);
    }
    for (const [sd, z, , b] of V.zone) expect(G.BIOMES.indexOf(G.biomeOfZone(sd, z))).toBe(b);
    for (const [sd, xw, season, , r1, g1, b1, r2, g2, b2] of V.palette) {
      const p = G.paletteAt(sd, xw, season ? "dry" : "wet");
      expect([p.grassTop, p.leafA].flatMap((c) => c.map(Math.round))).toEqual([r1, g1, b1, r2, g2, b2]);
    }
  });
  it("day and night follow the real sunrise and sunset", () => {
    for (const [m, sr, ss, night, tr, tg, tb, br, bg, bb, prog, glow, rest] of V.day) {
      const k = D.skyFor(m, sr, ss);
      expect(Math.round(k.night * 1000)).toBe(night);
      expect([...k.top, ...k.bottom].map(Math.round)).toEqual([tr, tg, tb, br, bg, bb]);
      expect(Math.round(D.sunProgress(m, sr, ss) * 1000)).toBe(prog);
      expect(Math.round(D.sunsetGlow(m, ss) * 1000)).toBe(glow);
      expect(D.isRestTime(m, sr, ss) ? 1 : 0).toBe(rest);
    }
  });
  it("real weather becomes smooth scene numbers", () => {
    for (const [cloud, rain, storm, windKmh, windDir, c, r, st, w, dir] of V.env) {
      const t = E.envFromWeather({ tempC: 20, cloud, rain: rain as 0 | 1 | 2, storm: Boolean(storm), windKmh, windDir, sunrise: 360, sunset: 1100, ageMin: 0, stale: false });
      expect([Math.round(t.cloud * 1000), Math.round(t.rain * 1000), Math.round(t.storm * 1000), Math.round(t.wind * 1000), t.dir]).toEqual([c, r, st, w, dir]);
    }
    const heavy = E.envFromWeather({ tempC: 20, cloud: 100, rain: 2, storm: false, windKmh: 40, windDir: 270, sunrise: 360, sunset: 1100, ageMin: 0, stale: false });
    let e: E.Env = E.CALM;
    for (let i = 0; i < 60; i++) e = E.stepEnv(e, heavy, 100);
    expect([1, ...[e.cloud, e.rain, e.storm, e.wind, e.wet].map((x) => Math.round(x * 1000)), e.dir]).toEqual(V.blend[0]);
    for (let i = 0; i < 40; i++) e = E.stepEnv(e, E.envFromWeather(null), 100);
    expect([2, ...[e.cloud, e.rain, e.storm, e.wind, e.wet].map((x) => Math.round(x * 1000)), e.dir]).toEqual(V.blend[1]);
  });
  it("particles are pure functions of seed, index and time", () => {
    for (const [sd, i, t100, kind, x, y, flag] of V.particle) {
      const t = t100 / 100;
      const tt = [999.9, 0, 1.5, 12.25].find((v) => Math.round(v * 100) === t100) ?? t;
      const p = kind === 0 ? P.drop(sd, i, tt, 0.2) : kind === 1 ? P.leaf(sd, i, tt, tt * 0.8, -1) : P.firefly(sd, i, tt);
      expect([Math.round(p.x * 100), Math.round(p.y * 100)]).toEqual([x, y]);
      const f = kind === 1 ? (p as ReturnType<typeof P.leaf>).flip : kind === 2 ? (p as ReturnType<typeof P.firefly>).on : false;
      expect(f ? 1 : 0).toBe(flag);
    }
  });
  it("the dog behaves identically for the same seed", () => {
    for (const [sd, sc, steps, checksum, dist, last] of V.fsm) {
      const f = new DogFsm(sd);
      let h = 2166136261, d = 0;
      for (let i = 0; i < steps; i++) {
        const sp = f.update(1000 + i * 100, {
          celebrating: sc === 2 && i >= 2000 && i < 2060,
          sleeping: sc === 2 && i >= 2400 && i < 2600,
          calm: sc === 2 && i >= 500 && i < 1500,
          hasBall: sc !== 1,
          butterfly: sc === 1,
          birds: sc === 4 && i % 400 < 150,
          hot: sc === 0 || sc === 4,
          atCamp: (sc === 2 && ((i >= 800 && i < 1500) || (i >= 2400 && i < 2600))) || (sc === 3 && ((i >= 800 && i < 1500) || (i >= 2100 && i < 2600))),
          shelter: (sc === 3 ? (i >= 500 && i < 1500 ? 1 : i >= 2000 && i < 2600 ? 2 : 0) : 0) as 0 | 1 | 2,
        });
        h = u(Math.imul(h ^ NAMES.indexOf(f.state), 16777619));
        d += Math.trunc(sp);
      }
      expect([h, d, NAMES.indexOf(f.state)]).toEqual([checksum, dist, last]);
    }
  });
});

describe("journey: rules of the world", () => {
  it("every round visits all four places once, and no place follows itself", () => {
    for (const seed of [1, 99, 12345, 4000000000]) {
      for (let round = -6; round < 30; round++) {
        const four = [0, 1, 2, 3].map((i) => G.biomeOfZone(seed, round * 4 + i));
        expect([...four].sort()).toEqual([...G.BIOMES].sort());
      }
      for (let z = -60; z < 120; z++) expect(G.biomeOfZone(seed, z + 1)).not.toBe(G.biomeOfZone(seed, z));
    }
  });
  it("Darwin has two seasons: the Wet from November to April, the Dry from May to October", () => {
    expect([1, 2, 3, 4, 11, 12].map(G.seasonOfMonth)).toEqual(Array(6).fill("wet"));
    expect([5, 6, 7, 8, 9, 10].map(G.seasonOfMonth)).toEqual(Array(6).fill("dry"));
    const wet = G.paletteAt(7, 600, "wet", "botanic"), dry = G.paletteAt(7, 600, "dry", "botanic");
    expect(dry.grass[0]).toBeGreaterThan(wet.grass[0]); // the grass turns golden
    expect(dry.far).toEqual(wet.far); // the sea does not
  });
  it("the dog stops to watch birds, and lies in the shade more on a hot day", () => {
    const calm = { celebrating: false, sleeping: false, calm: false, hasBall: false, butterfly: false, birds: false, hot: false, atCamp: false, shelter: 0 as 0 | 1 | 2 };
    const count = (hot: boolean, birds: boolean) => {
      const f = new DogFsm(21);
      let rest = 0, sits = 0, was = "";
      for (let i = 0; i < 60000; i++) {
        f.update(i * 100, { ...calm, hot, birds });
        if (f.state !== was) {
          if (f.state === "rest") rest++;
          if (f.state === "sit") sits++;
          was = f.state;
        }
      }
      return { rest, sits };
    };
    expect(count(true, false).rest).toBeGreaterThan(count(false, false).rest);
    expect(count(false, true).sits).toBeGreaterThan(count(false, false).sits);
  });
  it("the camp comes back every CAMP_PERIOD and the camera can rest exactly on it", () => {
    for (const k of [-2, 0, 1, 7]) {
      expect(G.nextCampIndex(G.campCamera(k))).toBe(k);
      expect(G.campCamera(k + 1) - G.campCamera(k)).toBe(G.CAMP_PERIOD);
    }
  });
  it("real life overrides: celebrating, then sleeping goes home before resting", () => {
    const f = new DogFsm(5);
    const ctx = { celebrating: false, sleeping: false, calm: false, hasBall: true, butterfly: false, birds: false, hot: false, atCamp: false, shelter: 0 as 0 | 1 | 2 };
    f.update(0, ctx);
    f.update(100, { ...ctx, celebrating: true });
    expect(f.state).toBe("celebrate");
    expect(f.update(200, { ...ctx, sleeping: true, atCamp: false })).toBeGreaterThan(0);
    expect(f.state).toBe("run"); // hurries home first
    expect(f.update(300, { ...ctx, sleeping: true, atCamp: true })).toBe(0);
    expect(f.state).toBe("sleep");
    f.update(400, { ...ctx, calm: true, atCamp: true });
    expect(f.state).toBe("sit");
  });
  it("a long walk visits every state that is allowed (and never play without a ball)", () => {
    const seen = new Set<string>();
    const f = new DogFsm(77);
    for (let i = 0; i < 20000; i++) {
      f.update(i * 100, { celebrating: false, sleeping: false, calm: false, hasBall: false, butterfly: false, birds: false, hot: false, atCamp: false, shelter: 0 });
      seen.add(f.state);
    }
    expect([...seen].sort()).toEqual(["rest", "run", "sit", "stretch", "walk"]);
  });
  it("a thunderstorm sends the dog home and into its house; heavy rain sits it under a roof", () => {
    const ctx = { celebrating: false, sleeping: false, calm: false, hasBall: true, butterfly: false, birds: false, hot: false, atCamp: false, shelter: 2 as 0 | 1 | 2 };
    const f = new DogFsm(9);
    expect(f.update(0, ctx)).toBeGreaterThan(0);
    expect(f.update(100, { ...ctx, atCamp: true })).toBe(0);
    expect(f.state).toBe("sleep");
    f.update(200, { ...ctx, atCamp: true, shelter: 1 });
    expect(f.state).toBe("sit");
    f.update(300, { ...ctx, atCamp: true, shelter: 0 });
    expect(f.state).toBe("stretch"); // the weather cleared: a stretch, then back to normal
  });
});
