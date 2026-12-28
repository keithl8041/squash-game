import type { Camera } from '../../engine/camera';
import { clamp, lerp } from '../../engine/math';
import { BUILDS, FACE_NAMES, faceOf, type Build, type HairStyle, type Look } from '../looks';
import { RACQUETS } from '../racquet';
import { ik, type Skeleton } from '../rig';
import { boneMatrices } from './bones';
import type { V3 } from './field';
import { reachOf } from './index';
import type { Figure } from './renderer';

/**
 * The bar crowd as real bodies: posed from the same few numbers the flat ones
 * are (where the hands go, walking or sitting, how far down over the cue).
 */

/** Somebody in the club, in body space: x to their right, y up, -z ahead. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  /** rad: 0 = toward the front wall (away from us), + turns right. */
  facing: number;
  size: number;
  sit: boolean;
  /** Walk cycle (rad), or null standing. */
  stride: number | null;
  /** Extra height of the hips (m): jumping for joy. */
  up: number;
  /** Sagging, 0..1. */
  sink: number;
  sway: number;
  /** Hands, from the shoulder on that side: [left, right]. Null hangs at rest. */
  hands: [V3 | null, V3 | null];
  /** Folded over a pool table: 0..1, and the hands in body space from the floor. */
  bend?: { k: number; left: V3; right: V3; /** How far the hands have got there, if not as far as the rest of them. */ hands?: number };
  /** Which way whatever's in their right hand points: the fist closes round it. */
  grip?: V3;
  /** Chin up (rad), and turned to their right (rad). */
  nod: number;
  turn: number;
  mouth: number;
  blink: number;
  shape?: Shape;
}
/** Ordinary people of all sorts: none of them trains much. */
interface Body {
  build: Build;
  /** Against average height. */
  tall: number;
  /** Half the width between the shoulders (m). */
  half: number;
  /** Round-shouldered, 0..1. */
  stoop: number;
}
const body = (shoulders: number, waist: number, hips: number, limbs: number, arms: number, { belly = 0, bust = 0, jowl = 0, tall = 1, half = 0.17, stoop = 0 } = {}): Body => ({ build: { shoulders, waist, hips, limbs, arms, belly, bust, jowl }, tall, half, stoop });
export const BODIES = {
  average: body(0.92, 1.06, 1, 0.92, 0.85, { belly: 0.3, half: 0.172, stoop: 0.3 }),
  sporty: { build: BUILDS.strong, tall: 1.02, half: 0.185, stoop: 0 },
  slim: body(0.85, 0.86, 0.92, 0.85, 0.75, { jowl: -0.4, tall: 1.02, half: 0.16, stoop: 0.3 }),
  lanky: body(0.87, 0.85, 0.9, 0.84, 0.74, { jowl: -0.7, tall: 1.09, half: 0.166, stoop: 0.8 }),
  paunch: body(0.95, 1.18, 1.04, 0.94, 0.88, { belly: 1, jowl: 0.7, tall: 0.98, half: 0.175, stoop: 0.4 }),
  stout: body(1.04, 1.38, 1.24, 1.14, 1.06, { belly: 0.8, jowl: 1.1, tall: 0.94, half: 0.184, stoop: 0.2 }),
  older: body(0.86, 1.08, 1, 0.83, 0.73, { belly: 0.55, jowl: -0.3, tall: 0.95, half: 0.163, stoop: 1 }),
  petite: body(0.78, 0.83, 0.98, 0.82, 0.7, { bust: 0.7, jowl: -0.2, tall: 0.91, half: 0.147 }),
  curvy: body(0.84, 0.98, 1.18, 0.98, 0.84, { belly: 0.2, bust: 1.1, jowl: 0.3, tall: 0.94, half: 0.156 }),
  child: body(0.8, 0.86, 0.86, 0.84, 0.72, { jowl: 0.3, half: 0.147 }),
} satisfies Record<string, Body>;
export type Shape = keyof typeof BODIES;
export const tallness = (s?: Shape): number => BODIES[s ?? 'average'].tall;

