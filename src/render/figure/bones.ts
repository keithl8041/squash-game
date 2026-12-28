import type { Build } from '../looks';
import { ANKLE_Y, ik, mirrorSkeleton, type Skeleton } from '../rig';
import { BONE, BONES, LEFT, NECK_BASE, NECK_TOP, REST } from './anatomy';
import { cross3, frame, type V3 } from './field';

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.sqrt(dot(a, a)) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
type Axes = [V3, V3, V3];

/** Turn `v` about the unit axis `k` by `a` (rad). */
function spin(v: V3, k: V3, a: number): V3 {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const q = cross3(k, v);
  const d = dot(k, v) * (1 - c);
  return [v[0] * c + q[0] * s + k[0] * d, v[1] * c + q[1] * s + k[1] * d, v[2] * c + q[2] * s + k[2] * d];
}
/** `x` turned the shortest way that takes direction `from` to `to`. */
function swing(x: V3, from: V3, to: V3): V3 {
  const c = Math.max(-1, Math.min(1, dot(from, to)));
  const k = cross3(from, to);
  const s = Math.sqrt(dot(k, k));
  return s < 1e-5 ? x : spin(x, [k[0] / s, k[1] / s, k[2] / s], Math.atan2(s, c));
}
/** How far (rad) `b` is round `axis` from `a`. */
const twist = (a: V3, b: V3, axis: V3) => Math.atan2(dot(cross3(a, b), axis), dot(a, b));
const of = (m: Axes, v: V3): V3 => [m[0][0] * v[0] + m[1][0] * v[1] + m[2][0] * v[2], m[0][1] * v[0] + m[1][1] * v[1] + m[2][1] * v[2], m[0][2] * v[0] + m[1][2] * v[1] + m[2][2] * v[2]];

/** The furthest (rad) the head turns or tips from the chest. */
const NECK_MAX = 1.25;

export interface Place {
  x: number;
  z: number;
  facing: number;
  hop: number;
  lefty: boolean;
  /** Overall size: juniors are smaller. */
  size?: number;
  /** How wide the head is (1 = usual). */
  skull?: number;
}

/** What's in the free hand, held which way up. */
export interface Held {
  up: V3;
}

/**
 * Skinning matrices (three rows of four a bone, rest pose to world) for a
 * skeleton. Bones carry the build: wider shoulders, thicker limbs.
 */
