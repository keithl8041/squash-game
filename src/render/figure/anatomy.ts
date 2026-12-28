import type { HairStyle } from '../looks';
import { halfWidthAt, HALF } from '../racquet';
import { along, cone, ellipsoid, frame, loft, mesh as meshAt, noise, smax, smin, smoothstep, union, type Field, type Mesh, type V3 } from './field';

/**
 * The player's body, kit and racquet, modelled in code as smooth solids and
 * tied to bones. Built once, in a rest pose facing the front wall (-z) with
 * the arms and legs a little apart. Sizes in metres, matching the skeleton in
 * `rig.ts`; the racquet is always in the right hand (left-handers are drawn
 * mirrored).
 */

const LIMB = 10;
export const BONE = {
  pelvis: 0, waist: 1, chest: 2, neck: 3, head: 4,
  /** Right limbs; add `LEFT` for the left. The upper arm, forearm and thigh have two bones each, so they twist along their length. */
  upperA: 5, upperB: 6, foreA: 7, foreB: 8, hand: 9, thighA: 10, thighB: 11, shin: 12, foot: 13, toe: 14,
  racquet: 5 + 2 * LIMB, held: 6 + 2 * LIMB,
} as const;
export const LEFT = LIMB;
export const BONES = 7 + 2 * LIMB;

export const MAT = { skin: 0, shirt: 1, shorts: 2, leg: 3, shoe: 4, face: 5, hair: 6, band: 7, skirt: 8, frame: 9, grip: 10, strings: 11, glasses: 12, felt: 13, fur: 14, bottle: 15, towel: 16, eye: 17, racquetArm: 18, tail: 19, beard: 20 } as const;

// Rest pose.
export const ARM_OUT = 0.5;
const ARM_DIR: V3 = [Math.sin(ARM_OUT), -Math.cos(ARM_OUT), 0];
const LEG_DIR: V3 = [Math.sin(0.16), -Math.cos(0.16), 0];
const SHOULDER: V3 = [0.19, 1.42, 0];
const HIP: V3 = [0.1, 0.95, 0];
const HEAD_AT: V3 = [0, 1.67, -0.03];
/** Where the neck leaves the shoulders, and where the skull sits on it. */
export const NECK_BASE: V3 = [0, 1.495, 0.004];
export const NECK_TOP: V3 = [0, 1.585, -0.012];
const UPPER = 0.3;
const THIGH = 0.47;
const SHIN = 0.47;
const on = (o: V3, d: V3, k: number): V3 => [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k];
const X: V3 = [1, 0, 0];
const FOOT_AT = on(HIP, LEG_DIR, THIGH + SHIN);

