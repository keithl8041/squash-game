import type { Camera } from '../engine/camera';
import { ellipse, line, poly, type Pt } from '../engine/draw';
import { clamp, lerp } from '../engine/math';
import { PLAYER, type ShotAnim } from '../game/player';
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
  /** Foot positions [x, lift, z]. */
  footL: V3;
  footR: V3;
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
  // High backswing, shoulders closed to the side wall: "this is going deep".
  drive: {
    prep: pose({ crouch: 0.2, lean: 0.25, torsoYaw: 1.1, footL: [0.15, 0, -0.45], footR: [0.35, 0, 0.25], hand: [0.35, 1.45, 0.22], aim: [0.25, 2.05, 0.4], face: [1, 0, 0], free: [-0.1, 1.15, -0.35] }),
    contact: pose({ crouch: 0.22, lean: 0.25, torsoYaw: 0.25, footL: [0.15, 0, -0.45], footR: [0.35, 0, 0.25], hand: [0.5, 1.0, -0.2], aim: [0.98, 0.9, -0.32], face: [0, 0, -1], free: [-0.35, 1.0, 0.0] }),
    follow: pose({ crouch: 0.2, lean: 0.2, torsoYaw: -0.55, footL: [0.15, 0, -0.45], footR: [0.35, 0, 0.25], hand: [-0.12, 1.5, -0.42], aim: [-0.5, 1.78, -0.2], face: [-0.5, 0.3, -0.8], free: [-0.4, 1.05, 0.15] }),
  },
  // Same high backswing, but a more open stance and the shoulders less turned.
  crossDrive: {
    prep: pose({ crouch: 0.2, lean: 0.25, torsoYaw: 0.75, footL: [0.0, 0, -0.45], footR: [0.35, 0, 0.2], hand: [0.4, 1.45, 0.18], aim: [0.4, 2.0, 0.35], face: [1, 0, 0], free: [-0.15, 1.15, -0.35] }),
    contact: pose({ crouch: 0.22, lean: 0.25, torsoYaw: -0.1, footL: [0.0, 0, -0.45], footR: [0.35, 0, 0.2], hand: [0.45, 1.0, -0.35], aim: [0.82, 0.9, -0.62], face: [-0.4, 0, -1], free: [-0.35, 1.0, 0.0] }),
    follow: pose({ crouch: 0.2, lean: 0.2, torsoYaw: -0.85, footL: [0.0, 0, -0.45], footR: [0.35, 0, 0.2], hand: [-0.3, 1.42, -0.38], aim: [-0.72, 1.5, -0.1], face: [-0.8, 0.3, -0.5], free: [-0.4, 1.05, 0.2] }),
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
    contact: pose({ crouch: 0.4, lean: 0.45, torsoYaw: 0.5, footL: LUNGE_L, footR: LUNGE_R, hand: [0.5, 0.95, -0.42], aim: [0.85, 0.85, -0.62], face: [0.1, 0.6, -0.8], free: [-0.35, 1.0, 0.15] }),
    follow: pose({ crouch: 0.38, lean: 0.45, torsoYaw: 0.3, footL: LUNGE_L, footR: LUNGE_R, hand: [0.45, 1.05, -0.62], aim: [0.7, 1.15, -0.92], face: [0.1, 0.7, -0.7], free: [-0.35, 1.0, 0.15] }),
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
  // Underarm-ish lob serve from an upright stance.
  serve: {
    prep: pose({ crouch: 0.08, lean: 0.15, torsoYaw: 0.9, hand: [0.4, 0.85, 0.15], aim: [0.6, 0.6, 0.4], face: [0, 0.7, -0.7], free: [0.2, 1.0, -0.3] }),
    contact: pose({ crouch: 0.1, lean: 0.15, torsoYaw: 0.4, hand: [0.45, 0.95, -0.2], aim: [0.82, 1.0, -0.4], face: [0, 0.4, -1], free: [-0.3, 1.0, 0.0] }),
    follow: pose({ crouch: 0.08, lean: 0.1, torsoYaw: -0.2, hand: [0.2, 1.6, -0.45], aim: [0.1, 2.1, -0.5], face: [0, 0.3, -1], free: [-0.3, 1.0, 0.1] }),
  },
};

