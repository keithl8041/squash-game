// Stroke clips: each shot as a timeline of key poses around the moment of
// contact (t = 0), evaluated with a kinetic chain (legs lead the hips, the
// hips lead the chest, the chest leads the arm; the racket lags behind the
// hand, then releases at contact). Poses are for a right-hander on the
// forehand side; backhands and left-handers are mirrored. See ART_BRIEF.md
// section 7 for what each key is meant to show.
import { clamp, lerp } from '../engine/math';
import type { ShotKind } from '../game/shots';
import { lerpPose, slerp, type Pose, type V3 } from './rig';

export type Ease = 'linear' | 'in' | 'out' | 'inout';

export interface Key {
  /** Seconds relative to contact. */
  t: number;
  pose: Pose;
  /** How the motion *into* this key accelerates, up to the top of the backswing (the swing itself is one spline). */
  ease?: Ease;
}

export interface Clip {
  keys: Key[];
  /** Backswing top: the clip holds here while waiting for the ball. */
  top: number;
}

/** How far each body part runs ahead of the arm (s): the proximal-to-distal chain. */
export const CHAIN = { legs: 0.045, hips: 0.03, chest: 0.015 } as const;

const EASE: Record<Ease, (u: number) => number> = {
  linear: (u) => u,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  inout: (u) => u * u * (3 - 2 * u),
};

/** Around these the hands swing (body space); the spline follows direction and distance separately, so hands keep to arcs. */
const SHOULDER: V3 = [0.19, 1.38, 0];
const FREE_SHOULDER: V3 = [-0.19, 1.38, 0];

/**
 * A cubic through the values at each key time: at rest at both ends, and
 * passing through every key in between at the average pace of its neighbours
 * (so nothing stops halfway through a swing).
 */
function through(ts: number[], vs: number[], i: number, t: number): number {
  const slope = (j: number) => {
    if (j <= 0 || j >= ts.length - 1) return 0;
    const k = incoming(ts, j, false);
    return ((vs[j] - vs[j - 1]) / (ts[j] - ts[j - 1])) * k + ((vs[j + 1] - vs[j]) / (ts[j + 1] - ts[j])) * (1 - k);
  };
  const h = ts[i + 1] - ts[i];
  const u = (t - ts[i]) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * vs[i] + (u3 - 2 * u2 + u) * h * slope(i) + (-2 * u3 + 3 * u2) * vs[i + 1] + (u3 - u2) * h * slope(i + 1);
}

/** How much of the pace through key j comes from the movement into it. The racket arm arrives at contact at full speed; otherwise the nearer key counts for more. */
function incoming(ts: number[], j: number, arm = true): number {
  if (arm && Math.abs(ts[j]) < 1e-6) return 0.85;
  const h0 = ts[j] - ts[j - 1];
  const h1 = ts[j + 1] - ts[j];
  return h1 / (h0 + h1);
}

/**
 * The same for directions, on the sphere: each stretch is a Bezier curve
 * whose handles follow the turn through its keys, so the hand and racket
 * sweep round in smooth arcs at an even pace.
 */
function sweep(ts: number[], ds: V3[], i: number, t: number): V3 {
  const h = ts[i + 1] - ts[i];
  /** A handle off key j, `reach` seconds along the turn through it (negative = back). */
  const handle = (j: number, reach: number): V3 => {
    if (j <= 0 || j >= ts.length - 1) return ds[j];
    const from = slerp(ds[j], ds[j - 1], -reach / (ts[j] - ts[j - 1]));
    const to = slerp(ds[j], ds[j + 1], reach / (ts[j + 1] - ts[j]));
    return slerp(to, from, incoming(ts, j));
  };
  const u = (t - ts[i]) / h;
  const [a, b, c, d] = [ds[i], handle(i, h / 3), handle(i + 1, -h / 3), ds[i + 1]];
  const bc = slerp(b, c, u);
  return slerp(slerp(slerp(a, b, u), bc, u), slerp(bc, slerp(c, d, u), u), u);
}