/** A bone at rest: three axes, then where it is. */
export type Bone = [V3, V3, V3, V3];
const UP: [V3, V3, V3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const mirrorBone = ([x, y, z, o]: Bone): Bone => {
  const f = (v: V3): V3 => [-v[0], v[1], v[2]];
  // The left limb's own x axis still points to the player's right.
  const m = f(x);
  return [[-m[0], -m[1], -m[2]], f(y), f(z), f(o)];
};

export const REST: Bone[] = (() => {
  const r: Bone[] = [];
  r[BONE.pelvis] = [...UP, [0, 0.95, 0]];
  r[BONE.waist] = [...UP, [0, 1.2, 0]];
  r[BONE.chest] = [...UP, [0, 1.45, 0]];
  r[BONE.neck] = [...UP, NECK_BASE];
  r[BONE.head] = [...UP, HEAD_AT];
  const arm = frame(ARM_DIR, X);
  const leg = frame(LEG_DIR, X);
  r[BONE.upperA] = [...arm, SHOULDER];
  r[BONE.upperB] = [...arm, SHOULDER];
  r[BONE.foreA] = [...arm, on(SHOULDER, ARM_DIR, UPPER)];
  r[BONE.foreB] = [...arm, on(SHOULDER, ARM_DIR, UPPER)];
  r[BONE.hand] = [...UP, [0, 0, 0]];
  r[BONE.thighA] = [...leg, HIP];
  r[BONE.thighB] = [...leg, HIP];
  r[BONE.shin] = [...leg, on(HIP, LEG_DIR, THIGH)];
  r[BONE.foot] = [...UP, FOOT_AT];
  r[BONE.toe] = [...UP, FOOT_AT];
  for (let b: number = BONE.upperA; b <= BONE.toe; b++) r[b + LEFT] = mirrorBone(r[b]);
  // The free hand follows the forearm, rather than a grip.
  r[BONE.hand + LEFT] = [...(r[BONE.foreB + LEFT].slice(0, 3) as [V3, V3, V3]), on([-SHOULDER[0], SHOULDER[1], 0], [-ARM_DIR[0], ARM_DIR[1], 0], 0.55)];
  r[BONE.racquet] = [...UP, [0, 0, 0]];
  r[BONE.held] = [...UP, [0, 0, 0]];
  return r;
})();

/** Triangle size: 1 for players, more for the crowd in the distance. */
let coarse = 1;
const mesh = (f: Field, lo: V3, hi: V3, h: number) => meshAt(f, lo, hi, h * coarse);

type Weights = [bone: number, weight: number][];
type Rigging = (p: V3, l: V3) => Weights;
/** Hand over from one bone to the next as `v` falls from `a` to `b`. */
const ramp = (v: number, a: number, b: number) => smoothstep(0, 1, (a - v) / (a - b));
const chain = (v: number, bones: number[], at: [number, number][]): Weights => {
  let i = 0;
  while (i < at.length && v < at[i][1]) i++;
  if (i === at.length) return [[bones[i], 1]];
  const t = ramp(v, at[i][0], at[i][1]);
  return [[bones[i], 1 - t], [bones[i + 1], t]];
};

export interface Part {
  mesh: Mesh;
  mat: number;
  rig: Rigging;
  /** Coordinates the shader paints details in; the part's own, by default. */
  local?: (p: V3) => V3;
  /** How freely it swings when the body moves, 0..1. */
  loose?: (p: V3) => number;
  field?: Field;
  /** Also make the left-hand copy. */
  mirror?: boolean;
}

export const PIECES = ['base', 'shirt', 'shorts', 'skirt', 'short', 'crop', 'curly', 'afro', 'ponytail', 'bun', 'bob', 'bald', 'beard', 'glasses', 'headband', 'santa', 'racquet', 'strings', 'bottle', 'towel'] as const;
export type Piece = (typeof PIECES)[number];

// ---------------------------------------------------------------- limbs

/** Shoulder at 0, elbow at -0.3, hand at -0.59. The elbow bends toward -z. */
const upperArm = loft([[-0.31, 0.039, 0.042], [-0.27, 0.04, 0.043], [-0.2, 0.043, 0.05, 0, -0.003], [-0.13, 0.046, 0.055, 0, -0.003], [-0.06, 0.052, 0.058], [0.02, 0.054, 0.056]]);
const foreArm = loft([[-0.575, 0.021, 0.029], [-0.54, 0.021, 0.028], [-0.49, 0.027, 0.032], [-0.42, 0.037, 0.04, 0.002], [-0.36, 0.043, 0.046, 0.003, -0.002], [-0.31, 0.04, 0.043], [-0.28, 0.037, 0.04]]);
const armField = union(0.02, upperArm, foreArm, ellipsoid([0, -0.305, 0.026], [0.018, 0.025, 0.018]));
/** Hip at 0, knee at -0.47, ankle at -0.94. The knee points to -z. */
const thigh = loft([[-0.48, 0.048, 0.053], [-0.42, 0.05, 0.057], [-0.33, 0.06, 0.068, 0, -0.004], [-0.2, 0.073, 0.081, 0, -0.005], [-0.08, 0.082, 0.09], [0.0, 0.084, 0.092]]);
const calf = loft([[-0.95, 0.031, 0.038, 0, 0.004], [-0.88, 0.027, 0.033, 0, 0.004], [-0.79, 0.033, 0.036, 0, 0.007], [-0.71, 0.043, 0.048, 0, 0.013], [-0.63, 0.052, 0.059, 0.001, 0.015], [-0.56, 0.05, 0.054, 0, 0.009], [-0.49, 0.047, 0.05]]);
const legBare = union(0.022, thigh, calf, ellipsoid([0, -0.465, -0.036], [0.027, 0.034, 0.022]), ellipsoid([0, -0.52, -0.036], [0.014, 0.03, 0.013]), ellipsoid([0.026, -0.925, 0], [0.012, 0.016, 0.014]), ellipsoid([-0.026, -0.918, -0.004], [0.012, 0.016, 0.014]));
export const SOCK_TOP = -0.8;
/** The sock is a little thicker than the leg, most at its rolled top. */
const legField: Field = (x, y, z) => legBare(x, y, z) - 0.0035 * smoothstep(SOCK_TOP + 0.004, SOCK_TOP - 0.002, y) - 0.0015 * smoothstep(0.012, 0.004, Math.abs(y - SOCK_TOP + 0.012));

/** Nothing under the shorts: a bent thigh would show through them. */
const legTrim: Field = (x, y, z) => smax(legField(x, y, z), y + 0.15, 0.01);

const legRig: Rigging = (_, l) => chain(l[1], [BONE.thighA, BONE.thighB, BONE.shin, BONE.foot], [[-0.05, -0.36], [-0.42, -0.52], [-0.9, -0.95]]);
const armBones = [BONE.upperA, BONE.upperB, BONE.foreA, BONE.foreB];
const armRig: Rigging = (_, l) => chain(l[1], armBones, [[-0.02, -0.24], [-0.265, -0.34], [-0.37, -0.53]]);

// Hands. The racquet hand is modelled round the grip: y runs up the shaft, +x away from the wrist.
const around = (a: number, r: number, y: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r];
const gripHand = (() => {
  const f: Field[] = [ellipsoid([-0.022, -0.002, 0.012], [0.028, 0.042, 0.021]), ellipsoid([-0.012, 0.004, 0.026], [0.026, 0.037, 0.012])];
  [-0.031, -0.0105, 0.0095, 0.0295].forEach((y, i) => {
    const r = [0.0232, 0.0245, 0.025, 0.0242][i];
    const lift = 0.004 * i;
    const p = [1.9, 1.0, 0.1, -0.85, -1.7].map((a, j) => around(a, r, y + (j * lift) / 4));
    for (let j = 0; j + 1 < p.length; j++) f.push(cone(p[j], p[j + 1], 0.0094 - 0.0004 * j, 0.0092 - 0.0005 * j));
  });
  return union(0.005, ...f, cone([-0.026, 0.016, -0.008], [-0.006, 0.036, -0.026], 0.0125, 0.0105), cone([-0.006, 0.036, -0.026], [0.016, 0.044, -0.022], 0.0105, 0.0085));
})();
/** Relaxed: palm toward the thigh (-x), thumb forward, fingers a little curled. In arm coordinates. */
const freeHand = (() => {
  const f: Field[] = [ellipsoid([0, -0.603, 0.001], [0.016, 0.043, 0.037]), cone([0, -0.565, 0], [0, -0.6, 0], 0.02, 0.022)];
  [[-0.027, 0.074], [-0.0095, 0.083], [0.0085, 0.078], [0.0255, 0.062]].forEach(([z, l], i) => {
    const c = 0.5 + i * 0.12;
    f.push(cone([0, -0.628, z], [-0.005 * c, -0.628 - l * 0.5, z * 1.05], 0.0095, 0.0085));
    f.push(cone([-0.005 * c, -0.628 - l * 0.5, z * 1.05], [-0.045 * c, -0.628 - l * 0.93, z * 1.0], 0.0085, 0.0068));
  });
  return union(0.006, ...f, cone([-0.004, -0.582, -0.026], [-0.014, -0.622, -0.049], 0.0135, 0.0105), cone([-0.014, -0.622, -0.049], [-0.024, -0.65, -0.05], 0.0105, 0.008));
})();

/** A court shoe round the ankle at 0, toes to -z, with the sole's underside at -0.06. */
const shoe: Field = (() => {
  const upper = union(0.03, ellipsoid([0, -0.022, 0.032], [0.036, 0.042, 0.048]), ellipsoid([0, -0.024, -0.04], [0.038, 0.036, 0.075]), ellipsoid([0.002, -0.036, -0.115], [0.043, 0.026, 0.072]), cone([0, 0.018, 0.008], [0, -0.02, 0], 0.037, 0.04));
  // The sole is a slab the shape of the foot, a bit wider than the upper.
  const print = (x: number, z: number) => smin(Math.hypot(x, z - 0.035) - 0.041, smin(Math.hypot((x - 0.002) * 0.95, Math.max(0, Math.abs(z + 0.1) - 0.045)) - 0.047, Math.hypot(x, Math.max(0, Math.abs(z + 0.03) - 0.05)) - 0.037, 0.03), 0.04);
  return (x, y, z) => {
    const p = print(x, z);
    const spring = 0.012 * smoothstep(-0.12, -0.19, z);
    const slab = smax(p, Math.abs(y + 0.048 - spring) - 0.012, 0.008);
    return smin(smax(upper(x, y, z), Math.max(-0.05 - y, y - 0.034), 0.006), slab, 0.006);
  };
})();

// ---------------------------------------------------------------- kit

const torso = loft([[0.835, 0.178, 0.137, 0, 0.012], [0.9, 0.182, 0.141, 0, 0.012], [0.98, 0.176, 0.131, 0, 0.007], [1.08, 0.163, 0.119, 0, 0.002], [1.18, 0.163, 0.119], [1.27, 0.174, 0.126, 0, 0.002], [1.34, 0.18, 0.125, 0, 0.004], [1.395, 0.168, 0.11, 0, 0.008], [1.44, 0.128, 0.09, 0, 0.01], [1.48, 0.09, 0.08, 0, 0.007], [1.502, 0.076, 0.073, 0, 0.004], [1.516, 0.073, 0.071, 0, 0.003]], 0.008);
const sleeve = loft([[-0.185, 0.067, 0.073], [-0.12, 0.064, 0.071], [-0.05, 0.061, 0.067], [0.0, 0.055, 0.061], [0.03, 0.042, 0.05]], 0.02);
const armFrame = (f: Field) => along(f, SHOULDER, ARM_DIR);
const both = (f: Field): Field => (x, y, z) => f(Math.abs(x), y, z);
const sleeves = both(armFrame(sleeve));
/** Loose cloth: long soft folds that hang downward and gather toward the waist and under the arms. */
const folds = (x: number, y: number, z: number, k: number) => k * (noise(x * 16, y * 5 + 3, z * 16) + 0.45 * noise(x * 34 + 7, y * 11, z * 34));
/** The slope from neck to shoulder. */
const traps = both(cone([0.03, 1.492, 0.012], [0.17, 1.437, 0.006], 0.04, 0.036));
const shirt: Field = (x, y, z) => {
  const slack = 0.35 + 0.65 * smoothstep(1.36, 1.05, y);
  return smin(smin(torso(x, y, z), traps(x, y, z), 0.04), sleeves(x, y, z), 0.055) - folds(x, y, z, 0.0042) * slack - 0.0022 * smoothstep(0.008, 0.002, Math.abs(y - 0.845));
};
const shirtRig: Rigging = (p) => {
  const [x, y, z] = p;
  const s = x < 0 ? LEFT : 0;
  const arm = smoothstep(-0.06, 0.06, torso(x, y, z) - sleeves(x, y, z));
  const w = chain(y, [BONE.chest, BONE.waist, BONE.pelvis], [[1.4, 1.2], [1.16, 0.97]]).map(([b, k]) => [b, k * (1 - arm)] as [number, number]);
  if (arm > 0.01) w.push([BONE.upperA + s, arm]);
  return w;
};

const legFrame = (f: Field) => along(f, HIP, LEG_DIR);
const seat = loft([[0.8, 0.125, 0.115, 0, 0.006], [0.86, 0.158, 0.13, 0, 0.01], [0.93, 0.166, 0.131, 0, 0.012], [1.0, 0.157, 0.118, 0, 0.006], [1.05, 0.148, 0.108]], 0.012);
const shortsLeg = loft([[-0.3, 0.098, 0.106, 0.004], [-0.2, 0.096, 0.104], [-0.1, 0.094, 0.103], [0.0, 0.09, 0.1], [0.05, 0.07, 0.08]], 0.012);
const shortsLegs = both(legFrame(shortsLeg));
const shorts: Field = (x, y, z) => smin(seat(x, y, z), shortsLegs(x, y, z), 0.035) - folds(x, y + 4, z, 0.0045) * smoothstep(1.0, 0.8, y);
const legWeights = (p: V3, keep: number): Weights => {
  const [x, y, z] = p;
  const right = smoothstep(-0.03, 0.03, x);
  const side = x < 0 ? LEFT : 0;
  const l = local([Math.abs(x), y, z], HIP, frame(LEG_DIR, X));
  const down = ramp(l[1], 0.03, -0.13) * (1 - keep);
  const low = ramp(l[1], -0.05, -0.36);
  const w: Weights = [[BONE.pelvis, 1 - down]];
  const main = side ? 1 - right : right;
  w.push([BONE.thighA + side, down * main * (1 - low)], [BONE.thighB + side, down * main * low], [BONE.thighA + LEFT - side, down * (1 - main)]);
  return w;
};
const skirtCone = loft([[0.71, 0.232, 0.205, 0, 0.012], [0.8, 0.208, 0.18, 0, 0.012], [0.9, 0.183, 0.15, 0, 0.012], [0.98, 0.163, 0.125, 0, 0.008], [1.04, 0.152, 0.112]], 0.008);
const skirt: Field = (x, y, z) => skirtCone(x, y, z) - 0.0065 * smoothstep(0.95, 0.74, y) * Math.sin(Math.atan2(z, x) * 22);

// ---------------------------------------------------------------- head

/** The head, in its own coordinates: middle of the skull near 0, face to -z, chin at about -0.115. */
const m = (f: Field): Field => (x, y, z) => f(Math.abs(x), y, z);
const skull = union(0.045, ellipsoid([0, 0.03, 0.016], [0.0765, 0.088, 0.096]), ellipsoid([0, -0.024, -0.032], [0.0615, 0.075, 0.062]), m(cone([0.05, -0.05, -0.004], [0.017, -0.094, -0.06], 0.017, 0.015)));
const face: Field = (() => {
  const add = union(0.016, skull, m(cone([0.012, 0.027, -0.087], [0.044, 0.026, -0.07], 0.0085, 0.008)), m(ellipsoid([0.041, -0.02, -0.058], [0.022, 0.018, 0.02])), ellipsoid([0, -0.1, -0.07], [0.019, 0.014, 0.014]), ellipsoid([0, -0.056, -0.078], [0.028, 0.02, 0.018]));
  const nose = union(0.008, cone([0, 0.018, -0.0915], [0, -0.022, -0.113], 0.0068, 0.0092), ellipsoid([0, -0.026, -0.113], [0.0105, 0.009, 0.0105]), m(ellipsoid([0.0105, -0.029, -0.1015], [0.0072, 0.0068, 0.0095])));
  const lips = union(0.003, m(cone([0, -0.0535, -0.0985], [0.0205, -0.0575, -0.088], 0.0044, 0.0025)), m(cone([0, -0.0635, -0.097], [0.017, -0.0605, -0.0885], 0.0055, 0.003)));
  const lids = m(ellipsoid([0.0315, 0.0075, -0.0735], [0.0168, 0.0132, 0.0142]));
  const ear = m((x, y, z) => {
    const e = ellipsoid([0.079, 0, 0.016], [0.0085, 0.032, 0.02])(x, y, z);
    return smax(e, -ellipsoid([0.088, 0.001, 0.012], [0.0075, 0.019, 0.011])(x, y, z), 0.004);
  });
  return (x, y, z) => {
    let d = add(x, y, z);
    d = smax(d, -m(ellipsoid([0.0315, 0.008, -0.099], [0.019, 0.0135, 0.018]))(x, y, z), 0.012);
    d = smin(d, lids(x, y, z), 0.004);
    d = smin(d, nose(x, y, z), 0.011);
    d = smin(d, lips(x, y, z), 0.004);
    return smin(d, ear(x, y, z), 0.006);
  };
})();
const neck = loft([[-0.225, 0.075, 0.064, 0, 0.036], [-0.18, 0.06, 0.06, 0, 0.033], [-0.13, 0.055, 0.058, 0, 0.026], [-0.06, 0.053, 0.056, 0, 0.022]], 0.02);
const headAndNeck: Field = (x, y, z) => smin(face(x, y, z), neck(x, y, z), 0.022);

/** Where each style of hair stops: down the nape, down the side, and how far back the temples go (0..1). The shader softens the same lines. */
export const HAIRLINE: Record<HairStyle, [nape: number, side: number, temples: number]> = {
  crop: [-0.062, -0.012, 0.62], short: [-0.066, -0.02, 0.55], curly: [-0.07, -0.018, 0.2], afro: [-0.07, -0.03, 0], bob: [-0.105, -0.095, 0], ponytail: [-0.068, -0.004, 0], bun: [-0.068, -0.004, 0], bald: [-0.062, -0.012, 1],
};
/** Where hair grows: above the hairline in front, down past the ears, to `nape` behind. */
const scalp = ([nape, side, temples]: readonly [number, number, number]): Field => (x, y, z) => {
  const brow = smin(ellipsoid([0, -0.052, -0.094], [0.079, 0.112, 0.081])(x, y, z), ellipsoid([0, -0.03, -0.066], [0.12, 0.06, 0.05])(x, y, z), 0.03);
  const front = -smin(brow, ellipsoid([0.043, 0.056, -0.072], [0.024, 0.026, 0.034])(Math.abs(x), y, z) + 0.03 * (1 - temples), 0.02);
  const low = side + (nape - side) * smoothstep(0.012, 0.06, z) - y;
  const ear = -m(ellipsoid([0.082, -0.004, 0.014], [0.02, 0.036, 0.024]))(x, y, z);
  return smax(smax(front, low, 0.008), ear, 0.006);
};
const grown = (t: number, style: HairStyle, bump: Field = () => 0): Field => {
  const s = scalp(HAIRLINE[style]);
  return (x, y, z) => smax(skull(x, y, z) - t * (0.55 + 0.45 * smoothstep(-0.02, 0.06, y)) - bump(x, y, z), s(x, y, z), 0.007);
};
const strands = (k: number): Field => (x, y, z) => k * noise(x * 90, y * 22, z * 40);
const curls = (k: number, f: number): Field => (x, y, z) => k * (noise(x * f, y * f, z * f) + 0.5 * noise(x * f * 2.1 + 5, y * f * 2.1, z * f * 2.1));
const HAIR: Partial<Record<HairStyle, Field>> = {
  crop: grown(0.0045, 'crop'),
  short: (() => {
    const base = grown(0.0095, 'short', strands(0.0022));
    // Combed up and over at the front.
    const quiff = ellipsoid([0.01, 0.092, -0.03], [0.055, 0.027, 0.052]);
    return (x, y, z) => smin(base(x, y, z), quiff(x, y, z) - strands(0.004)(x, y, z), 0.02);
  })(),
  curly: grown(0.024, 'curly', curls(0.0085, 62)),
  afro: (() => {
    const ball = ellipsoid([0, 0.056, 0.022], [0.128, 0.122, 0.13]);
    const s = scalp(HAIRLINE.afro);
    return (x, y, z) => smax(ball(x, y, z) - curls(0.007, 70)(x, y, z), s(x, y, z) - 0.004, 0.012);
  })(),
  bob: (() => {
    const cap = grown(0.017, 'bob', strands(0.0025));
    const fall = ellipsoid([0, -0.012, 0.024], [0.097, 0.1, 0.092]);
    return (x, y, z) => smin(cap(x, y, z), smax(smax(fall(x, y, z) - strands(0.003)(x, y, z), -0.094 - y, 0.012), -ellipsoid([0, -0.06, -0.082], [0.084, 0.12, 0.084])(x, y, z), 0.01), 0.012);
  })(),
  ponytail: smoothUnion(grown(0.0085, 'ponytail', strands(0.0018)), ellipsoid([0, 0.045, 0.118], [0.02, 0.019, 0.016])),
  bun: smoothUnion(grown(0.0085, 'bun', strands(0.0018)), (x, y, z) => ellipsoid([0, 0.066, 0.122], [0.042, 0.04, 0.036])(x, y, z) - strands(0.003)(x, y, z)),
};
function smoothUnion(a: Field, b: Field): Field {
  return (x, y, z) => smin(a(x, y, z), b(x, y, z), 0.008);
}
const tail = union(0.012, cone([0, 0.045, 0.13], [0, 0.02, 0.158], 0.016, 0.027), cone([0, 0.02, 0.158], [0, -0.07, 0.165], 0.027, 0.025), cone([0, -0.07, 0.165], [0, -0.155, 0.15], 0.024, 0.008));
const beard: Field = (() => {
  const low = union(0.02, ellipsoid([0, -0.099, -0.066], [0.032, 0.026, 0.026]));
  return (x, y, z) => {
    const hug = smin(face(x, y, z), low(x, y, z), 0.02) - 0.0055 - 0.0018 * noise(x * 110, y * 60, z * 110);
    const upTo = y + 0.028 - 0.03 * smoothstep(0.045, 0.066, Math.abs(x));
    const mouth = -ellipsoid([0, -0.0585, -0.1], [0.0235, 0.0085, 0.022])(x, y, z);
    const cheeks = -m(ellipsoid([0.03, -0.022, -0.09], [0.026, 0.024, 0.04]))(x, y, z);
    return smax(smax(smax(hug, upTo, 0.008), z - 0.01, 0.01), Math.max(mouth, cheeks), 0.006);
  };
})();
const headband: Field = (x, y, z) => {
  const tilt = y - 0.05 - z * -0.1;
  return smax(skull(x, y, z) - 0.0135, Math.abs(tilt) - 0.0175, 0.006);
};

// ---------------------------------------------------------------- putting it together

function local(p: V3, o: V3, ax: readonly [V3, V3, V3]): V3 {
  const d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  return ax.map((a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2]) as V3;
}
const armLocal = (p: V3) => local(p, SHOULDER, frame(ARM_DIR, X));
const legLocal = (p: V3) => local(p, HIP, frame(LEG_DIR, X));
const headLocal = (p: V3): V3 => [p[0] - HEAD_AT[0], p[1] - HEAD_AT[1], p[2] - HEAD_AT[2]];
const inHead = (f: Field): Field => (x, y, z) => f(x - HEAD_AT[0], y - HEAD_AT[1], z - HEAD_AT[2]);
const toHead: Rigging = () => [[BONE.head, 1]];
/** The jaw belongs to the skull, however low it comes in front. */
const neckRig: Rigging = (_, l) => chain(l[1] + 1.2 * Math.max(0, -0.035 - l[2]), [BONE.head, BONE.neck, BONE.chest], [[-0.065, -0.135], [-0.135, -0.2]]);
const only = (b: number): Rigging => () => [[b, 1]];

/** Mesh a shape given round a limb, in the box its axis sweeps out. */
function limbMesh(f: Field, o: V3, d: V3, from: number, to: number, r: number, h: number): Mesh {
  const [a, b] = [on(o, d, from), on(o, d, to)];
  const lo = [0, 1, 2].map((i) => Math.min(a[i], b[i]) - r) as V3;
  const hi = [0, 1, 2].map((i) => Math.max(a[i], b[i]) + r) as V3;
  return mesh(along(f, o, d), lo, hi, h);
}
function headMesh(f: Field, lo: V3, hi: V3, h: number): Mesh {
  const g = on(HEAD_AT, [0, 1, 0], 0);
  return mesh(inHead(f), [lo[0] + g[0], lo[1] + g[1], lo[2] + g[2]], [hi[0] + g[0], hi[1] + g[1], hi[2] + g[2]], h);
}

/** A tube through these points. */
function tube(pts: V3[], r: number | ((i: number) => number), sides: number, closed = false, flat = 1): Mesh {
  const out: Mesh = { pos: [], normal: [], index: [] };
  const n = pts.length;
  pts.forEach((p, i) => {
    const a = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
    const b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const [x, , z] = frame([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [0.02, 0.01, 1]);
    const rr = typeof r === 'number' ? r : r(i);
    for (let s = 0; s < sides; s++) {
      const [c, q] = [Math.cos((s / sides) * Math.PI * 2), Math.sin((s / sides) * Math.PI * 2)];
      const v = [0, 1, 2].map((k) => x[k] * c + z[k] * q * flat) as V3;
      out.pos.push(p[0] + v[0] * rr, p[1] + v[1] * rr, p[2] + v[2] * rr);
      out.normal.push(...v);
    }
  });
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let s = 0; s < sides; s++) {
    const [a, b] = [i * sides + s, i * sides + ((s + 1) % sides)];
    const [c, d] = [((i + 1) % n) * sides + s, ((i + 1) % n) * sides + ((s + 1) % sides)];
    out.index.push(a, b, c, b, d, c);
  }
  return out;
}

/** The outline of the head, tip to throat and back, y up the shaft from the hand. */
const hoop: V3[] = (() => {
  const right = HALF.map(([d, w]) => [w, d, 0] as V3);
  return [...right, ...right.slice(1).reverse().map(([x, y]) => [-x, y, 0] as V3)];
})();
const stringBed: Mesh = (() => {
  const out: Mesh = { pos: [], normal: [], index: [] };
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const d = 0.232 + ((0.608 - 0.232) * i) / N;
    const w = halfWidthAt(d);
    out.pos.push(-w, d, 0, w, d, 0);
    out.normal.push(0, 0, 1, 0, 0, 1);
    if (i) out.index.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
  }
  return out;
})();

