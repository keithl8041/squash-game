import { clamp } from '../../engine/math';
import { ik, type RigInput, type Skeleton } from '../rig';
import type { V3 } from './field';

/**
 * What a body does by itself on top of the pose it's told to hold: breathing,
 * getting out of breath, rising and falling at a run, weight shifting from
 * foot to foot, eyes on the ball, and cloth and hair that trail behind.
 * Looks only: the feet stay planted and the racquet still meets the ball.
 */

interface State {
  time: number;
  /** Running speed (m/s), smoothed, and how it's changing. */
  vx: number; vz: number;
  ax: number; az: number;
  /** 0 rested .. 1 blowing hard. */
  puff: number;
  breath: number;
  /** Where the loose cloth has got to, and how fast it's going. */
  cloth: V3;
  clothV: V3;
  headYaw: number | null;
  headPitch: number;
  bob: number;
}
const states = new WeakMap<object, State>();

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Cloth on a spring: how fast it swings (rad/s) and how soon it settles. */
const CLOTH_W = 17;
const CLOTH_DAMP = 0.42;
const CLOTH_MAX = 0.05;
/** How quickly the head comes round (1/s). */
const HEAD_RATE = 11;
/** The fastest it turns (rad/s); it nods at half that. */
const HEAD_MAX = 9;

export interface Alive {
  sk: Skeleton;
  sway: V3;
  mouth: number;
  blink: number;
}

/** Shut for a moment every few seconds, never in time with anyone else. */
export function blinkAt(time: number, seed: number): number {
  const t = (time + seed * 7.3) % (2.9 + ((seed * 13) % 1) * 1.8);
  return t < 0.14 ? Math.sin((t / 0.14) * Math.PI) : 0;
}

