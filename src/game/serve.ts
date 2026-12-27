import { lerp } from '../engine/math';
import { COURT } from './court';
import type { ServeKind, ShotSpec } from './shots';

/**
 * Serving is two taps. The first picks the serve and throws the ball up; the
 * second, on either button, hits it as it falls. Each serve is struck at its
 * own height: hard high, corner in the middle, lob low. Mistimed, it goes
 * astray: too early flies high, too late comes out low. Leave it alone and it
 * falls, and you throw it again (no fault, as in the rules).
 */

/** Top speed while serving (m/s): walking about before the throw, only shuffling once the ball's in the air. */
export const SERVE_WALK = 2.6;
export const SERVE_SHUFFLE = 0.35;

const TOSS_FROM = 1.0;
const TOSS_SPEED = 4.7;
/** Floatier than real life, for time to see it coming; the same for every ball. */
const TOSS_G = 8.3;

/** Height to strike each serve at, on the way down (m). */
export const STRIKE_HEIGHT: Readonly<Record<ServeKind, number>> = { hardServe: 1.9, cornerServe: 1.6, lobServe: 1.2 };

/** How far a badly mistimed serve (`miss` = 1) goes off at the front wall (m): hit early, hit late. */
const STRAY: Readonly<Record<ServeKind, readonly [number, number]>> = {
  hardServe: [2.2, -0.45],
  cornerServe: [1.8, -0.45],
  lobServe: [0.7, -2.0],
};
const MAX_MISS = 1.6;
/** Up to this mistimed, a serve stays in but is easier to attack; past it, expect a fault. */
export const LOOSE = 0.4;

/** Height of the ball this long after the throw. */
export function tossHeight(t: number): number {
  return TOSS_FROM + TOSS_SPEED * t - 0.5 * TOSS_G * t * t;
}

/** When a falling ball gets down to this height. */
function fallsTo(y: number): number {
  return (TOSS_SPEED + Math.sqrt(TOSS_SPEED * TOSS_SPEED + 2 * TOSS_G * (TOSS_FROM - y))) / TOSS_G;
}

/** The ball starts to come down. */
export const TOSS_PEAK = TOSS_SPEED / TOSS_G;
/** Left alone, the ball reaches the floor. */
export const TOSS_END = fallsTo(0.02);

/** The moment to strike this serve (s after the throw). */
export function strikeTime(kind: ServeKind): number {
  return fallsTo(STRIKE_HEIGHT[kind]);
}

/** Struck this close to the moment (s) is perfect; easier balls are more forgiving. */
export function perfectWindow(assist: number): number {
  return 0.034 + 0.026 * assist;
}

/** How mistimed a strike is: 0 = perfect, about 1 = badly; negative = early, positive = late. */
export function mistiming(kind: ServeKind, t: number, assist: number): number {
  const off = t - strikeTime(kind);
  const miss = Math.max(0, Math.abs(off) - perfectWindow(assist)) / (0.13 + 0.05 * assist);
  return miss === 0 ? 0 : Math.sign(off) * Math.min(MAX_MISS, miss);
}

/** Where a mistimed serve is headed instead. */
export function strayed(kind: ServeKind, spec: ShotSpec, miss: number): ShotSpec {
  const [early, late] = STRAY[kind];
  const m = Math.abs(miss);
  // Squared: a near miss barely strays, so it really does stay in.
  const ty = Math.max(0.2, spec.ty + m * m * (miss < 0 ? early : late));
  // Off the side wall and shorter, too: an easier ball to attack.
  if (spec.kind === 'aim') return { ...spec, ty, xLand: lerp(spec.xLand, COURT.width / 2, 0.45 * Math.min(1, m)), zLand: spec.zLand - 1.2 * m };
  if (spec.kind === 'side') return { ...spec, ty, sy: spec.sy + 0.5 * m };
  return { ...spec, ty };
}

/**
 * How hard the serve makes the return: a multiplier on the receiver's aim
 * error for their first shot. Perfect timing rushes them; a mistimed serve
 * gives them all the time in the world.
 */
export function servePressure(miss: number): number {
  return miss === 0 ? 5 : Math.abs(miss) <= LOOSE ? 0.8 : 0.4;
}

/** Aim error of a serve: tighter than a rally shot when it's timed, loose when it isn't. */
export function serveError(miss: number): number {
  return 0.4 + 1.4 * miss * miss;
}

/**
 * Waiting to serve, the server bounces the ball on the floor with their
 * racquet. It's let go from the hand, then patted back down each time it
 * comes up to the strings.
 */
export const BOUNCE_AFTER = 0.7;
/** Getting the ball back into the hand takes this long (s). */
export const GATHER = 0.18;
/** How high it comes up to the strings (m). */
export const PAT_HEIGHT = 0.62;
const FLOOR = 0.02;
const BOUNCE_G = 9.81;
const LET_GO = Math.sqrt((2 * (TOSS_FROM - FLOOR)) / BOUNCE_G);
const COME_UP = Math.sqrt((2 * (PAT_HEIGHT - FLOOR)) / BOUNCE_G);
const GO_DOWN = 0.17;
const PAT_SPEED = (PAT_HEIGHT - FLOOR) / GO_DOWN - 0.5 * BOUNCE_G * GO_DOWN;
const BOUNCE_PERIOD = GO_DOWN + COME_UP;

/** When the ball hits the floor for the nth time (s after bouncing starts). */
export const nthBounce = (n: number) => LET_GO + (n - 1) * BOUNCE_PERIOD;

/** Height of the bouncing ball, and of the strings waiting for it (they follow it down a little on each pat). */
export function bounceAt(t: number): { y: number; strings: number } {
  const rest = PAT_HEIGHT + 0.03;
  if (t < LET_GO) return { y: TOSS_FROM - 0.5 * BOUNCE_G * t * t, strings: rest };
  const u = (t - LET_GO) % BOUNCE_PERIOD;
  if (u < COME_UP) {
    const left = COME_UP - u;
    return { y: PAT_HEIGHT - 0.5 * BOUNCE_G * left * left, strings: rest };
  }
  const d = u - COME_UP;
  return { y: PAT_HEIGHT - PAT_SPEED * d - 0.5 * BOUNCE_G * d * d, strings: rest - 0.1 * Math.sin((Math.PI * d) / GO_DOWN) };
}

/** How many times it has come back up to the strings. */
export const bouncesBy = (t: number) => Math.max(0, Math.floor((t - LET_GO - COME_UP) / BOUNCE_PERIOD) + 1);

/** What the bouncing ball touched between these two moments. */
export function bounceTouch(from: number, to: number): 'bounce' | 'tap' | null {
  if (from < LET_GO) return to >= LET_GO ? 'bounce' : null;
  const n = (t: number, off: number) => Math.floor((t - LET_GO - off) / BOUNCE_PERIOD);
  if (n(to, 0) > n(from, 0)) return 'bounce';
  return n(to, COME_UP) > n(from, COME_UP) ? 'tap' : null;
}