/** Every piece. Slow (a few hundred ms in all), so it's asked for one at a time. */
export function buildPiece(piece: Piece, size = 1): Part[] {
  coarse = size;
  const hair = (f: Field, h = 0.0082, lo: V3 = [-0.12, -0.12, -0.13], hi: V3 = [0.12, 0.16, 0.17]): Part => ({ mesh: headMesh(f, lo, hi, h), mat: MAT.hair, rig: toHead, local: headLocal, field: inHead(f) });
  switch (piece) {
    case 'base': {
      const lowerArm: Rigging = (p, l) => armRig(p, l);
      const arm = limbMesh(armField, SHOULDER, ARM_DIR, 0.09, 0.6, 0.066, 0.0108);
      const flip = (p: V3): V3 => armLocal([-p[0], p[1], p[2]]);
      return [
        { mesh: arm, mat: MAT.racquetArm, rig: lowerArm, local: armLocal, field: armFrame(armField) },
        { ...mirrored({ mesh: arm, mat: MAT.skin, rig: lowerArm, local: armLocal, field: armFrame(armField) }) },
        { mesh: limbMesh(legTrim, HIP, LEG_DIR, 0.13, 0.96, 0.095, 0.0125), mat: MAT.leg, rig: legRig, local: legLocal, field: legFrame(legField), mirror: true },
        { mesh: mesh((x, y, z) => shoe(x - FOOT_AT[0], y - FOOT_AT[1], z - FOOT_AT[2]), on(FOOT_AT, [-0.06, -0.07, -0.2], 1), on(FOOT_AT, [0.06, 0.05, 0.09], 1), 0.0088), mat: MAT.shoe, rig: (_, l) => chain(l[2], [BONE.foot, BONE.toe], [[-0.085, -0.13]]), local: (p) => [p[0] - FOOT_AT[0], p[1] - FOOT_AT[1], p[2] - FOOT_AT[2]], mirror: true },
        { mesh: mesh(gripHand, [-0.07, -0.06, -0.05], [0.045, 0.065, 0.05], 0.0058), mat: MAT.skin, rig: only(BONE.hand), field: gripHand },
        { mesh: mirrorMesh(limbMesh(freeHand, SHOULDER, ARM_DIR, 0.55, 0.72, 0.065, 0.006)), mat: MAT.skin, local: flip, rig: (_, l) => chain(l[1], [BONE.foreB + LEFT, BONE.hand + LEFT], [[-0.55, -0.585]]) },
        { mesh: headMesh(headAndNeck, [-0.1, -0.24, -0.14], [0.1, 0.14, 0.13], 0.0056), mat: MAT.face, rig: neckRig, local: headLocal, field: inHead(headAndNeck) },
        ...[1, -1].map((s): Part => ({ mesh: headMesh(ellipsoid([s * 0.0315, 0.0068, -0.0755], [0.0135, 0.0128, 0.0135]), [s * 0.0315 - 0.02, -0.013, -0.096], [s * 0.0315 + 0.02, 0.027, -0.055], 0.0034), mat: MAT.eye, rig: toHead, local: (p) => { const l = headLocal(p); return [(l[0] - s * 0.0315) * 10, (l[1] - 0.0068) * 10, (l[2] + 0.0755) * 10]; } })),
      ];
    }
    case 'shirt':
      return [{ mesh: mesh(shirt, [-0.38, 0.81, -0.17], [0.38, 1.56, 0.18], 0.0145), mat: MAT.shirt, rig: shirtRig, field: shirt, loose: (p) => smoothstep(1.12, 0.84, p[1]) + 0.35 * smoothstep(-0.12, -0.19, armLocal([Math.abs(p[0]), p[1], p[2]])[1]) }];
    case 'shorts':
      return [{ mesh: mesh(shorts, [-0.29, 0.6, -0.17], [0.29, 1.08, 0.18], 0.0145), mat: MAT.shorts, rig: (p) => legWeights(p, 0), field: shorts, loose: (p) => 0.7 * smoothstep(0.85, 0.66, p[1]) }];
    case 'skirt':
      return [{ mesh: mesh(skirt, [-0.26, 0.69, -0.23], [0.26, 1.07, 0.25], 0.0105), mat: MAT.skirt, rig: (p) => legWeights(p, 0.2), field: skirt, loose: (p) => 1.3 * smoothstep(0.98, 0.72, p[1]) }];
    case 'ponytail':
      return [hair(HAIR.ponytail!), { mesh: headMesh(tail, [-0.05, -0.18, 0.09], [0.05, 0.08, 0.21], 0.006), mat: MAT.tail, rig: toHead, local: headLocal, field: inHead(tail), loose: (p) => 2.6 * smoothstep(0.05, -0.16, headLocal(p)[1]) }];
    case 'short': case 'crop': case 'curly': case 'bun':
      return [hair(HAIR[piece]!)];
    case 'afro':
      return [hair(HAIR.afro!, 0.0092, [-0.15, -0.12, -0.14], [0.15, 0.2, 0.18])];
    case 'bob':
      return [hair(HAIR.bob!)];
    case 'bald':
      return [];
    case 'beard':
      return [{ ...hair(beard, 0.0068, [-0.09, -0.14, -0.12], [0.09, 0.0, 0.03]), mat: MAT.beard }];
    case 'headband':
      return [{ ...hair(headband, 0.0078), mat: MAT.band }];
    case 'glasses': {
      const rim = (s: number): V3[] => Array.from({ length: 18 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2;
        const [c, q] = [Math.cos(a), Math.sin(a)];
        const sq = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.8);
        const x = 0.0325 + sq(c) * 0.0205;
        return [s * x, 0.005 + sq(q) * 0.0155, -0.104 + 0.35 * (x - 0.012) * 1.1] as V3;
      });
      const move = (t: Mesh): Mesh => ({ ...t, pos: t.pos.map((v, i) => v + HEAD_AT[i % 3]) });
      const wire = (pts: V3[], closed = false): Part => ({ mesh: move(tube(pts, 0.0019, 5, closed)), mat: MAT.glasses, rig: toHead, local: headLocal });
      return [wire(rim(1), true), wire(rim(-1), true), wire([[-0.012, 0.01, -0.104], [0, 0.013, -0.107], [0.012, 0.01, -0.104]]), ...[1, -1].map((s) => wire([[s * 0.053, 0.01, -0.088], [s * 0.074, 0.01, -0.045], [s * 0.0805, 0.011, 0.012], [s * 0.081, -0.008, 0.034]]))];
    }
    case 'santa': {
      const felt = union(0.03, (x, y, z) => smax(skull(x, y, z) - 0.02, 0.055 - y, 0.01), cone([0, 0.1, 0.01], [0.01, 0.2, 0.04], 0.085, 0.045), cone([0.01, 0.2, 0.04], [0.06, 0.17, 0.13], 0.045, 0.02));
      const fur = union(0.01, (x, y, z) => smax(skull(x, y, z) - 0.03, Math.abs(y - 0.062) - 0.018, 0.014) - 0.003 * noise(x * 120, y * 120, z * 120), (x, y, z) => ellipsoid([0.072, 0.158, 0.148], [0.03, 0.03, 0.03])(x, y, z) - 0.003 * noise(x * 120, y * 120, z * 120));
      const box: [V3, V3] = [[-0.14, 0.0, -0.15], [0.14, 0.28, 0.2]];
      return [{ ...hair(felt, 0.008, ...box), mat: MAT.felt }, { ...hair(fur, 0.007, ...box), mat: MAT.fur }];
    }
    case 'racquet':
      return [
        { mesh: tube(hoop, 0.0062, 7, true, 1.55), mat: MAT.frame, rig: only(BONE.racquet) },
        { mesh: tube([[0, 0.1, 0], [0, 0.16, 0], [0, 0.236, 0]], (i) => [0.0088, 0.0072, 0.0085][i], 8), mat: MAT.frame, rig: only(BONE.racquet) },
        { mesh: tube([[0, -0.088, 0], [0, -0.0865, 0], [0, -0.075, 0], [0, 0.11, 0], [0, 0.116, 0]], (i) => [0.004, 0.0165, 0.0152, 0.0142, 0.009][i], 10), mat: MAT.grip, rig: only(BONE.racquet) },
      ];
    case 'strings':
      return [{ mesh: stringBed, mat: MAT.strings, rig: only(BONE.racquet) }];
    case 'bottle': {
      const f = union(0.006, loft([[-0.09, 0.033, 0.033], [0.0, 0.031, 0.031], [0.07, 0.034, 0.034], [0.1, 0.024, 0.024]], 0.006), cone([0, 0.1, 0], [0, 0.135, 0], 0.013, 0.011));
      return [{ mesh: mesh(f, [-0.045, -0.1, -0.045], [0.045, 0.16, 0.045], 0.007), mat: MAT.bottle, rig: only(BONE.held) }];
    }
    case 'towel': {
      const f: Field = (x, y, z) => loft([[-0.34, 0.085, 0.017], [-0.15, 0.07, 0.02], [0, 0.04, 0.032], [0.06, 0.045, 0.04]], 0.01)(x, y, z + 0.012 * Math.sin(x * 60 + y * 6)) - 0.003 * noise(x * 30, y * 9, z * 30);
      return [{ mesh: mesh(f, [-0.11, -0.36, -0.06], [0.11, 0.09, 0.06], 0.009), mat: MAT.towel, rig: only(BONE.held) }];
    }
  }
}

export function mirrorMesh(a: Mesh): Mesh {
  const flip = (v: number, i: number) => (i % 3 === 0 ? -v : v);
  const index: number[] = [];
  for (let i = 0; i < a.index.length; i += 3) index.push(a.index[i], a.index[i + 2], a.index[i + 1]);
  return { pos: a.pos.map(flip), normal: a.normal.map(flip), index };
}
export function mirrored(p: Part): Part {
  const f = (v: V3): V3 => [-v[0], v[1], v[2]];
  const { rig, local: loc, loose, field } = p;
  return {
    ...p,
    mirror: false,
    mesh: mirrorMesh(p.mesh),
    // Bones and paint are worked out on the right-hand side, then moved over.
    rig: (v, l) => rig(f(v), l).map(([b, w]) => [b >= BONE.upperA && b <= BONE.toe ? b + LEFT : b, w]),
    local: loc && ((v) => loc(f(v))),
    loose: loose && ((v) => loose(f(v))),
    field: field && ((x, y, z) => field(-x, y, z)),
  };
}