export interface Dress { shirt: string; legs: string; hair: string; skin: string; cut?: 'long' | 'parted' | 'receding'; phase: number; look?: Look }

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

export function crowdSkeleton(p: Pose): Skeleton {
  const k = p.bend?.k ?? 0;
  const { half, stoop, build } = BODIES[p.shape ?? 'average'];
  const walk = p.stride !== null;
  const s = p.stride ?? 0;
  const hip = (p.sit ? 0.513 / p.size : walk ? 0.965 : 0.996) + p.up * (p.sit ? 0.5 : 1) + (walk ? 0.012 * Math.cos(2 * s) : 0);
  const over = k * 1.12 + p.sink * 0.22 + (p.sit ? -0.06 : 0) + (walk ? 0.05 : 0) + 0.13 * stoop * (1 - k);
  const back = k * 0.14;
  const pelvis: V3 = [p.sway, hip - 0.06 * k, back];
  /** Up the spine from the pelvis: `a` metres, leaning over. */
  const spine = (a: number, lean: number): V3 => [pelvis[0] + p.sway * a, pelvis[1] + a * Math.cos(lean), pelvis[2] - a * Math.sin(lean)];
  const waist = spine(0.25, over * 0.75);
  const chest = spine(0.5, over);
  const drop = 0.02 * p.sink;
  const across = (side: number): V3 => add(chest, [side * half, -0.03 * Math.cos(over) - drop - 0.012 * stoop, 0.03 * Math.sin(over) - 0.02 * stoop]);
  const [shL, shR] = [across(-1), across(1)];
  const head = add(chest, [0, 0.265 * Math.cos(over * 0.72) - 0.01 * p.sink, -0.265 * Math.sin(over * 0.72) - 0.025]);

  const leg = (side: -1 | 1): { hip: V3; knee: V3; foot: V3; toe: V3; heel: V3 } => {
    const root = add(pelvis, [side * 0.095, 0, 0]);
    let foot: V3;
    let lift = 0;
    let out = side * 0.12;
    if (p.sit) foot = [side * 0.11, 0.06, -0.4 + side * 0.03];
    else if (walk) {
      const a = s + (side > 0 ? 0 : Math.PI);
      foot = [side * 0.08, 0.06 + 0.1 * Math.max(0, Math.cos(a)), -0.3 * Math.sin(a)];
      // Heel up behind as it leaves the floor.
      lift = Math.max(0, -Math.sin(a)) * 0.07;
      out = side * 0.02;
    } else foot = [side * (0.12 + 0.03 * k), 0.06 + Math.max(0, p.up), side * (0.02 + 0.13 * k) + back * 0.5];
    const [knee, end] = ik(root, foot, 0.47, 0.47, [foot[0] + out, 0.6, foot[2] - 2]);
    const y = end[1] - 0.06;
    const splay = p.sit || walk ? 0.04 : 0.09;
    return { hip: root, knee, foot: end, toe: [end[0] + side * splay, y, end[2] - 0.19], heel: [end[0], y + lift, end[2] + 0.06] };
  };
  const [L, R] = [leg(-1), leg(1)];

  // Arms hang clear of whatever's under them.
  const clear = 0.05 + Math.max(0, 0.18 * build.hips - half - 0.01) + 0.02 * (build.belly ?? 0);
  const arm = (side: -1 | 1): [V3, V3] => {
    const sh = side < 0 ? shL : shR;
    const want = p.hands[side < 0 ? 0 : 1];
    let at: V3;
    if (p.bend && k > 0) {
      const down = side < 0 ? p.bend.left : p.bend.right;
      const rest = add(sh, want ?? [side * 0.05, -0.5, -0.06]);
      at = [0, 1, 2].map((i) => lerp(rest[i], down[i], p.bend!.hands ?? clamp(k * 1.3, 0, 1))) as V3;
    } else at = add(sh, want ?? (p.sit ? [side * -0.03, -0.42, -0.34] : [side * clear, -0.55, -0.05 - 0.3 * Math.sin(walk ? s + (side > 0 ? Math.PI : 0) : 0)]));
    // Elbows out and back; for the cueing arm, up behind.
    const pole: V3 = p.bend && k > 0.5 && side > 0 ? add(sh, [0.25, 0.35, 0.7]) : add(sh, [side * 0.35, at[1] > sh[1] + 0.3 ? 0 : -0.5, 0.35]);
    return ik(sh, at, 0.3, 0.29, pole);
  };
  const [elbowL, handL] = arm(-1);
  const [elbowR, handR] = arm(1);
  return {
    pelvis, waist, chest, head,
    headFwd: [Math.sin(p.turn), 0, -Math.cos(p.turn)], headPitch: p.nod - 0.4 * p.sink, headRoll: p.sway * 2,
    hipL: L.hip, hipR: R.hip, kneeL: L.knee, kneeR: R.knee, footL: L.foot, footR: R.foot,
    toeL: L.toe, toeR: R.toe, heelL: L.heel, heelR: R.heel,
    shL, shR, elbowL, elbowR, handL, handR,
    racketDir: p.grip ?? [0, 0.8, -0.6], racketHead: add(handR, [0, 0.4, -0.3]), racketSide: [1, 0, 0],
  };
}

