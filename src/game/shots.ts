import { BALL_RADIUS, WALL_RESTITUTION, type BallPhysics } from './ball';
import { COURT } from './court';
import { clamp, gaussian, type Rng } from '../engine/math';

export type ServeKind = 'lobServe' | 'hardServe' | 'cornerServe';
export type ShotKind = 'drive' | 'crossDrive' | 'kill' | 'crossKill' | 'boast' | 'drop' | 'crossDrop' | 'lob' | 'crossLob' | ServeKind;
export type RallyShot = Exclude<ShotKind, ServeKind>;
export type ShotButton = 'hard' | 'soft';

export const RALLY_SHOTS: readonly RallyShot[] = ['drive', 'crossDrive', 'kill', 'crossKill', 'boast', 'drop', 'crossDrop', 'lob', 'crossLob'];
export const SERVES: readonly ServeKind[] = ['lobServe', 'hardServe', 'cornerServe'];

export function isServe(kind: ShotKind): kind is ServeKind {
  return (SERVES as readonly ShotKind[]).includes(kind);
}

export const SHOT_LABEL: Record<ShotKind, string> = {
  drive: 'DRIVE',
  crossDrive: 'CROSS-COURT',
  kill: 'KILL',
  crossKill: 'CROSS KILL',
  boast: 'BOAST',
  drop: 'DROP',
  crossDrop: 'CROSS DROP',
  lob: 'LOB',
  crossLob: 'CROSS LOB',
  lobServe: 'LOB SERVE',
  hardServe: 'HARD SERVE',
  cornerServe: 'CORNER SERVE',
};

/** Rally shot aimed by where it should first land, via a front-wall height. */
export interface AimSpec {
  kind: 'aim';
  xLand: number;
  zLand: number;
  ty: number;
  err: number;
}

/** Boast: off the nearer side wall first, onto the front wall at (tx, ty). */
export interface BoastSpec {
  kind: 'boast';
  wall: 'left' | 'right';
  tx: number;
  ty: number;
  hspeed: number;
  err: number;
}

/**
 * Corner serve: front wall at height ty, then into the far side wall at depth
 * sz and height sy, so it comes off the wall low into the back corner.
 */
export interface SideSpec {
  kind: 'side';
  wall: 'left' | 'right';
  ty: number;
  sz: number;
  sy: number;
  err: number;
}

export type ShotSpec = AimSpec | BoastSpec | SideSpec;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Launch {
  vx: number;
  vy: number;
  vz: number;
}

const W = COURT.width;
const MAX_SPEED = 26;
/**
 * Highest any shot may fly (m). It also limits how hard a ball can come down,
 * so even the bounciest ball can't bounce out of court over the back wall.
 */
const MAX_APEX = 5.0;

export function isOnLeft(x: number): boolean {
  return x < W / 2;
}

/**
 * Direction held at contact picks the shot. "Cross" = pushing toward the far
 * side of the court from where the ball is; "back" = away from the front wall,
 * "forward" = toward it.
 */
export function chooseShot(button: ShotButton, mx: number, mz: number, ballX: number): RallyShot {
  const cross = isOnLeft(ballX) ? mx > 0.35 : mx < -0.35;
  const back = mz > 0.35;
  if (button === 'hard') {
    if (back) return 'boast';
    if (mz < -0.35) return cross ? 'crossKill' : 'kill';
    return cross ? 'crossDrive' : 'drive';
  }
  if (back) return cross ? 'crossLob' : 'lob';
  return cross ? 'crossDrop' : 'drop';
}

/**
 * Serve choice: soft = high lob serve (safe), hard = low fast serve that only
 * just clears the service line (risky), back + either = corner serve.
 */
export function chooseServe(button: ShotButton, mz: number): ServeKind {
  if (mz > 0.35) return 'cornerServe';
  return button === 'hard' ? 'hardServe' : 'lobServe';
}

export function intentForServe(kind: ServeKind): { button: ShotButton; mx: number; mz: number } {
  if (kind === 'cornerServe') return { button: 'hard', mx: 0, mz: 1 };
  return { button: kind === 'hardServe' ? 'hard' : 'soft', mx: 0, mz: 0 };
}

