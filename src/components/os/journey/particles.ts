/**
 * ParticleSystem: rain, leaves and fireflies without storing a single particle. Each one is a pure
 * function of (seed, index, time), so there is nothing to allocate or update and the same code runs
 * on the board (src/journey/particles.h). The scene decides HOW MANY to draw (rain 45 at most,
 * leaves 14, fireflies 8).
 */
import { floorMod, hash32 } from "./rng";

export const MAX_DROPS = 45, MAX_LEAVES = 14, MAX_FIREFLIES = 8;

/** A raindrop: x, y in screen pixels (the drop is drawn 1 wide, 5 tall). `slant` is pixels sideways per pixel fallen. */
export function drop(seed: number, i: number, t: number, slant: number): { x: number; y: number } {
  const x0 = hash32(seed, 50, i) % 150, y0 = hash32(seed, 51, i) % 250;
  const y = floorMod(y0 + t * 170 + i * 13, 250) - 8;
  return { x: x0 - 8 + y * slant, y };
}

/**
 * A leaf blown across the screen: drifts with the wind, falls slowly, wobbles. `dir` is +1 (to the right) or -1.
 * `windT` is the time the wind has been blowing, weighted by its strength (the scene adds up dt * (0.5 + wind)),
 * so a change in the wind speeds leaves up smoothly instead of making them jump.
 */
export function leaf(seed: number, i: number, t: number, windT: number, dir: 1 | -1): { x: number; y: number; flip: boolean } {
  const h = hash32(seed, 90, i);
  const vy = 8 + ((h >>> 20) % 12);
  const x = floorMod((h % 190) + (16 + ((h >>> 16) % 22)) * windT * dir, 190) - 25;
  const y = floorMod(((h >>> 8) % 240) + vy * t, 250) - 5 + Math.sin(t * 2.2 + i) * 6;
  return { x, y, flip: Math.floor(t * 3 + i) % 2 === 0 };
}

/** A firefly: wanders slowly near the ground and glows on and off. */
export function firefly(seed: number, i: number, t: number): { x: number; y: number; on: boolean } {
  const h = hash32(seed, 95, i);
  return { x: 8 + (h % 120) + Math.sin(t * 0.7 + i) * 10, y: 160 + ((h >>> 8) % 60) + Math.cos(t * 0.9 + i * 2) * 6, on: floorMod(t * 1.3 + i * 0.37, 1) < 0.55 };
}