// ------------------------------------------------------------------ blending

const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Blend two poses; legs and upper body can use different weights. */
export function lerpPose(a: Pose, b: Pose, upper: number, legs = upper): Pose {
  return {
    crouch: lerp(a.crouch, b.crouch, legs),
    lean: lerp(a.lean, b.lean, upper),
    torsoYaw: lerp(a.torsoYaw, b.torsoYaw, upper),
    footL: lerp3(a.footL, b.footL, legs),
    footR: lerp3(a.footR, b.footR, legs),
    hand: lerp3(a.hand, b.hand, upper),
    aim: lerp3(a.aim, b.aim, upper),
    face: lerp3(a.face, b.face, upper),
    free: lerp3(a.free, b.free, upper),
  };
}

const flipX = (v: V3): V3 => [-v[0], v[1], v[2]];

/** Backhand: mirror across the body. The racket stays in the right hand. */
export function mirrorPose(p: Pose): Pose {
  return {
    ...p,
    torsoYaw: -p.torsoYaw,
    footL: flipX(p.footR),
    footR: flipX(p.footL),
    hand: flipX(p.hand),
    aim: flipX(p.aim),
    face: flipX(p.face),
    free: flipX(p.free),
  };
}

function shiftY(p: Pose, dy: number): Pose {
  return {
    ...p,
    hand: [p.hand[0], p.hand[1] + dy, p.hand[2]],
    aim: [p.aim[0], p.aim[1] + dy, p.aim[2]],
  };
}

function runPose(phase: number, amt: number): Pose {
  const s = Math.sin(phase * Math.PI);
  const c = Math.cos(phase * Math.PI);
  const stride = 0.38 * amt;
  return {
    crouch: 0.08,
    lean: 0.1 + 0.3 * amt,
    torsoYaw: s * 0.15 * amt,
    footL: [-0.12, Math.max(0, c) * 0.18 * amt, -s * stride],
    footR: [0.12, Math.max(0, -c) * 0.18 * amt, s * stride],
    hand: [0.3, 1.1, -0.2 + s * 0.15 * amt],
    aim: [0.32, 1.62, -0.32 + s * 0.15 * amt],
    face: [0, 0, -1],
    free: [-0.25, 1.05, -0.15 - s * 0.2 * amt],
  };
}

export interface RigInput {
  x: number;
  z: number;
  facing: number;
  speed: number;
  runPhase: number;
  anim: ShotAnim | null;
}

