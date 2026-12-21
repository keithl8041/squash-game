import type { Camera } from '../engine/camera';
import { ellipse, line, poly, type Pt } from '../engine/draw';
import { clamp, lerp } from '../engine/math';
import { PLAYER, strideFor, type ShotAnim } from '../game/player';
import type { ShotKind } from '../game/shots';

/**
 * Procedural 3D player rig, posed by keyframes and drawn through the game
 * camera. This is the placeholder for sprites *and* the animation spec for
 * them: each shot family has a distinct preparation (the telegraph), contact
 * and follow-through pose.
 *
 * Pose space is local to the body, right-handed player, forehand side:
 * x = player's right, y = up, z = backwards (toward the camera when facing
 * the front wall). Backhands mirror x and torso yaw; the racket stays in the
 * right hand, so on backhands the arm reaches across the body.
 */

export type V3 = [number, number, number];

export interface Pose {
  /** Pelvis drop from standing (m). */
  crouch: number;
  /** Forward torso lean (rad). */
  lean: number;
  /** Shoulder turn (rad); + turns the chest toward the right wall. */
  torsoYaw: number;
  /** Hip turn (rad); defaults to half the shoulder turn. The gap between them is the coil. */
  hipYaw?: number;
  /** Side bend of the spine (rad); + bends toward the right (racket) side. */
  side?: number;
  /** Foot positions [x, lift, z] (the ankle; lift raises the whole foot). */
  footL: V3;
  footR: V3;
  /** Which way each foot points (rad, 0 = toes to the front wall, + = toes turned right). Defaults to turned out from the hips. */
  toeL?: number;
  toeR?: number;
  /** Heel off the floor (m), pivoting on the toes: a back foot in a lunge. */
  heelL?: number;
  heelR?: number;
  /** Racket elbow swung out from its natural line (rad): + raises it away from the body. */
  elbow?: number;
  /** Where the head looks (body space); defaults to straight ahead at the front wall. */
  look?: V3;
  /** Racket hand target. */
  hand: V3;
  /** Point the racket aims at (sets shaft direction). */
  aim: V3;
  /** Racket face normal: which way the strings point. */
  face: V3;
  /** Free (left) hand target. */
  free: V3;
}

export interface ShotPoses {
  prep: Pose;
  contact: Pose;
  follow: Pose;
}

/** Timeline (s) inside the swing phase. */
export const SWING_TIMELINE = {
  /** Preparation blends in over this long after the press. */
  prepIn: 0.15,
  /** Forward swing from the backswing to contact. */
  contact: 0.06,
  /** Follow-through finishes. */
  follow: 0.24,
} as const;

const READY: Pose = {
  crouch: 0.12,
  lean: 0.18,
  torsoYaw: 0,
  footL: [-0.24, 0, 0.02],
  footR: [0.24, 0, -0.02],
  hand: [0.3, 1.05, -0.32],
  aim: [0.32, 1.6, -0.45],
  face: [0, 0, -1],
  free: [-0.25, 1.0, -0.25],
};

const LUNGE_L: V3 = [0.22, 0, -0.75];
const LUNGE_R: V3 = [0.28, 0, 0.35];

function pose(base: Partial<Pose>): Pose {
  return { ...READY, ...base };
}

