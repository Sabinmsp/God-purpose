/**
 * Seeded random numbers for Endless Journey. Integer-only, so the browser simulator and the
 * ESP32 (src/journey/rng.h) give the SAME numbers for the same seed. That is what lets you design
 * a world in the simulator and see the same trees and weather on the board.
 */
export const u32 = (n: number) => n >>> 0;

/** Mix three integers into one well-spread 32-bit number. Pure: same inputs, same output. */
export function hash32(a: number, b: number, c: number): number {
  let h = u32(Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35));
  h = u32(h ^ (h >>> 15));
  h = u32(Math.imul(h, 0x2c1b3c6d));
  h = u32(h ^ (h >>> 12));
  h = u32(Math.imul(h, 0x297a2d39));
  h = u32(h ^ (h >>> 15));
  return h;
}

/** Floor division and modulo that behave the same for negative numbers in JS and C++. */
export const floorDiv = (a: number, b: number) => Math.floor(a / b);
export const floorMod = (a: number, b: number) => a - Math.floor(a / b) * b;

/** A small stream of random numbers (xorshift32). Used for timing of events like birds. */
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = u32(hash32(seed, 0x51ed, 7)) || 1;
  }
  next(): number {
    let x = this.s;
    x = u32(x ^ (x << 13));
    x = u32(x ^ (x >>> 17));
    x = u32(x ^ (x << 5));
    this.s = x;
    return x;
  }
  /** Integer in [0, n). */
  below(n: number): number {
    return this.next() % n;
  }
  /** Integer in [lo, hi]. */
  range(lo: number, hi: number): number {
    return lo + this.below(hi - lo + 1);
  }
}

/** A day number from "YYYY-MM-DD", used as the world's seed so a given day always has the same world. */
export function seedFromDate(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return u32(hash32(y || 2026, m || 1, d || 1));
}