export function evalPose(inp: RigInput): Pose {
  const runAmt = clamp(inp.speed / 2.5, 0, 1);
  const base = lerpPose(READY, runPose(inp.runPhase, runAmt), runAmt);
  const anim = inp.anim;
  if (!anim) return base;

  const set = SHOT_POSES[anim.kind];
  const T = SWING_TIMELINE;
  let shot: Pose;
  let w = 1;
  if (anim.phase === 'prep') {
    shot = set.prep;
    w = easeOut(clamp(anim.t / T.prepIn, 0, 1));
  } else {
    // Meet the ball at the height it was actually struck.
    const dy = clamp(anim.contactY - 0.95, -0.6, 1.3) * 0.85;
    const contact = shiftY(set.contact, dy);
    const follow = shiftY(set.follow, dy * 0.5);
    const t = anim.t;
    if (t < T.contact) shot = lerpPose(set.prep, contact, easeIn(t / T.contact));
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
  chest: V3;
  head: V3;
  /** Unit forward of the head (for hair / face). */
  headFwd: V3;
  hipL: V3; hipR: V3;
  kneeL: V3; kneeR: V3;
  footL: V3; footR: V3;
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

/** Build the skeleton in local body space. */
export function buildSkeleton(p: Pose): Skeleton {
  const pelvis: V3 = [0, 0.95 - p.crouch, 0];
  const ty = p.torsoYaw;
  const fwdC: V3 = [Math.sin(ty), 0, -Math.cos(ty)];
  const rightC: V3 = [Math.cos(ty), 0, Math.sin(ty)];
  const hy = ty * 0.5;
  const fwdH: V3 = [Math.sin(hy), 0, -Math.cos(hy)];
  const rightH: V3 = [Math.cos(hy), 0, Math.sin(hy)];

  const spine = 0.5;
  const chest = add(pelvis, [fwdC[0] * Math.sin(p.lean) * spine, Math.cos(p.lean) * spine, fwdC[2] * Math.sin(p.lean) * spine]);
  const head = add(chest, add(mul(fwdC, 0.05 + Math.sin(p.lean) * 0.08), [0, 0.27, 0]));

  const hipL = add(pelvis, mul(rightH, -0.1));
  const hipR = add(pelvis, mul(rightH, 0.1));
  const footTarget = (f: V3): V3 => [f[0], 0.06 + f[1], f[2]];
  const [kneeL, footL] = ik(hipL, footTarget(p.footL), LEG_UPPER, LEG_LOWER, add(hipL, add(mul(fwdH, 1), [-0.15, -0.4, 0])));
  const [kneeR, footR] = ik(hipR, footTarget(p.footR), LEG_UPPER, LEG_LOWER, add(hipR, add(mul(fwdH, 1), [0.15, -0.4, 0])));

  const shY: V3 = [0, -0.03, 0];
  const shL = add(add(chest, mul(rightC, -0.19)), shY);
  const shR = add(add(chest, mul(rightC, 0.19)), shY);
  const [elbowR, handR] = ik(shR, p.hand, ARM_UPPER, ARM_LOWER, add(shR, add(mul(rightC, 0.35), [0, -0.45, 0.3])));
  const [elbowL, handL] = ik(shL, p.free, ARM_UPPER, ARM_LOWER, add(shL, add(mul(rightC, -0.35), [0, -0.45, 0.3])));

  const racketDir = norm(sub(p.aim, handR));
  const racketHead = add(handR, mul(racketDir, RACKET_TO_HEAD));
  const n = norm(sub(p.face, mul(racketDir, dot(p.face, racketDir))));
  const racketSide = norm(cross(racketDir, n));

  return {
    pelvis, chest, head, headFwd: fwdC,
    hipL, hipR, kneeL, kneeR, footL, footR,
    shL, shR, elbowL, elbowR, handL, handR,
    racketDir, racketHead, racketSide,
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

export function drawRig(ctx: CanvasRenderingContext2D, cam: Camera, inp: RigInput, colors: RigColors): void {
  const sk = buildSkeleton(evalPose(inp));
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

  // Legs
  for (const [hip, knee, foot] of [[sk.hipL, sk.kneeL, sk.footL], [sk.hipR, sk.kneeR, sk.footR]] as [V3, V3, V3][]) {
    seg(hip, knee, 0.15, shorts);
    seg(knee, foot, 0.11, skin);
    const pf = P(foot);
    items.push({ depth: pf.depth - 0.01, draw: () => ellipse(ctx, pf.x, pf.y, 0.08 * pf.scale, 0.045 * pf.scale, shoes) });
  }

  // Torso as a quad between hips and shoulders, so it reads its turn.
  {
    const wide = (a: V3, b: V3, k: number): [V3, V3] => {
      const mid = mul(add(a, b), 0.5);
      return [add(mid, mul(sub(a, mid), k)), add(mid, mul(sub(b, mid), k))];
    };
    const [hl, hr] = wide(sk.hipL, sk.hipR, 1.45);
    const [sl, sr] = wide(sk.shL, sk.shR, 1.15);
    const pts = [P(hl), P(hr), P(sr), P(sl)];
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