export const SHOT_POSES: Record<ShotKind, ShotPoses> = {
  // Racket high and back above the shoulder, elbow bent, wrist cocked; hips and
  // shoulders sideways to the ball. Contact level with the lead foot, face
  // square to the front wall; short follow-through *toward the front wall*.
  drive: {
    prep: pose({ crouch: 0.2, lean: 0.25, torsoYaw: 1.0, footL: [0.15, 0, -0.45], footR: [0.35, 0, 0.25], hand: [0.32, 1.55, 0.18], aim: [0.22, 2.1, 0.32], face: [1, 0, 0], free: [-0.1, 1.15, -0.4] }),
    contact: pose({ crouch: 0.24, lean: 0.28, torsoYaw: 0.2, footL: [0.15, 0, -0.45], footR: [0.35, 0, 0.25], hand: [0.48, 0.98, -0.38], aim: [0.96, 0.88, -0.52], face: [0, 0, -1], free: [-0.35, 1.0, 0.0] }),
    follow: pose({ crouch: 0.22, lean: 0.22, torsoYaw: 0.0, footL: [0.15, 0, -0.45], footR: [0.35, 0, 0.25], hand: [0.22, 1.42, -0.55], aim: [0.08, 1.95, -0.78], face: [-0.3, 0.3, -0.9], free: [-0.38, 1.05, 0.1] }),
  },
  // Same high backswing (disguise), then hips and shoulders open toward the
  // target and the ball is taken further in front of the lead foot.
  crossDrive: {
    prep: pose({ crouch: 0.2, lean: 0.25, torsoYaw: 0.85, footL: [0.05, 0, -0.45], footR: [0.35, 0, 0.22], hand: [0.36, 1.55, 0.16], aim: [0.3, 2.08, 0.3], face: [1, 0, 0], free: [-0.12, 1.15, -0.4] }),
    contact: pose({ crouch: 0.24, lean: 0.28, torsoYaw: -0.15, footL: [0.05, 0, -0.45], footR: [0.35, 0, 0.22], hand: [0.42, 0.98, -0.55], aim: [0.78, 0.88, -0.9], face: [-0.4, 0, -1], free: [-0.35, 1.0, 0.0] }),
    follow: pose({ crouch: 0.22, lean: 0.22, torsoYaw: -0.35, footL: [0.05, 0, -0.45], footR: [0.35, 0, 0.22], hand: [0.0, 1.42, -0.6], aim: [-0.3, 1.88, -0.82], face: [-0.6, 0.3, -0.7], free: [-0.4, 1.05, 0.15] }),
  },
  // Ball let past the body, racket back toward the camera, chest to the side wall.
  boast: {
    prep: pose({ crouch: 0.3, lean: 0.3, torsoYaw: 1.5, footL: [0.35, 0, -0.2], footR: [0.2, 0, 0.45], hand: [0.3, 1.3, 0.5], aim: [0.0, 1.65, 0.82], face: [1, 0, 0.3], free: [-0.05, 1.1, -0.3] }),
    contact: pose({ crouch: 0.3, lean: 0.3, torsoYaw: 1.1, footL: [0.35, 0, -0.2], footR: [0.2, 0, 0.45], hand: [0.5, 0.95, 0.12], aim: [0.98, 0.85, 0.18], face: [1, 0, 0.1], free: [-0.2, 1.05, -0.1] }),
    follow: pose({ crouch: 0.28, lean: 0.25, torsoYaw: 0.8, footL: [0.35, 0, -0.2], footR: [0.2, 0, 0.45], hand: [0.65, 1.15, -0.05], aim: [1.05, 1.38, -0.05], face: [1, 0.3, 0], free: [-0.25, 1.05, 0.0] }),
  },
  // Compact, short backswing, open face, deep lunge: "soft and short".
  drop: {
    prep: pose({ crouch: 0.38, lean: 0.45, torsoYaw: 0.9, footL: LUNGE_L, footR: LUNGE_R, hand: [0.45, 1.0, -0.05], aim: [0.78, 1.18, 0.1], face: [0.2, 0.8, -0.6], free: [-0.3, 1.0, 0.1] }),
    contact: pose({ crouch: 0.4, lean: 0.45, torsoYaw: 0.45, footL: LUNGE_L, footR: LUNGE_R, hand: [0.48, 0.9, -0.52], aim: [0.84, 0.78, -0.78], face: [0.1, 0.6, -0.8], free: [-0.35, 1.0, 0.15] }),
    follow: pose({ crouch: 0.38, lean: 0.45, torsoYaw: 0.25, footL: LUNGE_L, footR: LUNGE_R, hand: [0.42, 1.0, -0.72], aim: [0.62, 1.08, -1.08], face: [0.1, 0.7, -0.7], free: [-0.35, 1.0, 0.15] }),
  },
  crossDrop: {
    prep: pose({ crouch: 0.38, lean: 0.45, torsoYaw: 0.6, footL: [0.05, 0, -0.75], footR: LUNGE_R, hand: [0.45, 1.0, -0.1], aim: [0.75, 1.15, 0.0], face: [-0.2, 0.8, -0.6], free: [-0.3, 1.0, 0.1] }),
    contact: pose({ crouch: 0.4, lean: 0.45, torsoYaw: 0.2, footL: [0.05, 0, -0.75], footR: LUNGE_R, hand: [0.45, 0.95, -0.45], aim: [0.72, 0.85, -0.72], face: [-0.4, 0.6, -0.7], free: [-0.35, 1.0, 0.15] }),
    follow: pose({ crouch: 0.38, lean: 0.45, torsoYaw: 0.0, footL: [0.05, 0, -0.75], footR: LUNGE_R, hand: [0.3, 1.05, -0.62], aim: [0.4, 1.15, -0.97], face: [-0.4, 0.7, -0.6], free: [-0.35, 1.0, 0.15] }),
  },
  // Racket dropped right under the ball, very open face, low-to-high.
  lob: {
    prep: pose({ crouch: 0.4, lean: 0.35, torsoYaw: 0.8, footL: LUNGE_L, footR: LUNGE_R, hand: [0.45, 0.6, 0.05], aim: [0.72, 0.28, 0.25], face: [0, 0.9, -0.4], free: [-0.3, 1.0, 0.1] }),
    contact: pose({ crouch: 0.38, lean: 0.3, torsoYaw: 0.4, footL: LUNGE_L, footR: LUNGE_R, hand: [0.5, 0.75, -0.25], aim: [0.9, 0.7, -0.35], face: [0, 0.85, -0.5], free: [-0.35, 1.0, 0.15] }),
    follow: pose({ crouch: 0.3, lean: 0.2, torsoYaw: -0.2, footL: LUNGE_L, footR: LUNGE_R, hand: [0.25, 1.75, -0.5], aim: [0.2, 2.3, -0.55], face: [0, 0.5, -0.9], free: [-0.35, 1.05, 0.15] }),
  },
  crossLob: {
    prep: pose({ crouch: 0.4, lean: 0.35, torsoYaw: 0.55, footL: [0.05, 0, -0.75], footR: LUNGE_R, hand: [0.45, 0.6, 0.0], aim: [0.7, 0.28, 0.15], face: [-0.2, 0.9, -0.4], free: [-0.3, 1.0, 0.1] }),
    contact: pose({ crouch: 0.38, lean: 0.3, torsoYaw: 0.1, footL: [0.05, 0, -0.75], footR: LUNGE_R, hand: [0.45, 0.75, -0.35], aim: [0.8, 0.7, -0.55], face: [-0.4, 0.85, -0.4], free: [-0.35, 1.0, 0.15] }),
    follow: pose({ crouch: 0.3, lean: 0.2, torsoYaw: -0.45, footL: [0.05, 0, -0.75], footR: LUNGE_R, hand: [0.05, 1.75, -0.5], aim: [-0.1, 2.3, -0.5], face: [-0.4, 0.5, -0.8], free: [-0.35, 1.05, 0.15] }),
  },
  // Lob serve: upright, racket dropped low with an open face, lifted high.
  lobServe: {
    prep: pose({ crouch: 0.08, lean: 0.15, torsoYaw: 0.9, hand: [0.4, 0.7, 0.15], aim: [0.6, 0.42, 0.42], face: [0, 0.8, -0.6], free: [0.2, 1.0, -0.3] }),
    contact: pose({ crouch: 0.1, lean: 0.15, torsoYaw: 0.4, hand: [0.45, 0.9, -0.25], aim: [0.82, 0.95, -0.45], face: [0, 0.6, -0.8], free: [-0.3, 1.0, 0.0] }),
    follow: pose({ crouch: 0.08, lean: 0.1, torsoYaw: -0.1, hand: [0.25, 1.75, -0.45], aim: [0.15, 2.3, -0.5], face: [0, 0.4, -0.9], free: [-0.3, 1.0, 0.1] }),
  },
  // Hard serve: racket right up behind the head, weight back, then thrown flat.
  hardServe: {
    prep: pose({ crouch: 0.14, lean: 0.1, torsoYaw: 1.15, footL: [0.05, 0, -0.4], footR: [0.35, 0, 0.3], hand: [0.3, 1.65, 0.28], aim: [0.15, 2.15, 0.48], face: [1, 0, 0], free: [0.0, 1.2, -0.45] }),
    contact: pose({ crouch: 0.18, lean: 0.3, torsoYaw: 0.25, footL: [0.05, 0, -0.4], footR: [0.35, 0, 0.3], hand: [0.5, 1.05, -0.42], aim: [0.95, 1.0, -0.6], face: [0, 0, -1], free: [-0.35, 1.0, 0.0] }),
    follow: pose({ crouch: 0.18, lean: 0.3, torsoYaw: -0.1, footL: [0.05, 0, -0.4], footR: [0.35, 0, 0.3], hand: [0.15, 1.4, -0.6], aim: [-0.05, 1.9, -0.8], face: [-0.3, 0.3, -0.9], free: [-0.38, 1.05, 0.1] }),
  },
  // Corner serve: same high start as the hard serve (disguise), but an open
  // stance and the face angled across, toward the far side wall.
  cornerServe: {
    prep: pose({ crouch: 0.14, lean: 0.1, torsoYaw: 0.95, footL: [-0.1, 0, -0.4], footR: [0.35, 0, 0.25], hand: [0.34, 1.65, 0.24], aim: [0.22, 2.15, 0.44], face: [1, 0, 0], free: [0.0, 1.2, -0.45] }),
    contact: pose({ crouch: 0.18, lean: 0.3, torsoYaw: -0.2, footL: [-0.1, 0, -0.4], footR: [0.35, 0, 0.25], hand: [0.42, 1.05, -0.55], aim: [0.75, 1.0, -0.92], face: [-0.5, 0.1, -0.9], free: [-0.35, 1.0, 0.0] }),
    follow: pose({ crouch: 0.18, lean: 0.28, torsoYaw: -0.45, footL: [-0.1, 0, -0.4], footR: [0.35, 0, 0.25], hand: [-0.05, 1.4, -0.6], aim: [-0.35, 1.85, -0.8], face: [-0.6, 0.3, -0.7], free: [-0.4, 1.05, 0.15] }),
  },
};