/** The forward swing and follow-through as one continuous movement, from the top of the backswing to the finish. */
function swing(keys: Key[], t: number): Pose {
  const ts = keys.map((k) => k.t);
  let i = 0;
  while (i < ts.length - 2 && t > ts[i + 1]) i++;
  const num = (f: (p: Pose) => number) => through(ts, keys.map((k) => f(k.pose)), i, t);
  const round = (pivot: V3, f: (p: Pose) => V3): V3 => {
    const off = (p: Pose): V3 => add(f(p), scale(pivot, -1));
    return add(pivot, scale(sweep(ts, keys.map((k) => unit(off(k.pose))), i, t), num((p) => Math.hypot(...off(p)))));
  };
  // Everything the blend knows how to default (toes, heels, look), then the moving parts on the spline.
  const base = lerpPose(keys[i].pose, keys[i + 1].pose, EASE.inout((t - ts[i]) / (ts[i + 1] - ts[i])));
  const hand = round(SHOULDER, (p) => p.hand);
  const turn = (f: (p: Pose) => V3) => sweep(ts, keys.map((k) => unit(f(k.pose))), i, t);
  const dir = turn((p) => add(p.aim, scale(p.hand, -1)));
  return {
    ...base,
    crouch: num((p) => p.crouch),
    lean: num((p) => p.lean),
    torsoYaw: num((p) => p.torsoYaw),
    hipYaw: num((p) => p.hipYaw ?? p.torsoYaw * 0.5),
    side: num((p) => p.side ?? 0),
    elbow: num((p) => p.elbow ?? 0),
    hand,
    aim: add(hand, scale(dir, 0.6)),
    face: turn((p) => p.face),
    free: round(FREE_SHOULDER, (p) => p.free),
  };
}

/** The clip's pose at time t (relative to contact), without the chain. */
function sample(clip: Clip, t: number): Pose {
  const k = clip.keys;
  if (t > clip.top && t < k[k.length - 1].t) return swing(k.filter((key) => key.t >= clip.top), t);
  if (t <= k[0].t) return k[0].pose;
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i].t) {
      const u = (t - k[i - 1].t) / (k[i].t - k[i - 1].t);
      return lerpPose(k[i - 1].pose, k[i].pose, EASE[k[i].ease ?? 'inout'](u));
    }
  }
  return k[k.length - 1].pose;
}

/** The pose at time t, with each body part sampled slightly ahead of the arm. */
export function clipPose(clip: Clip, t: number): Pose {
  const arm = sample(clip, t);
  const chest = sample(clip, t + CHAIN.chest);
  const hips = sample(clip, t + CHAIN.hips);
  const legs = sample(clip, t + CHAIN.legs);
  return {
    ...arm,
    torsoYaw: chest.torsoYaw,
    lean: chest.lean,
    side: chest.side,
    free: chest.free,
    hipYaw: hips.hipYaw ?? hips.torsoYaw * 0.5,
    crouch: legs.crouch,
    footL: legs.footL,
    footR: legs.footR,
    toeL: legs.toeL,
    toeR: legs.toeR,
    heelL: legs.heelL,
    heelR: legs.heelR,
  };
}

export const clipStart = (c: Clip) => c.keys[0].t;
export const clipEnd = (c: Clip) => c.keys[c.keys.length - 1].t;

// ------------------------------------------------------------------ authoring helpers

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return scale(a, 1 / l);
};