export function boneMatrices(sk0: Skeleton, at: Place, build: Build, held: Held | null, out = new Float32Array(BONES * 12)): Float32Array {
  // Left-handers are worked out right-handed, and the whole figure mirrored.
  const sk = at.lefty ? mirrorSkeleton(sk0) : sk0;
  const flip = at.lefty ? -1 : 1;
  const big = at.size ?? 1;
  const [c, s] = [Math.cos(at.facing), Math.sin(at.facing)];
  const set = (b: number, m: Axes, o: V3, sx = 1, sz = sx) => {
    const r = REST[b];
    // pose = axes * scale * rest-axes transposed, then the positions.
    const k = [sx, 1, sz];
    const m3 = (i: number, j: number) => m[0][i] * k[0] * r[0][j] + m[1][i] * k[1] * r[1][j] + m[2][i] * k[2] * r[2][j];
    const l = [0, 1, 2].map((i) => {
      const row = [m3(i, 0), m3(i, 1), m3(i, 2)];
      return [...row, o[i] - (row[0] * r[3][0] + row[1] * r[3][1] + row[2] * r[3][2])];
    });
    const p = b * 12;
    for (let j = 0; j < 4; j++) {
      const lx = l[0][j] * flip * big;
      const lz = l[2][j] * big;
      out[p + j] = c * lx - s * lz + (j === 3 ? at.x : 0);
      out[p + 4 + j] = l[1][j] * big + (j === 3 ? at.hop : 0);
      out[p + 8 + j] = s * lx + c * lz + (j === 3 ? at.z : 0);
    }
  };

  const upright = (up: V3, right: V3): Axes => frame([-up[0], -up[1], -up[2]], right);
  const hipRight = norm(sub(sk.hipR, sk.hipL));
  const chestRight = norm(sub(sk.shR, sk.shL));
  const midRight = norm(add(hipRight, chestRight));
  const pelvis = upright(norm(add(norm(sub(sk.waist, sk.pelvis)), [0, 1, 0], 0.6)), hipRight);
  const waist = upright(norm(sub(sk.chest, sk.pelvis)), midRight);
  const chest = upright(norm(sub(sk.chest, sk.waist)), chestRight);
  set(BONE.pelvis, pelvis, sk.pelvis, build.hips);
  set(BONE.waist, waist, sk.waist, 0.5 + 0.5 * build.waist, build.waist);
  set(BONE.chest, chest, sk.chest, build.shoulders, 0.4 + 0.6 * build.shoulders);

  const pitch = sk.headPitch ?? 0;
  let fwd: V3 = norm([sk.headFwd[0] * Math.cos(pitch), Math.sin(pitch), sk.headFwd[2] * Math.cos(pitch)]);
  // Only so far from where the chest points: a neck gives out before the eyes do.
  const ahead: V3 = [-chest[2][0], -chest[2][1], -chest[2][2]];
  const off = Math.acos(Math.max(-1, Math.min(1, dot(ahead, fwd))));
  if (off > NECK_MAX) {
    const k = cross3(ahead, fwd);
    fwd = Math.hypot(...k) < 1e-4 ? ahead : spin(ahead, norm(k), NECK_MAX);
  }
  const roll = sk.headRoll ?? 0;
  const level = norm(cross3(fwd, norm(add([0, 0.7, 0], chest[1], 0.5))));
  const headRight = spin(level, fwd, roll);
  const headUp = spin(cross3(level, fwd), fwd, roll);
  // The neck takes half the turn. It never changes length: the head goes where the top of it is, and nods from there.
  const neck = upright(norm(add(chest[1], headUp)), norm(add(chest[0], headRight)));
  const head = upright(headUp, headRight);
  const base = add(sk.chest, of(chest, sub(NECK_BASE, REST[BONE.chest][3])));
  const top = add(base, of(neck, sub(NECK_TOP, NECK_BASE)));
  set(BONE.neck, neck, base, Math.min(0.5 + 0.5 * build.limbs, Math.max(0.82, 0.98 * build.shoulders)));
  set(BONE.head, head, add(top, of(head, sub(REST[BONE.head][3], NECK_TOP))), at.skull ?? 1, 0.5 + 0.5 * (at.skull ?? 1));

  const g = build.limbs;
  const ga = build.arms ?? g;
  for (const side of [0, LEFT]) {
    const R = side === 0;
    // ---- arm
    const [sh, el, ha] = R ? [sk.shR, sk.elbowR, sk.handR] : [sk.shL, sk.elbowL, sk.handL];
    const u = norm(sub(el, sh));
    const l = norm(sub(ha, el));
    const rest = REST[BONE.upperA + side];
    const down: V3 = [-rest[1][0], -rest[1][1], -rest[1][2]];
    const carried = swing(of(chest, rest[0]), of(chest, down), u);
    const bent = cross3(u, l);
    const flex = Math.sqrt(dot(bent, bent));
    // A straight arm has no hinge of its own: carry the shoulder's round.
    const hinge = norm(add([bent[0], bent[1], bent[2]], carried, Math.max(0, 0.25 - flex)));
    const turn = twist(frame(u, carried)[0], frame(u, hinge)[0], u);
    set(BONE.upperA + side, frame(u, spin(carried, u, turn * 0.4)), sh, ga);
    set(BONE.upperB + side, frame(u, hinge), sh, ga);
    set(BONE.foreA + side, frame(l, hinge), el, ga);
    if (R) {
      // The wrist's broad side lies along the grip, thumb toward the racquet head.
      const across = add(sk.racketDir, l, -dot(sk.racketDir, l));
      const thumb = norm(add(across, frame(l, hinge)[2], -0.12));
      const wristX = cross3([-l[0], -l[1], -l[2]], [-thumb[0], -thumb[1], -thumb[2]]);
      set(BONE.foreB, frame(l, wristX), el, ga);
      const hx = norm(add(add(l, sk.racketDir, -dot(l, sk.racketDir)), sk.racketSide, 0.05));
      const hy = sk.racketDir;
      const x = norm(add(hx, hy, -dot(hx, hy)));
      set(BONE.hand, [x, hy, cross3(x, hy)], ha, 1);
      set(BONE.racquet, [sk.racketSide, hy, cross3(sk.racketSide, hy)], ha);
    } else {
      set(BONE.foreB + side, frame(l, hinge), el, ga);
      set(BONE.hand + side, frame(l, hinge), ha, 1);
      if (held) set(BONE.held, upright(held.up, chestRight), ha);
    }
    // ---- leg
    const [hip, toe, heel] = R ? [sk.hipR, sk.toeR, sk.heelR] : [sk.hipL, sk.toeL, sk.heelL];
    let [knee, ankle] = R ? [sk.kneeR, sk.footR] : [sk.kneeL, sk.footL];
    const flat = norm([toe[0] - heel[0], 0, toe[2] - heel[2]]);
    const lift = Math.max(0, heel[1] - 0.01 - toe[1]);
    const right = cross3(flat, [0, 1, 0]);
    const f = norm(add(flat, [0, 1, 0], -lift / 0.19));
    const foot: Axes = [right, cross3([-f[0], -f[1], -f[2]], right), [-f[0], -f[1], -f[2]]];
    const ball: V3 = [0, -0.05, -0.115];
    if (lift > 0.004) {
      // Up on the toes: the ankle rises over the ball of the foot, and the knee gives.
      const ground: V3 = [ankle[0] + flat[0] * 0.115, ankle[1] - ANKLE_Y + 0.01, ankle[2] + flat[2] * 0.115];
      ankle = sub(ground, of(foot, ball));
      [knee, ankle] = ik(hip, ankle, 0.47, 0.47, add(knee, flat, 0.3));
    }
    const th = norm(sub(knee, hip));
    const sn = norm(sub(ankle, knee));
    const bend = cross3(sn, th);
    const hingeL = norm(add(right, bend, 2.5));
    const restL = REST[BONE.thighA + side];
    const hang = swing(of(pelvis, restL[0]), of(pelvis, [-restL[1][0], -restL[1][1], -restL[1][2]]), th);
    const tw = twist(frame(th, hang)[0], frame(th, hingeL)[0], th);
    set(BONE.thighA + side, frame(th, spin(hang, th, tw * 0.4)), hip, g);
    set(BONE.thighB + side, frame(th, hingeL), hip, g);
    set(BONE.shin + side, frame(sn, norm(add(hingeL, right, 0.6))), knee, g);
    set(BONE.foot + side, foot, ankle);
    // The toes stay flat on the floor while the heel comes up.
    const level: Axes = [right, [0, 1, 0], [-flat[0], 0, -flat[2]]];
    set(BONE.toe + side, level, sub(add(ankle, of(foot, ball)), of(level, ball)));
  }
  return out;
}