// ------------------------------------------------------------------ blending

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = (a: V3) => Math.sqrt(dot(a, a));
const norm = (a: V3): V3 => {
  const l = len3(a);
  return l > 1e-6 ? mul(a, 1 / l) : [0, 0, -1];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Where the racket shoulder roughly is (body space), for swinging the hand round it in arcs. */
const SHOULDER_PIVOT: V3 = [0.19, 1.38, 0];
const FREE_PIVOT: V3 = [-0.19, 1.38, 0];

/** Spherical interpolation of unit vectors (falls back to a straight lerp when nearly parallel). */
function slerp(a: V3, b: V3, t: number): V3 {
  const na = norm(a);
  const nb = norm(b);
  const c = clamp(dot(na, nb), -1, 1);
  const th = Math.acos(c);
  if (th < 1e-3) return norm(lerp3(na, nb, t));
  const s = Math.sin(th);
  return add(mul(na, Math.sin((1 - t) * th) / s), mul(nb, Math.sin(t * th) / s));
}

/** A hand target moved round its shoulder: direction slerped, distance lerped. Real arms swing in arcs. */
function arc(pivot: V3, a: V3, b: V3, t: number): V3 {
  const da = sub(a, pivot);
  const db = sub(b, pivot);
  return add(pivot, mul(slerp(da, db, t), lerp(len3(da), len3(db), t)));
}

const opt = (v: number | undefined, d: number) => v ?? d;
const hipYawOf = (p: Pose) => p.hipYaw ?? p.torsoYaw * 0.5;

/** Blend two poses; legs and upper body can use different weights. Hands travel in arcs, the racket turns. */
export function lerpPose(a: Pose, b: Pose, upper: number, legs = upper): Pose {
  const hand = arc(SHOULDER_PIVOT, a.hand, b.hand, upper);
  const dir = slerp(sub(a.aim, a.hand), sub(b.aim, b.hand), upper);
  return {
    crouch: lerp(a.crouch, b.crouch, legs),
    lean: lerp(a.lean, b.lean, upper),
    torsoYaw: lerp(a.torsoYaw, b.torsoYaw, upper),
    hipYaw: lerp(hipYawOf(a), hipYawOf(b), (upper + legs) / 2),
    side: lerp(opt(a.side, 0), opt(b.side, 0), upper),
    footL: lerp3(a.footL, b.footL, legs),
    footR: lerp3(a.footR, b.footR, legs),
    toeL: lerp(toeOf(a, 'L'), toeOf(b, 'L'), legs),
    toeR: lerp(toeOf(a, 'R'), toeOf(b, 'R'), legs),
    heelL: lerp(opt(a.heelL, 0), opt(b.heelL, 0), legs),
    heelR: lerp(opt(a.heelR, 0), opt(b.heelR, 0), legs),
    hand,
    aim: add(hand, mul(dir, 0.6)),
    face: slerp(a.face, b.face, upper),
    free: arc(FREE_PIVOT, a.free, b.free, upper),
    elbow: lerp(opt(a.elbow, 0), opt(b.elbow, 0), upper),
    look: a.look || b.look ? lerp3(a.look ?? DEFAULT_LOOK, b.look ?? DEFAULT_LOOK, upper) : undefined,
  };
}

/** Straight ahead at the front wall, at eye height. */
const DEFAULT_LOOK: V3 = [0, 1.55, -6];

/** A foot's direction: the pose's, or turned out a little from the hips. */
function toeOf(p: Pose, f: 'L' | 'R'): number {
  const given = f === 'L' ? p.toeL : p.toeR;
  return given ?? hipYawOf(p) + (f === 'L' ? -0.3 : 0.3);
}

const flipX = (v: V3): V3 => [-v[0], v[1], v[2]];

/** Backhand: mirror across the body. The racket stays in the right hand. */
export function mirrorPose(p: Pose): Pose {
  return {
    ...p,
    torsoYaw: -p.torsoYaw,
    hipYaw: -hipYawOf(p),
    side: -opt(p.side, 0),
    footL: flipX(p.footR),
    footR: flipX(p.footL),
    toeL: -toeOf(p, 'R'),
    toeR: -toeOf(p, 'L'),
    heelL: p.heelR,
    heelR: p.heelL,
    hand: flipX(p.hand),
    aim: flipX(p.aim),
    face: flipX(p.face),
    free: flipX(p.free),
    look: p.look ? flipX(p.look) : undefined,
  };
}

function shiftY(p: Pose, dy: number): Pose {
  return {
    ...p,
    hand: [p.hand[0], p.hand[1] + dy, p.hand[2]],
    aim: [p.aim[0], p.aim[1] + dy, p.aim[2]],
  };
}

/**
 * One foot's place in the step cycle (u in 0..2): planted for the first half,
 * sliding back under the body at exactly running speed (so it stays put on
 * the floor), then lifted and swung forward for the second half.
 */
function footCycle(u: number, stride: number, lift: number): [number, number] {
  if (u < 1) return [stride * (1 - 2 * u), 0];
  const s = u - 1;
  return [stride * (-1 + 2 * smooth(s)), Math.sin(Math.PI * s) * lift];
}

/** Run pose; dl/dz is the running direction in body space (feet step along it). */
function runPose(phase: number, amt: number, stride: number, dl: number, dz: number): Pose {
  const s = Math.sin(phase * Math.PI);
  const u = ((phase % 2) + 2) % 2;
  const [aL, liftL] = footCycle(u, stride, 0.16 * amt);
  const [aR, liftR] = footCycle((u + 1) % 2, stride, 0.16 * amt);
  return {
    crouch: 0.08,
    lean: 0.1 + 0.3 * amt,
    torsoYaw: s * 0.15 * amt,
    footL: [-0.13 + dl * aL, liftL, dz * aL],
    footR: [0.13 + dl * aR, liftR, dz * aR],
    hand: [0.3, 1.1, -0.2 + s * 0.15 * amt],
    aim: [0.32, 1.62, -0.32 + s * 0.15 * amt],
    face: [0, 0, -1],
    free: [-0.25, 1.05, -0.15 - s * 0.2 * amt],
  };
}

/** Full-length dive: body flat toward the ball, racket arm stretched out. */
const DIVE: Pose = {
  crouch: 0.74,
  lean: 1.35,
  torsoYaw: 0.25,
  footL: [-0.2, 0, 0.85],
  footR: [0.15, 0.06, 0.78],
  hand: [0.25, 0.32, -1.0],
  aim: [0.4, 0.28, -1.5],
  face: [0, 0.8, -0.5],
  free: [-0.4, 0.12, -0.55],
};
/** The flick that digs the ball up from the dive. */
const DIVE_FLICK: Partial<Pose> = { hand: [0.3, 0.45, -1.0], aim: [0.3, 0.95, -1.35], face: [0, 0.4, -0.9] };
const DIVE_IN = 0.12;
const DIVE_UP = 0.75;

export interface RigInput {
  x: number;
  z: number;
  facing: number;
  speed: number;
  /** World velocity, so the feet step the way the body actually moves. */
  vx?: number;
  vz?: number;
  runPhase: number;
  anim: ShotAnim | null;
  /** Time into a dive, or null. */
  dive?: number | null;
  /** Left-handed: everything mirrored, racket in the left hand. */
  lefty?: boolean;
}

export function evalPose(inp: RigInput): Pose {
  const shot = shotPose(inp);
  if (inp.dive == null) return shot;
  const t = inp.dive;
  let dive = DIVE;
  if (inp.anim?.phase === 'swing' && inp.anim.t < SWING_TIMELINE.follow) {
    dive = lerpPose(DIVE, { ...DIVE, ...DIVE_FLICK }, Math.sin((inp.anim.t / SWING_TIMELINE.follow) * Math.PI));
  }
  if (inp.anim && inp.anim.side < 0) dive = mirrorPose(dive);
  const w = t < DIVE_IN ? easeOut(t / DIVE_IN) : 1 - smooth(clamp((t - DIVE_UP) / (PLAYER.diveTime - DIVE_UP), 0, 1));
  return lerpPose(shot, dive, w);
}

function shotPose(inp: RigInput): Pose {
  const runAmt = clamp(inp.speed / 2.5, 0, 1);
  let dl = 0;
  let dz = -1;
  const vx = inp.vx ?? 0;
  const vz = inp.vz ?? 0;
  if (Math.hypot(vx, vz) > 0.05) {
    const c = Math.cos(inp.facing);
    const s = Math.sin(inp.facing);
    const lx = c * vx + s * vz;
    const lz = -s * vx + c * vz;
    const l = Math.hypot(lx, lz);
    dl = lx / l;
    dz = lz / l;
  }
  const run = runPose(inp.runPhase, runAmt, strideFor(inp.speed), dl, dz);
  const base = lerpPose(READY, run, runAmt);
  const anim = inp.anim;
  if (!anim) return base;

  const set = SHOT_POSES[anim.kind];
  // The preparation shows the shot first committed (disguise can change the real one).
  const prep = SHOT_POSES[anim.shown ?? anim.kind].prep;
  const T = SWING_TIMELINE;
  let shot: Pose;
  let w = 1;
  if (anim.phase === 'prep') {
    shot = prep;
    w = easeOut(clamp(anim.t / T.prepIn, 0, 1));
  } else {
    // Meet the ball at the height it was actually struck.
    const dy = clamp(anim.contactY - 0.95, -0.6, 1.3) * 0.85;
    const contact = shiftY(set.contact, dy);
    const follow = shiftY(set.follow, dy * 0.5);
    const t = anim.t;
    if (t < T.contact) shot = lerpPose(prep, contact, easeIn(t / T.contact));
    else if (t < T.follow) shot = lerpPose(contact, follow, easeOut((t - T.contact) / (T.follow - T.contact)));
    else {
      shot = follow;
      w = 1 - smooth(clamp((t - T.follow) / (PLAYER.swingVisTime - T.follow), 0, 1));
    }
  }
  if (anim.side < 0) shot = mirrorPose(shot);
  // Keep the legs running if the player is still moving fast while preparing.
  const legs = w * (1 - clamp((inp.speed - 1) / 2.5, 0, 1));
  return lerpPose(base, shot, w, legs);
}

// ------------------------------------------------------------------ skeleton


/** Two-bone IK: returns [joint, end] given root, target, bone lengths and a pole point. */
function ik(root: V3, target: V3, l1: number, l2: number, pole: V3): [V3, V3] {
  const toT = sub(target, root);
  const d = clamp(len3(toT), 0.05, (l1 + l2) * 0.999);
  const dir = norm(toT);
  const end = add(root, mul(dir, d));
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = sub(pole, root);
  const perp = norm(sub(p, mul(dir, dot(p, dir))));
  return [add(add(root, mul(dir, a)), mul(perp, h)), end];
}

export interface Skeleton {
  pelvis: V3;
  /** Mid-back: the spine bends here (lean, side bend). */
  waist: V3;
  chest: V3;
  head: V3;
  /** Unit forward of the head (for hair / face). */
  headFwd: V3;
  hipL: V3; hipR: V3;
  kneeL: V3; kneeR: V3;
  footL: V3; footR: V3;
  /** Toe and heel of each shoe (on the floor unless lifted). */
  toeL: V3; toeR: V3;
  heelL: V3; heelR: V3;
  shL: V3; shR: V3;
  elbowL: V3; elbowR: V3;
  handL: V3; handR: V3;
  /** Racket shaft direction, head centre, and face plane axes. */
  racketDir: V3;
  racketHead: V3;
  racketSide: V3;
}

const ARM_UPPER = 0.3;
const ARM_LOWER = 0.29;
const LEG_UPPER = 0.47;
const LEG_LOWER = 0.47;
const RACKET_TO_HEAD = 0.48;
/** Ankle height when the foot is flat on the floor. */
export const ANKLE_Y = 0.06;

/** Build the skeleton in local body space. */
export function buildSkeleton(p: Pose): Skeleton {
  const ty = p.torsoYaw;
  const fwdC: V3 = [Math.sin(ty), 0, -Math.cos(ty)];
  const rightC: V3 = [Math.cos(ty), 0, Math.sin(ty)];
  // The hips turn on their own (less than the shoulders, so the trunk coils).
  const hy = hipYawOf(p);
  const rightH: V3 = [Math.cos(hy), 0, Math.sin(hy)];
  const side = opt(p.side, 0);

  // Drop the pelvis if a planted foot couldn't otherwise reach the floor.
  const footTarget = (f: V3): V3 => [f[0], ANKLE_Y + f[1], f[2]];
  const legMax = (LEG_UPPER + LEG_LOWER) * 0.985;
  let pelvisY = 0.95 - p.crouch;
  for (const [f, k] of [[p.footL, -0.1], [p.footR, 0.1]] as [V3, number][]) {
    const h = Math.hypot(f[0] - rightH[0] * k, f[2] - rightH[2] * k);
    if (h < legMax) pelvisY = Math.min(pelvisY, ANKLE_Y + f[1] + Math.sqrt(legMax * legMax - h * h));
  }
  const pelvis: V3 = [0, pelvisY, 0];

  // Two-part spine: lean and side bend shared between the lower and upper back.
  const seg = 0.25;
  const sl = Math.sin(p.lean);
  const cl = Math.cos(p.lean);
  const ss = Math.sin(side);
  const spineDir = (k: number): V3 => norm([fwdC[0] * sl * k + rightC[0] * ss * k, cl, fwdC[2] * sl * k + rightC[2] * ss * k]);
  const waist = add(pelvis, mul(spineDir(0.7), seg));
  const chest = add(waist, mul(spineDir(1.3), seg));

  // The head sits on the neck and turns to look where it's told (the ball, the front wall).
  const neckUp = spineDir(1);
  const head = add(chest, add(mul(fwdC, 0.04 + sl * 0.27), mul(neckUp, 0.27 * cl + 0.02)));
  const look = p.look ?? DEFAULT_LOOK;
  const toLook = sub(look, head);
  const lookYaw = clamp(Math.atan2(toLook[0], -toLook[2]), ty - 1.3, ty + 1.3);
  const fwdG: V3 = [Math.sin(lookYaw), 0, -Math.cos(lookYaw)];

  const hipL = add(pelvis, mul(rightH, -0.1));
  const hipR = add(pelvis, mul(rightH, 0.1));
  // Knees track over the toes: the knee pole points the way the foot does.
  const toeDir = (a: number): V3 => [Math.sin(a), 0, -Math.cos(a)];
  const tL = toeOf(p, 'L');
  const tR = toeOf(p, 'R');
  const heelLiftL = opt(p.heelL, 0);
  const heelLiftR = opt(p.heelR, 0);
  const [kneeL, footL] = ik(hipL, footTarget(p.footL), LEG_UPPER, LEG_LOWER, add(hipL, add(toeDir(tL), [0, -0.3, 0])));
  const [kneeR, footR] = ik(hipR, footTarget(p.footR), LEG_UPPER, LEG_LOWER, add(hipR, add(toeDir(tR), [0, -0.3, 0])));
  // Shoe: toe ahead of the ankle, heel behind; a lifted heel pivots on the toe.
  const shoe = (ankle: V3, a: number, heelLift: number): [V3, V3] => {
    const d = toeDir(a);
    const floor = ankle[1] - ANKLE_Y;
    const toe: V3 = [ankle[0] + d[0] * 0.13, floor + 0.02, ankle[2] + d[2] * 0.13];
    const heel: V3 = [ankle[0] - d[0] * 0.07, floor + 0.03 + heelLift, ankle[2] - d[2] * 0.07];
    return [toe, heel];
  };
  const [toeL, heelL] = shoe(footL, tL, heelLiftL);
  const [toeR, heelR] = shoe(footR, tR, heelLiftR);

  const shY: V3 = [0, -0.03, 0];
  const shL = add(add(chest, mul(rightC, -0.19)), shY);
  const shR = add(add(chest, mul(rightC, 0.19)), shY);
  // Elbow pole: down and back from the shoulder, swung out by `elbow`.
  const elbowSwing = opt(p.elbow, 0);
  const poleR = add(shR, add(mul(rightC, 0.35 + 0.4 * Math.sin(elbowSwing)), [0, -0.45 * Math.cos(elbowSwing) + 0.3 * Math.sin(elbowSwing), 0.3]));
  const [elbowR, handR] = ik(shR, p.hand, ARM_UPPER, ARM_LOWER, poleR);
  const [elbowL, handL] = ik(shL, p.free, ARM_UPPER, ARM_LOWER, add(shL, add(mul(rightC, -0.35), [0, -0.45, 0.3])));

  const racketDir = norm(sub(p.aim, handR));
  const racketHead = add(handR, mul(racketDir, RACKET_TO_HEAD));
  const n = norm(sub(p.face, mul(racketDir, dot(p.face, racketDir))));
  const racketSide = norm(cross(racketDir, n));

  return {
    pelvis, waist, chest, head, headFwd: fwdG,
    hipL, hipR, kneeL, kneeR, footL, footR, toeL, toeR, heelL, heelR,
    shL, shR, elbowL, elbowR, handL, handR,
    racketDir, racketHead, racketSide,
  };
}

/** A left-hander: the right-hander's skeleton mirrored across the body (racket in the left hand). */
export function mirrorSkeleton(k: Skeleton): Skeleton {
  const f = (v: V3): V3 => [-v[0], v[1], v[2]];
  return {
    pelvis: f(k.pelvis), waist: f(k.waist), chest: f(k.chest), head: f(k.head), headFwd: f(k.headFwd),
    hipL: f(k.hipR), hipR: f(k.hipL), kneeL: f(k.kneeR), kneeR: f(k.kneeL), footL: f(k.footR), footR: f(k.footL),
    toeL: f(k.toeR), toeR: f(k.toeL), heelL: f(k.heelR), heelR: f(k.heelL),
    // The racket arm stays "R" (it's the racket arm, now on the left).
    shL: f(k.shL), shR: f(k.shR), elbowL: f(k.elbowL), elbowR: f(k.elbowR), handL: f(k.handL), handR: f(k.handR),
    racketDir: f(k.racketDir), racketHead: f(k.racketHead), racketSide: f(k.racketSide),
  };
}

// ------------------------------------------------------------------ drawing

export interface RigColors {
  shirt: string;
  shorts?: string;
  skin?: string;
  hair?: string;
  shoes?: string;
}

interface DrawItem {
  depth: number;
  draw: () => void;
}

/** The skeleton for these inputs. A left-hander is a right-hander in a mirrored world, mirrored back. */
export function skeletonFor(inp: RigInput): Skeleton {
  if (!inp.lefty) return buildSkeleton(evalPose(inp));
  const mirrored: RigInput = {
    ...inp,
    facing: -inp.facing,
    vx: inp.vx === undefined ? undefined : -inp.vx,
    anim: inp.anim ? { ...inp.anim, side: (inp.anim.side === 1 ? -1 : 1) as 1 | -1 } : null,
  };
  return mirrorSkeleton(buildSkeleton(evalPose(mirrored)));
}

export function drawRig(ctx: CanvasRenderingContext2D, cam: Camera, inp: RigInput, colors: RigColors): void {
  const sk = skeletonFor(inp);
  const cosF = Math.cos(inp.facing);
  const sinF = Math.sin(inp.facing);
  const W = (v: V3): V3 => [inp.x + cosF * v[0] - sinF * v[2], v[1], inp.z + sinF * v[0] + cosF * v[2]];
  const P = (v: V3) => {
    const w = W(v);
    return cam.project(w[0], w[1], w[2]);
  };
  const skin = colors.skin ?? '#f1c9a5';
  const shorts = colors.shorts ?? '#23262f';
  const hair = colors.hair ?? '#3b2a1e';
  const shoes = colors.shoes ?? '#f4f4f4';

  const items: DrawItem[] = [];
  const seg = (a: V3, b: V3, width: number, color: string) => {
    const pa = P(a);
    const pb = P(b);
    items.push({
      depth: (pa.depth + pb.depth) / 2,
      draw: () => line(ctx, pa, pb, color, Math.max(1.5, width * (pa.scale + pb.scale) / 2)),
    });
  };

  // Legs, and shoes pointing the way the feet do (heel to toe).
  const legs: [V3, V3, V3, V3, V3][] = [[sk.hipL, sk.kneeL, sk.footL, sk.toeL, sk.heelL], [sk.hipR, sk.kneeR, sk.footR, sk.toeR, sk.heelR]];
  for (const [hip, knee, foot, toe, heel] of legs) {
    seg(hip, knee, 0.15, shorts);
    seg(knee, foot, 0.11, skin);
    if (toe[1] < 0.06) {
      // A foot on the floor gets a contact shadow under it.
      const ps = P([(toe[0] + heel[0]) / 2, 0, (toe[2] + heel[2]) / 2]);
      items.push({ depth: 1e9, draw: () => ellipse(ctx, ps.x, ps.y, 0.12 * ps.scale, 0.045 * ps.scale, 'rgba(30,18,8,0.35)') });
    }
    const pt = P(toe);
    const ph = P(heel);
    items.push({ depth: Math.min(pt.depth, ph.depth) - 0.01, draw: () => line(ctx, ph, pt, shoes, Math.max(2, 0.075 * (pt.scale + ph.scale) / 2)) });
  }

  // Torso as a quad between hips and shoulders, so it reads its turn.
  {
    const wide = (a: V3, b: V3, k: number): [V3, V3] => {
      const mid = mul(add(a, b), 0.5);
      return [add(mid, mul(sub(a, mid), k)), add(mid, mul(sub(b, mid), k))];
    };
    const [hl, hr] = wide(sk.hipL, sk.hipR, 1.45);
    const [sl, sr] = wide(sk.shL, sk.shR, 1.15);
    // Through the waist too, so the trunk shows its bend.
    const wl = add(sk.waist, mul(sub(hl, sk.pelvis), 0.92));
    const wr = add(sk.waist, mul(sub(hr, sk.pelvis), 0.92));
    const pts = [P(hl), P(hr), P(wr), P(sr), P(sl), P(wl)];
    const depth = P(mul(add(sk.pelvis, sk.chest), 0.5)).depth;
    items.push({
      depth,
      draw: () => {
        ctx.lineJoin = 'round';
        poly(ctx, pts, colors.shirt, colors.shirt, Math.max(2, 0.09 * pts[0].scale));
        ctx.lineJoin = 'miter';
      },
    });
  }

  // Arms
  seg(sk.shR, sk.elbowR, 0.085, skin);
  seg(sk.elbowR, sk.handR, 0.075, skin);
  seg(sk.shL, sk.elbowL, 0.085, skin);
  seg(sk.elbowL, sk.handL, 0.075, skin);

  // Head: hair on the side facing away from the face.
  {
    const ph = P(sk.head);
    const hairOff = P(add(sk.head, add(mul(sk.headFwd, -0.03), [0, 0.02, 0])));
    const faceAway = W(add(sk.head, sk.headFwd))[2] < W(sk.head)[2];
    items.push({
      depth: ph.depth,
      draw: () => {
        const r = 0.12 * ph.scale;
        if (faceAway) {
          ellipse(ctx, ph.x, ph.y, r, r, skin);
          ellipse(ctx, hairOff.x, hairOff.y, r * 0.98, r * 0.98, hair);
        } else {
          ellipse(ctx, hairOff.x, hairOff.y, r * 1.02, r * 1.02, hair);
          ellipse(ctx, ph.x, ph.y, r * 0.95, r * 0.95, skin);
        }
      },
    });
  }

  // Racket: shaft + head ring in its real 3D plane (shows open/closed face).
  {
    const throat = sub(sk.racketHead, mul(sk.racketDir, 0.13));
    const butt = sub(sk.handR, mul(sk.racketDir, 0.08));
    seg(butt, throat, 0.022, '#1d1d1d');
    const ring: Pt[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ring.push(P(add(sk.racketHead, add(mul(sk.racketDir, Math.cos(a) * 0.135), mul(sk.racketSide, Math.sin(a) * 0.105)))));
    }
    const ph = P(sk.racketHead);
    items.push({
      depth: ph.depth - 0.02,
      draw: () => poly(ctx, ring, 'rgba(255,255,255,0.28)', '#1d1d1d', Math.max(1.5, 0.025 * ph.scale)),
    });
  }

  items.sort((a, b) => b.depth - a.depth);
  ctx.lineCap = 'round';
  for (const it of items) it.draw();
  ctx.lineCap = 'butt';
}

/** Screen position just above the player's head, for labels. */
export function labelAnchor(cam: Camera, x: number, z: number) {
  return cam.project(x, 2.0, z);
}