/** The intent (button + direction) that produces a given shot. Used by the CPU. */
export function intentForShot(kind: RallyShot, ballX: number): { button: ShotButton; mx: number; mz: number } {
  const cross = isOnLeft(ballX) ? 1 : -1;
  switch (kind) {
    case 'drive': return { button: 'hard', mx: 0, mz: 0 };
    case 'crossDrive': return { button: 'hard', mx: cross, mz: 0 };
    case 'kill': return { button: 'hard', mx: 0, mz: -1 };
    case 'crossKill': return { button: 'hard', mx: cross, mz: -1 };
    case 'boast': return { button: 'hard', mx: 0, mz: 1 };
    case 'drop': return { button: 'soft', mx: 0, mz: 0 };
    case 'crossDrop': return { button: 'soft', mx: cross, mz: 0 };
    case 'lob': return { button: 'soft', mx: 0, mz: 1 };
    case 'crossLob': return { button: 'soft', mx: cross, mz: 1 };
  }
}

export function shotSpec(kind: ShotKind, bx: number, bz: number): ShotSpec {
  const onLeft = isOnLeft(bx);
  const near = (d: number) => (onLeft ? d : W - d);
  const far = (d: number) => (onLeft ? W - d : d);
  const lobHeight = Math.min(4.0, 2.8 + bz * 0.13);
  switch (kind) {
    case 'drive': return { kind: 'aim', xLand: near(0.35), zLand: 7.6, ty: 1.9, err: 0.1 };
    case 'crossDrive': return { kind: 'aim', xLand: far(1.0), zLand: 7.4, ty: 1.95, err: 0.12 };
    // Hard and just over the tin, so it's down for the second time early. Mistime it and it's in the tin.
    case 'kill': return { kind: 'aim', xLand: near(0.4), zLand: 3.3, ty: 0.7, err: 0.17 };
    case 'crossKill': return { kind: 'aim', xLand: far(0.8), zLand: 3.3, ty: 0.72, err: 0.18 };
    case 'drop': return { kind: 'aim', xLand: near(0.45), zLand: 1.0, ty: 0.74, err: 0.07 };
    case 'crossDrop': return { kind: 'aim', xLand: far(0.55), zLand: 1.0, ty: 0.78, err: 0.08 };
    case 'lob': return { kind: 'aim', xLand: near(0.6), zLand: 8.6, ty: lobHeight, err: 0.14 };
    case 'crossLob': return { kind: 'aim', xLand: far(1.3), zLand: 8.6, ty: lobHeight, err: 0.14 };
    case 'boast': return { kind: 'boast', wall: onLeft ? 'left' : 'right', tx: far(2.1), ty: 0.95, hspeed: 12, err: 0.08 };
    // Serves go to the far back quarter.
    case 'lobServe': return { kind: 'aim', xLand: far(0.75), zLand: 8.7, ty: 4.0, err: 0.05 };
    case 'hardServe': return { kind: 'aim', xLand: far(1.0), zLand: 9.1, ty: 2.0, err: 0.13 };
    case 'cornerServe': return { kind: 'side', wall: onLeft ? 'right' : 'left', ty: 2.0, sz: 7.4, sy: 0.75, err: 0.13 };
  }
}

/** A fully charged kill: flatter and much harder, and it skids off the floor, so even a lively ball stays down. */
export const POWER = { pace: 1.2, zLand: 5.2, ty: 0.76, skid: 0.44 } as const;

export function powerSpec(spec: ShotSpec): ShotSpec {
  return spec.kind === 'aim' ? { ...spec, zLand: POWER.zLand, ty: POWER.ty } : spec;
}

/** Random aim error, scaled by the shot's base error and a multiplier (timing / skill). */
export function perturb(spec: ShotSpec, mul: number, rng: Rng): ShotSpec {
  const e = spec.err * mul;
  if (spec.kind === 'boast') {
    return { ...spec, tx: spec.tx + gaussian(rng) * e * 3, ty: spec.ty + gaussian(rng) * e };
  }
  if (spec.kind === 'side') {
    return { ...spec, ty: spec.ty + gaussian(rng) * e, sz: spec.sz + gaussian(rng) * e * 4, sy: spec.sy + gaussian(rng) * e * 2 };
  }
  return {
    ...spec,
    xLand: spec.xLand + gaussian(rng) * e * 2,
    zLand: spec.zLand + gaussian(rng) * e * 4,
    ty: spec.ty + gaussian(rng) * e,
  };
}

/**
 * Range of flight times to the front wall (from height y to ty) that keep the
 * ball under `MAX_APEX`: any quicker and it's blasted steeply up or down, any
 * slower and it's a moon ball. (Drag barely changes these: it asks for a harder
 * launch, but takes the height back off.) A target above the limit gets a flat path there.
 */