function lookFor(d: Dress, shape: Shape): Look {
  const { build } = BODIES[shape];
  // One each of the others, before anyone's face comes round again.
  const face = shape === 'older' ? 'weathered' : shape === 'child' ? 'round' : shape === 'petite' ? 'soft' : FACE_NAMES[looks.size % (FACE_NAMES.length - 1)];
  const n = Math.floor(d.phase * 10);
  const style: HairStyle = d.cut === 'long' ? 'bob' : d.cut === 'receding' ? 'crop' : n % 3 === 1 ? 'curly' : 'short';
  return { face, skin: d.skin, hair: d.hair, style, build, beard: d.cut !== 'long' && n % 4 === 1, glasses: n % 5 === 2 };
}
const looks = new Map<number, Look>();

/** Ready to draw. `upper`: only from the waist up, for putting back on top of a table. */
export function crowdFigure(p: Pose, d: Dress, upper = false): Figure {
  let look = d.look ?? looks.get(d.phase);
  if (!look) looks.set(d.phase, (look = lookFor(d, p.shape ?? 'average')));
  const sk = crowdSkeleton(p);
  const at = { x: p.x, z: p.z, facing: p.facing, hop: p.y, lefty: false, size: p.size, skull: faceOf(look).wide };
  return {
    bones: boneMatrices(sk, at, look.build, null),
    reach: reachOf(sk, world(p)),
    x: p.x, z: p.z, look, racquet: RACQUETS[0], held: null, sway: [0, 0, 0], mouth: p.mouth, blink: p.blink,
    shirt: d.shirt, shorts: d.legs, shoes: '#241a14',
    crowd: { sleeves: Math.floor(d.phase * 10) % 2 === 0, upper },
  };
}

/** Body space to the world. */
export function world(p: Pose): (v: V3) => V3 {
  const [c, s] = [Math.cos(p.facing) * p.size, Math.sin(p.facing) * p.size];
  return (v) => [p.x + c * v[0] - s * v[2], p.y + v[1] * p.size, p.z + s * v[0] + c * v[2]];
}
/** The world to body space. */
export function intoBody(p: Pose): (v: V3) => V3 {
  const [c, s] = [Math.cos(p.facing) / p.size, Math.sin(p.facing) / p.size];
  return ([x, y, z]) => [c * (x - p.x) + s * (z - p.z), (y - p.y) / p.size, c * (z - p.z) - s * (x - p.x)];
}
export const onScreen = (cam: Camera, v: V3) => cam.project(v[0], v[1], v[2]);
