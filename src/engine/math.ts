export type Rng = () => number;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** A PRNG whose state can be saved and restored (match snapshots for online play). */
export interface SeededRng extends Rng {
  getState(): number;
  setState(state: number): void;
}

/** Deterministic PRNG so the simulation can be replayed and networked. */
export function mulberry32(seed: number): SeededRng {
  let a = seed >>> 0;
  const next = (() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as SeededRng;
  next.getState = () => a;
  next.setState = (s) => {
    a = s >>> 0;
  };
  return next;
}

/** Standard normal sample, clamped to ±2.5σ so outliers stay playable. */
export function gaussian(rng: Rng): number {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return clamp(Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v), -2.5, 2.5);
}

export function weightedPick<K extends string>(weights: Record<K, number>, rng: Rng): K {
  const keys = Object.keys(weights) as K[];
  let total = 0;
  for (const k of keys) total += Math.max(0, weights[k]);
  let r = rng() * total;
  for (const k of keys) {
    r -= Math.max(0, weights[k]);
    if (r <= 0) return k;
  }
  return keys[keys.length - 1];
}