function flightTimes(y: number, ty: number, g: number): [number, number] {
  const top = Math.max(MAX_APEX, y + 0.05, ty + 0.05);
  const v = Math.sqrt(2 * g * (top - y));
  const root = Math.sqrt(v * v - 2 * g * (ty - y));
  return [Math.abs(v - root) / g, (v + root) / g];
}

/**
 * Solve the launch velocity. Walls only scale the normal component and drag
 * goes with speed, so the path to the front wall and on to the first bounce is
 * analytic: after time t a ball has gone `reach(t)` times its launch speed.
 * `speedMul` is the ball's time-scale.
 */
export function solveShot(from: Vec3, spec: ShotSpec, phys: Pick<BallPhysics, 'gravity' | 'drag'>, speedMul: number): Launch {
  const r = BALL_RADIUS;
  const e = WALL_RESTITUTION;
  const { gravity: g, drag: k } = phys;
  const d = Math.max(0.05, from.z - r);
  const reach = (t: number) => (1 - Math.exp(-k * t)) / k;
  /** The time to go this many times the launch speed (no ball gets past 1/k). */
  const timeTo = (s: number) => -Math.log(1 - Math.min(k * s, 0.95)) / k;
  const fall = g / k;
  const vyFor = (ty: number, T: number) => (ty - from.y + fall * T) / reach(T) - fall;
  const heightAt = (y: number, vy: number, t: number) => y + (vy + fall) * reach(t) - fall * t;

  if (spec.kind === 'boast') {
    const left = spec.wall === 'left';
    const tx = clamp(spec.tx, 0.3, W - 0.3);
    const mirrorX = left ? 2 * r - tx : 2 * (W - r) - tx;
    const T = timeTo(Math.hypot(from.x - mirrorX, d) / (spec.hspeed * speedMul));
    const toWall = Math.max(0.01, left ? from.x - r : W - r - from.x);
    const wallToTarget = left ? tx - r : W - r - tx;
    const v = (toWall + wallToTarget / e) / reach(T);
    return { vx: left ? -v : v, vy: vyFor(spec.ty, T), vz: -d / reach(T) };
  }

  if (spec.kind === 'side') {
    // The ball passes ty at the front wall (time T1) and sy at the side wall,
    // (1+a) times as far on, since after the wall |vz| is scaled by e.
    const a = (spec.sz - r) / (e * d);
    const atSide = (T1: number) => heightAt(from.y, vyFor(spec.ty, T1), timeTo((1 + a) * reach(T1)));
    // The slower the serve, the lower it is by the side wall: bisect.
    const T1 = clamp(bisect(0.05, 3, (T) => atSide(T) > spec.sy), ...flightTimes(from.y, spec.ty, g));
    const sideX = spec.wall === 'left' ? r : W - r;
    return { vx: (sideX - from.x) / ((1 + a) * reach(T1)), vy: vyFor(spec.ty, T1), vz: -d / reach(T1) };
  }

  const ty = spec.ty;
  const zTarget = clamp(spec.zLand, 0.3, COURT.length - 0.3);
  const landZ = (T: number) => {
    const slowed = Math.exp(-k * T);
    const vyWall = (vyFor(ty, T) + fall) * slowed - fall;
    // From the wall to the floor: the drag-free time, then Newton's method.
    let tl = (vyWall + Math.sqrt(Math.max(0, vyWall * vyWall + 2 * g * (ty - r)))) / g;
    for (let i = 0; i < 4; i++) tl += (heightAt(ty, vyWall, tl) - r) / (fall - (vyWall + fall) * Math.exp(-k * tl));
    return r + ((e * d) / reach(T)) * slowed * reach(tl);
  };

  // landZ decreases monotonically with flight time T.
  let T = bisect(0.06, 3, (t) => landZ(t) > zTarget);

  const vmax = MAX_SPEED * speedMul;
  while (T < 3 && Math.hypot(d / reach(T), vyFor(ty, T)) > vmax) T *= 1.04;
  T = clamp(T, ...flightTimes(from.y, ty, g));

  // x and z slow down together; after the front wall |vz| shrinks by e, so the
  // sideways drift per metre of depth grows by 1/e.
  const zl = landZ(T);
  const A = (zl - r) / (e * d);
  const tx = clamp((spec.xLand + from.x * A) / (1 + A), r + 0.05, W - r - 0.05);
  return { vx: (tx - from.x) / reach(T), vy: vyFor(ty, T), vz: -d / reach(T) };
}

/** Where `more` turns from true to false between lo and hi (or the end it never gets past). */
function bisect(lo: number, hi: number, more: (t: number) => boolean): number {
  if (!more(lo)) return lo;
  if (more(hi)) return hi;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (more(mid)) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