export function enliven(sk0: Skeleton, inp: RigInput, key: object, time: number, seed: number): Alive {
  const vx = inp.vx ?? 0;
  const vz = inp.vz ?? 0;
  let s = states.get(key);
  const pelvis0: V3 = [inp.x, sk0.pelvis[1] + (inp.hop ?? 0), inp.z];
  // First seen, gone back in time, or put somewhere else.
  if (!s || time < s.time || time - s.time > 0.5 || Math.hypot(s.cloth[0] - pelvis0[0], s.cloth[2] - pelvis0[2]) > 0.8) {
    s = { time, vx, vz, ax: 0, az: 0, puff: s?.puff ?? 0, breath: seed * 6, cloth: pelvis0, clothV: [0, 0, 0], headYaw: null, headPitch: 0, bob: 0 };
    states.set(key, s);
  }
  const dt = clamp(time - s.time, 0, 0.05);
  s.time = time;
  const speed = Math.hypot(vx, vz);
  if (dt > 0) {
    const e = 1 - Math.exp(-dt / 0.07);
    const [nvx, nvz] = [s.vx + (vx - s.vx) * e, s.vz + (vz - s.vz) * e];
    s.ax += ((nvx - s.vx) / dt - s.ax) * e;
    s.az += ((nvz - s.vz) / dt - s.az) * e;
    s.vx = nvx;
    s.vz = nvz;
    // About ten seconds of hard running to be out of breath, and longer to get it back.
    s.puff = clamp(s.puff + dt * (speed > 1 ? speed * 0.028 : -0.045), 0, 1);
    s.breath += dt * Math.PI * 2 * (0.27 + 0.45 * s.puff);
  }

  const [c, q] = [Math.cos(inp.facing), Math.sin(inp.facing)];
  /** A world direction in body space. */
  const inward = (x: number, z: number): [number, number] => [c * x + q * z, -q * x + c * z];
  const sk = { ...sk0 };
  const diving = inp.dive != null;
  const still = clamp(1 - speed / 1.2, 0, 1);
  const swinging = inp.anim !== null;

  // Up and over each planted foot: lowest as the foot lands, highest as the feet pass.
  const run = clamp((speed - 0.6) / 2.5, 0, 1);
  const apart = Math.hypot(sk.footL[0] - sk.footR[0], sk.footL[2] - sk.footR[2]);
  const want = run * (0.03 - 0.055 * clamp((apart - 0.2) / 0.6, 0, 1));
  s.bob += (want - s.bob) * (1 - Math.exp(-dt / 0.05));
  const inhale = Math.sin(s.breath);
  const idle = still * (swinging ? 0.25 : 1);
  const slow = time * 0.9 + seed * 17;
  const shift = Math.sin(slow) * 0.7 + Math.sin(slow * 0.37 + 2) * 0.5;
  const [bax, baz] = inward(s.ax, s.az);
  const hold = diving ? 0 : 1;
  const hips: V3 = [idle * 0.016 * shift * hold, (s.bob - 0.004 * idle * Math.abs(shift)) * hold, 0];
  // The trunk is left behind when the feet push off, and carries on when they stop.
  const lag = (a: number) => clamp(-a * 0.0032, -0.045, 0.045) * hold;
  const breath = (0.0035 + 0.0075 * s.puff) * inhale * hold;
  const upper: V3 = [hips[0] * 0.35 + lag(bax), hips[1] + breath, hips[2] + lag(baz) + (0.012 * s.puff * idle * inhale)];
  const mid = (k: number): V3 => [hips[0] + (upper[0] - hips[0]) * k, hips[1] + (upper[1] - hips[1]) * k, hips[2] + (upper[2] - hips[2]) * k];
  sk.pelvis = add(sk.pelvis, hips);
  sk.hipL = add(sk.hipL, hips);
  sk.hipR = add(sk.hipR, hips);
  sk.waist = add(sk.waist, mid(0.5));
  sk.chest = add(sk.chest, upper);
  const shrug: V3 = [upper[0], upper[1] + Math.max(0, breath) * 0.9, upper[2]];
  sk.shL = add(sk.shL, shrug);
  sk.shR = add(sk.shR, shrug);
  // The head stays steadier than the body under it.
  sk.head = add(sk.head, [upper[0] * 0.8, upper[1] * 0.55, upper[2] * 0.8]);

  // The arms: the racquet hand stays put while there's a stroke on, or strings to hold still.
  const carry = swinging || inp.stringsAt ? 0 : 1;
  const free = inp.handAt || (inp.act && inp.act.kind !== null) ? 0 : 1;
  sk.handR = add(sk.handR, upper, carry);
  sk.racketHead = add(sk.racketHead, upper, carry);
  sk.handL = add(sk.handL, upper, free);
  const limb = (root: V3, end: V3, old: V3, moved: V3, l1: number, l2: number): [V3, V3] => ik(root, end, l1, l2, add(old, moved));
  [sk.elbowR, sk.handR] = limb(sk.shR, sk.handR, sk0.elbowR, upper, 0.3, 0.29);
  [sk.elbowL, sk.handL] = limb(sk.shL, sk.handL, sk0.elbowL, upper, 0.3, 0.29);
  [sk.kneeL, sk.footL] = limb(sk.hipL, sk.footL, sk0.kneeL, hips, 0.47, 0.47);
  [sk.kneeR, sk.footR] = limb(sk.hipR, sk.footR, sk0.kneeR, hips, 0.47, 0.47);

  // Eyes on the ball, as far round as a neck goes.
  const chestYaw = Math.atan2(sk.shR[2] - sk.shL[2], (sk.shR[0] - sk.shL[0]) * (inp.lefty ? -1 : 1) || 1e-6);
  const ahead = inp.lefty ? Math.atan2(-(sk.shR[2] - sk.shL[2]), -(sk.shR[0] - sk.shL[0]) || 1e-6) : chestYaw;
  let yaw = Math.atan2(sk0.headFwd[0], -sk0.headFwd[2]);
  let pitch = -0.04;
  if (inp.lookAt && !diving) {
    const [lx, lz] = inward(inp.lookAt[0] - inp.x, inp.lookAt[2] - inp.z);
    const [dx, dy, dz] = [lx - sk.head[0], inp.lookAt[1] - sk.head[1], lz - sk.head[2]];
    const flat = Math.hypot(dx, dz);
    let round = wrap(Math.atan2(dx, -dz) - ahead);
    // Behind them, they keep looking over the same shoulder.
    const now = s.headYaw === null ? 0 : wrap(s.headYaw - inp.facing - ahead);
    if (Math.abs(round) > 2.3 && round * now < 0) round = -round;
    // The nearer it is to their feet, the less it's worth turning for.
    const near = clamp((flat - 0.25) / 0.75, 0, 1);
    yaw = ahead + clamp(round, -1.15, 1.15) * near * near * (3 - 2 * near);
    // The eyes go down further than the head does.
    pitch = Math.atan2(dy, Math.max(0.5, flat));
    pitch = clamp(pitch < 0 ? pitch * 0.72 : pitch, -0.6, 0.5);
  }
  if (s.headYaw === null || dt === 0) {
    if (s.headYaw === null) [s.headYaw, s.headPitch] = [yaw + inp.facing, pitch];
  } else {
    const e = 1 - Math.exp(-dt * HEAD_RATE);
    const most = HEAD_MAX * dt;
    s.headYaw = wrap(s.headYaw + clamp(wrap(yaw + inp.facing - s.headYaw) * e, -most, most));
    s.headPitch += clamp((pitch - s.headPitch) * e, -most / 2, most / 2);
  }
  const seen = ahead + clamp(wrap(s.headYaw - inp.facing - ahead), -1.35, 1.35);
  sk.headFwd = [Math.sin(seen), 0, -Math.cos(seen)];
  sk.headPitch = s.headPitch + (sk0.headPitch ?? 0);
  const sideLean = sk.chest[0] - sk.pelvis[0];
  sk.headRoll = clamp(sideLean * 0.5 + 0.03 * shift * idle, -0.25, 0.25);

  // Cloth and hair chase the hips on a spring.
  const at: V3 = [inp.x + c * hips[0] - q * hips[2], pelvis0[1] + hips[1], inp.z + q * hips[0] + c * hips[2]];
  const steps = Math.max(1, Math.ceil(dt / 0.006));
  const h = dt / steps;
  for (let n = 0; n < steps; n++) for (const i of [0, 1, 2] as const) {
    s.clothV[i] += (CLOTH_W * CLOTH_W * (at[i] - s.cloth[i]) - 2 * CLOTH_DAMP * CLOTH_W * s.clothV[i]) * h;
    s.cloth[i] += s.clothV[i] * h;
  }
  const d = [0, 1, 2].map((i) => s!.cloth[i] - at[i]) as V3;
  // Steady running leaves it well behind; only so much of that shows.
  const l = Math.hypot(...d);
  const k = l > 1e-6 ? (CLOTH_MAX * Math.tanh((l * 0.35) / CLOTH_MAX)) / l : 0;
  return { sk, sway: [d[0] * k, d[1] * k * 0.6, d[2] * k], mouth: s.puff > 0.35 ? (s.puff - 0.35) * (0.55 + 0.35 * inhale) : 0, blink: blinkAt(time, seed) };
}