const BASE: Pose = {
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

/**
 * A pose from readable parts: `dir` is the racket shaft's direction from the
 * hand (unit-ised), the rest as in Pose.
 */
function P(p: Partial<Pose> & { dir?: V3 }): Pose {
  const { dir, ...rest } = p;
  const pose: Pose = { ...BASE, ...rest };
  if (dir) pose.aim = add(pose.hand, scale(unit(dir), 0.6));
  return pose;
}

/** Lean the whole clip's hand, racket and look up or down (contact height), weighted near contact. */
export function atHeight(pose: Pose, dy: number): Pose {
  return {
    ...pose,
    hand: [pose.hand[0], pose.hand[1] + dy, pose.hand[2]],
    aim: [pose.aim[0], pose.aim[1] + dy, pose.aim[2]],
    look: pose.look ? [pose.look[0], pose.look[1] + dy, pose.look[2]] : pose.look,
  };
}

// ------------------------------------------------------------------ the strokes

/** Closed stance for the forehand: left foot forward toward the ball, back foot side-on. */
const FH_FEET = { footL: [0.18, 0, -0.5] as V3, footR: [0.42, 0, 0.32] as V3, toeL: 0.55, toeR: 1.25 };
/** A deep lunge into the front of the court: front knee over the ankle, back leg long, back heel up. */
const FH_LUNGE = { footL: [0.3, 0, -0.72] as V3, footR: [0.22, 0, 0.42] as V3, toeL: 0.5, toeR: 1.35, heelR: 0.1 };
/** Upright and fairly square for the serve, front foot in the box. */
const SERVE_FEET = { footL: [-0.12, 0, -0.32] as V3, footR: [0.34, 0, 0.18] as V3, toeL: 0.15, toeR: 0.9 };
/** Where the head watches the ball come in, and the contact point (forehand side). */
const LOOK_IN: V3 = [0.9, 0.95, -0.2];
const LOOK_HIT: V3 = [1.0, 0.85, -0.6];
const LOOK_LOW: V3 = [0.9, 0.5, -0.85];

/** The shared start of the swing: the unit turn and the top of the backswing (disguise: drive, drop and lob all look alike here). */
function wind(feet: Partial<Pose>, crouch: number): Key[] {
  return [
    // Unit turn: shoulders and hips start round, racket coming up.
    { t: -0.45, pose: P({ ...feet, crouch: crouch - 0.06, lean: 0.22, torsoYaw: 0.7, hipYaw: 0.4, hand: [0.38, 1.2, -0.05], dir: [0.1, 1, 0.15], face: [1, 0, 0.2], free: [-0.05, 1.15, -0.4], look: LOOK_IN }) },
    // Top: racket high and back above the shoulder, elbow up, wrist cocked; free arm points at the ball.
    { t: -0.25, ease: 'out', pose: P({ ...feet, crouch, lean: 0.24, torsoYaw: 1.3, hipYaw: 0.75, side: -0.08, hand: [0.3, 1.58, 0.22], elbow: 0.55, dir: [-0.05, 0.75, 0.65], face: [0.9, 0.1, 0.3], free: [0.15, 1.25, -0.45], look: LOOK_IN }) },
  ];
}

/**
 * Forehand drive. Racket up and back early, wrist cocked; shoulders turned
 * further than the hips; the elbow leads down into the slot with the racket
 * head lagging; contact level with the lead foot, face square; a short
 * follow-through toward the front wall finishing about shoulder height,
 * elbow bent.
 */
const drive: Clip = {
  top: -0.25,
  keys: [
    ...wind(FH_FEET, 0.2),
    // Slot: hips open first, the elbow leads down and forward, the racket head trails behind the hand.
    { t: -0.07, ease: 'in', pose: P({ ...FH_FEET, crouch: 0.24, lean: 0.28, torsoYaw: 0.75, hipYaw: 0.25, side: 0.05, hand: [0.46, 1.02, -0.08], elbow: 0.25, dir: [0.35, 0.35, 0.85], face: [0.8, 0.2, -0.3], free: [-0.1, 1.1, -0.3], look: LOOK_HIT }) },
    // Contact: level with the lead foot, arm extended, racket released square to the front wall.
    { t: 0, ease: 'in', pose: P({ ...FH_FEET, crouch: 0.25, lean: 0.3, torsoYaw: 0.3, hipYaw: 0.0, side: 0.12, hand: [0.56, 0.98, -0.42], elbow: 0.1, dir: [0.95, -0.08, -0.3], face: [0.05, 0.15, -1], free: [-0.35, 1.05, -0.05], look: LOOK_HIT }) },
    // Extension through the ball toward the target.
    { t: 0.05, ease: 'linear', pose: P({ ...FH_FEET, crouch: 0.25, lean: 0.29, torsoYaw: 0.05, hipYaw: -0.1, side: 0.1, hand: [0.45, 1.12, -0.66], elbow: 0.05, dir: [0.55, 0.35, -0.75], face: [-0.45, 0.2, -0.85], free: [-0.38, 1.05, 0.05], look: LOOK_HIT }) },
    // Follow-through: short, finishing about shoulder height, elbow bending, wrist still cocked.
    { t: 0.17, ease: 'out', pose: P({ ...FH_FEET, crouch: 0.23, lean: 0.25, torsoYaw: -0.12, hipYaw: -0.15, side: 0.04, hand: [0.18, 1.3, -0.58], elbow: 0.15, dir: [-0.35, 0.6, -0.6], face: [-0.8, 0.2, -0.55], free: [-0.38, 1.05, 0.1] }) },
    { t: 0.3, ease: 'out', pose: P({ ...FH_FEET, crouch: 0.2, lean: 0.22, torsoYaw: -0.08, hipYaw: -0.1, hand: [0.22, 1.28, -0.48], elbow: 0.1, dir: [-0.25, 0.7, -0.45], face: [-0.8, 0.2, -0.5], free: [-0.35, 1.05, 0.1] }) },
  ],
};

/** Cross-court drive: the same backswing, then hips and shoulders open further and the ball is taken further in front. */
const crossDrive: Clip = {
  top: -0.25,
  keys: [
    ...wind(FH_FEET, 0.2),
    { t: -0.07, ease: 'in', pose: P({ ...FH_FEET, crouch: 0.24, lean: 0.28, torsoYaw: 0.6, hipYaw: 0.1, side: 0.05, hand: [0.46, 1.02, -0.15], elbow: 0.25, dir: [0.4, 0.35, 0.8], face: [0.8, 0.2, -0.3], free: [-0.15, 1.1, -0.25], look: LOOK_HIT }) },
    { t: 0, ease: 'in', pose: P({ ...FH_FEET, crouch: 0.25, lean: 0.3, torsoYaw: 0.05, hipYaw: -0.25, side: 0.1, hand: [0.5, 0.98, -0.6], elbow: 0.1, dir: [0.75, -0.08, -0.65], face: [-0.45, 0.15, -0.9], free: [-0.38, 1.05, 0.0], look: LOOK_HIT }) },
    { t: 0.05, ease: 'linear', pose: P({ ...FH_FEET, crouch: 0.25, lean: 0.29, torsoYaw: -0.25, hipYaw: -0.35, side: 0.08, hand: [0.3, 1.1, -0.7], elbow: 0.05, dir: [0.1, 0.35, -0.95], face: [-0.8, 0.2, -0.55], free: [-0.4, 1.05, 0.1], look: LOOK_HIT }) },
    { t: 0.17, ease: 'out', pose: P({ ...FH_FEET, crouch: 0.23, lean: 0.25, torsoYaw: -0.4, hipYaw: -0.35, hand: [-0.02, 1.3, -0.58], elbow: 0.15, dir: [-0.7, 0.55, -0.45], face: [-0.9, 0.2, 0.3], free: [-0.4, 1.05, 0.15] }) },
    { t: 0.3, ease: 'out', pose: P({ ...FH_FEET, crouch: 0.2, lean: 0.22, torsoYaw: -0.3, hipYaw: -0.25, hand: [0.02, 1.28, -0.5], elbow: 0.1, dir: [-0.6, 0.65, -0.4], face: [-0.9, 0.2, 0.3], free: [-0.38, 1.05, 0.12] }) },
  ],
};

/**
 * Kill: the drive's backswing (disguise), then down over the ball: knees bent,
 * contact low with the face a touch closed, and a short finish that stays low.
 */
function killClip(across: boolean): Clip {
  const yaw = across ? -0.25 : 0;
  const x = across ? -0.45 : 0.05;
  return {
    top: -0.25,
    keys: [
      ...wind(FH_FEET, 0.2),
      { t: -0.07, ease: 'in', pose: P({ ...FH_FEET, crouch: 0.32, lean: 0.36, torsoYaw: 0.75 + yaw * 0.6, hipYaw: 0.25 + yaw * 0.6, side: 0.05, hand: [0.46, 1.02, -0.12], elbow: 0.25, dir: [0.35, 0.45, 0.8], face: [0.8, 0.05, -0.3], free: [-0.12, 1.08, -0.28], look: LOOK_HIT }) },
      { t: 0, ease: 'in', pose: P({ ...FH_FEET, crouch: 0.36, lean: 0.42, torsoYaw: 0.3 + yaw, hipYaw: yaw, side: 0.12, hand: [0.54, 0.8, across ? -0.6 : -0.46], elbow: 0.1, dir: [across ? 0.75 : 0.95, -0.12, across ? -0.65 : -0.3], face: [x, -0.15, -1], free: [-0.38, 1.0, 0], look: LOOK_LOW }) },
      { t: 0.05, ease: 'linear', pose: P({ ...FH_FEET, crouch: 0.36, lean: 0.42, torsoYaw: 0.05 + yaw, hipYaw: -0.1 + yaw, side: 0.1, hand: [across ? 0.32 : 0.44, 0.78, -0.72], elbow: 0.05, dir: [across ? 0.15 : 0.5, 0, across ? -0.98 : -0.85], face: [x - 0.45, -0.2, -0.85], free: [-0.4, 1.0, 0.08], look: LOOK_LOW }) },
      { t: 0.17, ease: 'out', pose: P({ ...FH_FEET, crouch: 0.33, lean: 0.38, torsoYaw: -0.1 + yaw, hipYaw: -0.15 + yaw, side: 0.04, hand: [across ? 0.06 : 0.22, 0.88, -0.68], elbow: 0.1, dir: [across ? -0.6 : -0.25, 0.3, -0.8], face: [-0.8, -0.05, -0.5], free: [-0.4, 1.02, 0.12] }) },
      { t: 0.3, ease: 'out', pose: P({ ...FH_FEET, crouch: 0.26, lean: 0.3, torsoYaw: -0.08 + yaw, hipYaw: -0.1 + yaw, hand: [across ? 0.08 : 0.24, 1.0, -0.56], elbow: 0.1, dir: [across ? -0.5 : -0.2, 0.55, -0.6], face: [-0.8, 0.1, -0.5], free: [-0.38, 1.05, 0.12] }) },
    ],
  };
}

/** Boast: the ball let past the body, shoulders toward the back wall, the face angled into the near side wall. */
const boast: Clip = {
  top: -0.25,
  keys: [
    { t: -0.45, pose: P({ ...FH_FEET, crouch: 0.2, lean: 0.24, torsoYaw: 0.9, hipYaw: 0.55, hand: [0.38, 1.2, 0.05], dir: [0.05, 1, 0.25], face: [1, 0, 0.2], free: [-0.05, 1.15, -0.4], look: LOOK_IN }) },
    { t: -0.25, ease: 'out', pose: P({ ...FH_FEET, crouch: 0.28, lean: 0.3, torsoYaw: 1.65, hipYaw: 1.05, side: -0.08, hand: [0.22, 1.45, 0.45], elbow: 0.5, dir: [-0.15, 0.6, 0.8], face: [0.9, 0.1, 0.3], free: [0.15, 1.2, -0.4], look: [0.9, 0.9, 0.3] }) },
    { t: -0.07, ease: 'in', pose: P({ ...FH_FEET, crouch: 0.3, lean: 0.3, torsoYaw: 1.2, hipYaw: 0.8, side: 0.05, hand: [0.45, 1.0, 0.28], elbow: 0.25, dir: [0.25, 0.35, 0.9], face: [0.9, 0.2, -0.1], free: [0.0, 1.1, -0.3], look: [1.0, 0.85, 0.15] }) },
    // Contact behind the lead foot, strings toward the right side wall.
    { t: 0, ease: 'in', pose: P({ ...FH_FEET, crouch: 0.3, lean: 0.3, torsoYaw: 1.0, hipYaw: 0.65, side: 0.1, hand: [0.55, 0.95, 0.12], elbow: 0.1, dir: [0.95, -0.1, 0.25], face: [0.95, 0.1, 0.25], free: [-0.2, 1.05, -0.15], look: [1.0, 0.85, 0.15] }) },
    { t: 0.05, ease: 'linear', pose: P({ ...FH_FEET, crouch: 0.3, lean: 0.28, torsoYaw: 0.85, hipYaw: 0.55, hand: [0.62, 1.05, -0.05], elbow: 0.05, dir: [0.85, 0.3, -0.25], face: [0.8, 0.2, -0.55] }) },
    { t: 0.17, ease: 'out', pose: P({ ...FH_FEET, crouch: 0.27, lean: 0.25, torsoYaw: 0.7, hipYaw: 0.45, hand: [0.58, 1.25, -0.2], elbow: 0.2, dir: [0.5, 0.75, -0.35], face: [0.6, 0.2, -0.75] }) },
    { t: 0.3, ease: 'out', pose: P({ ...FH_FEET, crouch: 0.24, lean: 0.22, torsoYaw: 0.5, hipYaw: 0.35, hand: [0.5, 1.25, -0.25], elbow: 0.15, dir: [0.35, 0.85, -0.3], face: [0.6, 0.2, -0.75] }) },
  ],
};

/**
 * Drop: the drive's backswing for disguise, but out of a deep lunge; the
 * forward swing slows, the face opens, contact is low in front of the lead
 * foot with a little slice; a short, guiding follow-through.
 */
const drop: Clip = {
  top: -0.25,
  keys: [
    ...wind(FH_FEET, 0.22),
    { t: -0.09, ease: 'inout', pose: P({ ...FH_LUNGE, crouch: 0.42, lean: 0.4, torsoYaw: 0.8, hipYaw: 0.4, hand: [0.46, 0.92, -0.25], elbow: 0.2, dir: [0.6, 0.55, 0.45], face: [0.5, 0.65, -0.55], free: [-0.25, 1.0, 0.05], look: LOOK_LOW }) },
    { t: 0, ease: 'inout', pose: P({ ...FH_LUNGE, crouch: 0.45, lean: 0.42, torsoYaw: 0.55, hipYaw: 0.3, hand: [0.5, 0.72, -0.62], elbow: 0.1, dir: [0.85, -0.12, -0.5], face: [0.1, 0.72, -0.68], free: [-0.42, 0.95, 0.2], look: LOOK_LOW }) },
    { t: 0.07, ease: 'out', pose: P({ ...FH_LUNGE, crouch: 0.45, lean: 0.42, torsoYaw: 0.45, hipYaw: 0.25, hand: [0.46, 0.75, -0.8], elbow: 0.05, dir: [0.65, -0.05, -0.75], face: [0.05, 0.7, -0.7], free: [-0.45, 0.95, 0.25], look: LOOK_LOW }) },
    { t: 0.3, ease: 'out', pose: P({ ...FH_LUNGE, crouch: 0.42, lean: 0.38, torsoYaw: 0.4, hipYaw: 0.2, hand: [0.42, 0.85, -0.78], elbow: 0.05, dir: [0.55, 0.2, -0.8], face: [0.05, 0.7, -0.7], free: [-0.45, 0.95, 0.25] }) },
  ],
};

/** Cross-court drop: as the drop, with the face angled across the court. */
const crossDrop: Clip = {
  top: -0.25,
  keys: [
    ...wind(FH_FEET, 0.22),
    { t: -0.09, ease: 'inout', pose: P({ ...FH_LUNGE, crouch: 0.42, lean: 0.4, torsoYaw: 0.65, hipYaw: 0.3, hand: [0.46, 0.92, -0.3], elbow: 0.2, dir: [0.6, 0.55, 0.4], face: [0.2, 0.65, -0.7], free: [-0.25, 1.0, 0.05], look: LOOK_LOW }) },
    { t: 0, ease: 'inout', pose: P({ ...FH_LUNGE, crouch: 0.45, lean: 0.42, torsoYaw: 0.3, hipYaw: 0.15, hand: [0.45, 0.72, -0.68], elbow: 0.1, dir: [0.7, -0.12, -0.7], face: [-0.45, 0.65, -0.6], free: [-0.42, 0.95, 0.2], look: LOOK_LOW }) },
    { t: 0.07, ease: 'out', pose: P({ ...FH_LUNGE, crouch: 0.45, lean: 0.42, torsoYaw: 0.15, hipYaw: 0.1, hand: [0.32, 0.75, -0.82], elbow: 0.05, dir: [0.35, -0.05, -0.93], face: [-0.5, 0.6, -0.6], free: [-0.45, 0.95, 0.25], look: LOOK_LOW }) },
    { t: 0.3, ease: 'out', pose: P({ ...FH_LUNGE, crouch: 0.42, lean: 0.38, torsoYaw: 0.1, hipYaw: 0.05, hand: [0.28, 0.85, -0.8], elbow: 0.05, dir: [0.25, 0.2, -0.95], face: [-0.5, 0.6, -0.6], free: [-0.45, 0.95, 0.25] }) },
  ],
};

/** Lob: out of the lunge, the racket head drops right under the ball with a very open face, then lifts low to high, finishing high. */
function lobClip(across: boolean): Clip {
  const x = across ? -0.45 : 0;
  return {
    top: -0.25,
    keys: [
      ...wind(FH_FEET, 0.22),
      { t: -0.08, ease: 'inout', pose: P({ ...FH_LUNGE, crouch: 0.44, lean: 0.38, torsoYaw: 0.75, hipYaw: 0.4, hand: [0.46, 0.6, -0.25], elbow: 0.15, dir: [0.85, -0.45, 0.25], face: [0.0, 0.95, -0.3], free: [-0.3, 1.0, 0.1], look: LOOK_LOW }) },
      { t: 0, ease: 'in', pose: P({ ...FH_LUNGE, crouch: 0.42, lean: 0.34, torsoYaw: across ? 0.15 : 0.4, hipYaw: 0.2, hand: [0.52, 0.66, -0.55], elbow: 0.1, dir: [0.85, -0.25, -0.45], face: [x, 0.85, -0.5], free: [-0.38, 1.0, 0.15], look: LOOK_LOW }) },
      { t: 0.08, ease: 'linear', pose: P({ ...FH_LUNGE, crouch: 0.38, lean: 0.28, torsoYaw: across ? -0.1 : 0.15, hipYaw: 0.1, hand: [0.4, 1.15, -0.65], elbow: 0.05, dir: [0.3, 0.75, -0.6], face: [x, 0.6, -0.8], free: [-0.4, 1.0, 0.15] }) },
      { t: 0.22, ease: 'out', pose: P({ ...FH_LUNGE, crouch: 0.32, lean: 0.2, torsoYaw: across ? -0.35 : -0.1, hipYaw: 0.0, hand: [0.22, 1.62, -0.5], elbow: 0.1, dir: [-0.05, 0.95, -0.3], face: [x, 0.4, -0.9], free: [-0.38, 1.05, 0.15] }) },
      { t: 0.32, ease: 'out', pose: P({ ...FH_LUNGE, crouch: 0.3, lean: 0.2, torsoYaw: across ? -0.3 : -0.05, hipYaw: 0.0, hand: [0.24, 1.55, -0.45], elbow: 0.1, dir: [0.0, 0.95, -0.25], face: [x, 0.4, -0.9], free: [-0.36, 1.05, 0.15] }) },
    ],
  };
}

/** Wider than the other serves, side-on, with the weight on the front foot. */
const LOB_FEET = { footL: [-0.16, 0, -0.42] as V3, footR: [0.4, 0, 0.24] as V3, toeL: 0.3, toeR: 1.1, heelR: 0.04 };
/**
 * Lob serve, after footage of Alex: racket up in front, dropped back and low
 * as the other arm reaches out with the ball, then swung low to high with the
 * ball met well out to the side, wrapping round over the far shoulder.
 */
const lobServe: Clip = {
  top: -0.2,
  keys: [
    { t: -0.45, pose: P({ ...LOB_FEET, crouch: 0.1, lean: 0.18, torsoYaw: 0.6, hipYaw: 0.35, hand: [0.42, 1.12, -0.2], dir: [0.3, 0.9, 0.05], face: [0.2, 0.3, -0.9], free: [0.2, 1.1, -0.4], look: [0.4, 1.0, -0.6] }) },
    { t: -0.2, ease: 'out', pose: P({ ...LOB_FEET, crouch: 0.16, lean: 0.24, torsoYaw: 1.0, hipYaw: 0.55, side: 0.04, hand: [0.42, 0.72, 0.2], elbow: 0.1, dir: [0.6, -0.5, 0.6], face: [0, 0.8, -0.6], free: [0.3, 1.25, -0.5], look: [0.6, 1.0, -0.4] }) },
    { t: 0, ease: 'in', pose: P({ ...LOB_FEET, crouch: 0.13, lean: 0.2, torsoYaw: 0.35, hipYaw: 0.2, side: 0.08, hand: [0.56, 0.88, -0.32], elbow: 0.05, dir: [0.9, 0.05, -0.42], face: [0, 0.65, -0.75], free: [-0.32, 1.0, 0.0], look: [0.8, 0.9, -0.5] }) },
    { t: 0.1, ease: 'linear', pose: P({ ...LOB_FEET, crouch: 0.1, lean: 0.14, torsoYaw: 0.05, hipYaw: 0.05, hand: [0.42, 1.36, -0.52], elbow: 0.05, dir: [0.3, 0.85, -0.45], face: [-0.1, 0.5, -0.85], free: [-0.34, 1.0, 0.05] }) },
    { t: 0.3, ease: 'out', pose: P({ ...LOB_FEET, crouch: 0.08, lean: 0.1, torsoYaw: -0.25, hipYaw: -0.1, hand: [0.06, 1.55, -0.44], elbow: 0.3, dir: [-0.6, 0.75, 0.05], face: [-0.5, 0.4, -0.75], free: [-0.32, 1.0, 0.1] }) },
  ],
};

/** Hard serve: played like a volley, racket taken up behind the head and thrown flat; the corner serve shares the start (disguise). */
function hardServeClip(corner: boolean): Clip {
  const across = corner ? -0.5 : 0;
  return {
    top: -0.2,
    keys: [
      { t: -0.45, pose: P({ ...SERVE_FEET, crouch: 0.12, lean: 0.12, torsoYaw: 0.6, hipYaw: 0.35, hand: [0.38, 1.3, 0.0], dir: [0.1, 1, 0.2], face: [1, 0, 0.2], free: [0.1, 1.2, -0.4], look: [0.3, 1.1, -0.6] }) },
      { t: -0.2, ease: 'out', pose: P({ ...SERVE_FEET, crouch: 0.14, lean: 0.1, torsoYaw: 1.15, hipYaw: 0.65, hand: [0.26, 1.72, 0.2], elbow: 0.8, dir: [-0.25, 0.55, 0.8], face: [1, 0, 0.2], free: [0.0, 1.25, -0.45], look: [0.5, 1.1, -0.4] }) },
      { t: -0.06, ease: 'in', pose: P({ ...SERVE_FEET, crouch: 0.16, lean: 0.2, torsoYaw: 0.75, hipYaw: 0.35, hand: [0.45, 1.3, -0.1], elbow: 0.4, dir: [0.3, 0.45, 0.85], face: [0.9, 0.1, -0.3], free: [-0.2, 1.1, -0.2], look: [0.7, 1.1, -0.5] }) },
      { t: 0, ease: 'in', pose: P({ ...SERVE_FEET, crouch: 0.18, lean: 0.28, torsoYaw: corner ? -0.1 : 0.25, hipYaw: 0.05, hand: [0.52, 1.12, -0.45], elbow: 0.15, dir: [0.9, 0.05, corner ? -0.7 : -0.4], face: [across, 0.05, -0.95], free: [-0.35, 1.0, 0.0], look: [0.8, 1.0, -0.6] }) },
      { t: 0.08, ease: 'linear', pose: P({ ...SERVE_FEET, crouch: 0.18, lean: 0.28, torsoYaw: corner ? -0.35 : -0.05, hipYaw: -0.1, hand: [0.32, 1.12, -0.66], elbow: 0.1, dir: [0.2, 0.3, -0.95], face: [-0.6, 0.2, -0.75], free: [-0.38, 1.05, 0.1] }) },
      { t: 0.25, ease: 'out', pose: P({ ...SERVE_FEET, crouch: 0.16, lean: 0.24, torsoYaw: corner ? -0.45 : -0.15, hipYaw: -0.15, hand: [0.12, 1.25, -0.6], elbow: 0.15, dir: [-0.45, 0.55, -0.7], face: [-0.8, 0.2, -0.5], free: [-0.38, 1.05, 0.1] }) },
    ],
  };
}

export const CLIPS: Record<ShotKind, Clip> = {
  drive,
  crossDrive,
  kill: killClip(false),
  crossKill: killClip(true),
  boast,
  drop,
  crossDrop,
  lob: lobClip(false),
  crossLob: lobClip(true),
  lobServe,
  hardServe: hardServeClip(false),
  cornerServe: hardServeClip(true),
};

/**
 * Backhand: the forehand mirrored across the body (racket hand on the left
 * side), plus what's different about it: a bigger shoulder turn in the
 * backswing (back partly to the front wall), the free hand on the racket
 * throat in the backswing, and the free arm opening back for balance from
 * contact on (the arms open like a "T").
 */
export function backhandPose(mirrored: Pose, t: number, top: number): Pose {
  // How "wound up" the backswing is: builds to the top, held, then unwinds by contact.
  const wound = t <= top ? clamp((t + 0.45) / (top + 0.45), 0, 1) : clamp(1 - (t - top) / -top, 0, 1);
  // From just before contact the free arm opens back.
  const open = clamp((t + 0.04) / 0.08, 0, 1);
  const throat: V3 = [mirrored.hand[0] + 0.12, mirrored.hand[1] - 0.08, mirrored.hand[2] - 0.05];
  const back: V3 = [-0.3, 1.12, 0.42];
  return {
    ...mirrored,
    torsoYaw: mirrored.torsoYaw - 0.25 * wound,
    free: lerp3(lerp3(mirrored.free, throat, 0.85 * wound), back, open),
  };
}

const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** The ready position (racket up in front, knees bent), for blending in and out of clips. */
export const READY_POSE: Pose = P({ crouch: 0.14, lean: 0.2, hand: [0.32, 1.12, -0.3], dir: [0.1, 0.95, -0.2], face: [0, 0, -1], free: [-0.25, 1.0, -0.25] });

