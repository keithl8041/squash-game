// The realistic bodies: well-formed models, bones that follow the skeleton, and movement that never moves the squash.
import { describe, expect, it } from 'vitest';
import { BONE, BONES, LEFT, NECK_BASE, NECK_TOP, PIECES, REST } from '../src/render/figure/anatomy';
import { boneMatrices } from '../src/render/figure/bones';
import { BODIES, crowdSkeleton, type Pose } from '../src/render/figure/crowd';
import { ellipsoid, mesh, type V3 } from '../src/render/figure/field';
import { blinkAt, enliven } from '../src/render/figure/motion';
import { Pace } from '../src/render/figure/pace';
import { STRIDE, pack } from '../src/render/figure/pack';
import { BUILDS, FACES, MEMBERS, eyesOf, faceOf } from '../src/render/looks';
import { skeletonFor, type RigInput, type Skeleton } from '../src/render/rig';

const rig = (o: Partial<RigInput> = {}): RigInput => ({ x: 2, z: 5, facing: 0.4, speed: 0, runPhase: 0, anim: null, ...o });
const dist = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const place = (i: RigInput) => ({ x: i.x, z: i.z, facing: i.facing, hop: i.hop ?? 0, lefty: !!i.lefty });
const world = (i: RigInput, v: V3): V3 => {
  const [c, s] = [Math.cos(i.facing), Math.sin(i.facing)];
  return [i.x + c * v[0] - s * v[2], v[1] + (i.hop ?? 0), i.z + s * v[0] + c * v[2]];
};
/** Where a bone's own origin ends up. */
const origin = (m: Float32Array, b: number): V3 => {
  const o = REST[b][3];
  return [0, 1, 2].map((r) => m[b * 12 + r * 4] * o[0] + m[b * 12 + r * 4 + 1] * o[1] + m[b * 12 + r * 4 + 2] * o[2] + m[b * 12 + r * 4 + 3]) as V3;
};

const POSES: [string, RigInput][] = [
  ['ready', rig()],
  ['running', rig({ speed: 4, vx: 3, vz: -2.6, runPhase: 1.2 })],
  ...(['drive', 'drop', 'lob', 'boast', 'kill'] as const).flatMap((kind) => ([1, -1] as const).flatMap((side) => [
    [`${kind} ${side} back`, rig({ anim: { kind, side, phase: 'prep', t: 0.3, contactY: 0.8 } })] as [string, RigInput],
    [`${kind} ${side} contact`, rig({ anim: { kind, side, phase: 'swing', t: 0.06, contactY: 0.5 } })] as [string, RigInput],
  ])),
];

describe('modelling', () => {
  it('wraps a surface round a shape: no holes, and every corner on it', () => {
    const f = ellipsoid([0, 0, 0], [0.1, 0.1, 0.1]);
    const m = mesh(f, [-0.15, -0.15, -0.15], [0.15, 0.15, 0.15], 0.02);
    expect(m.index.length).toBeGreaterThan(300);
    for (let i = 0; i < m.pos.length; i += 3) expect(Math.abs(Math.hypot(m.pos[i], m.pos[i + 1], m.pos[i + 2]) - 0.1)).toBeLessThan(0.006);
    // Closed: each edge is used once each way.
    const edges = new Set<string>();
    for (let i = 0; i < m.index.length; i += 3) for (let k = 0; k < 3; k++) edges.add(`${m.index[i + k]}>${m.index[i + ((k + 1) % 3)]}`);
    for (const e of edges) expect(edges.has(e.split('>').reverse().join('>'))).toBe(true);
  });

  it.each(PIECES)('%s packs into whole vertices with every index in range', (piece) => {
    const p = pack(piece, true);
    const bytes = p.vertices.byteLength;
    expect(bytes % STRIDE).toBe(0);
    // (Nothing to model for a bald head.)
    if (piece !== 'bald') expect(p.index.length).toBeGreaterThan(0);
    expect(p.index.length % 3).toBe(0);
    let top = 0;
    for (const i of p.index) top = Math.max(top, i);
    if (bytes) expect(top).toBeLessThan(bytes / STRIDE);
    // Every point hangs on real bones, by shares that add up.
    const d = new Uint8Array(p.vertices);
    let bad = 0;
    for (let o = 0; o < bytes; o += STRIDE) {
      if (d[o + 28] + d[o + 29] + d[o + 30] + d[o + 31] !== 255 || Math.max(d[o + 24], d[o + 25], d[o + 26], d[o + 27]) >= BONES) bad++;
    }
    expect(bad).toBe(0);
  });
});

describe('bones', () => {
  it.each(POSES)('follow the skeleton: %s', (_, inp) => {
    for (const lefty of [false, true]) for (const build of Object.values(BUILDS)) {
      const i = { ...inp, lefty };
      const sk = skeletonFor(i);
      const m = boneMatrices(sk, place(i), build, null);
      expect(m.length).toBe(BONES * 12);
      for (const v of m) expect(Number.isFinite(v)).toBe(true);
      expect(dist(origin(m, BONE.racquet), world(i, sk.handR))).toBeLessThan(0.002);
      const [near, far] = lefty ? [LEFT, 0] : [0, LEFT];
      expect(dist(origin(m, BONE.shin + near), world(i, sk.kneeR))).toBeLessThan(0.12);
      expect(dist(origin(m, BONE.shin + far), world(i, sk.kneeL))).toBeLessThan(0.12);
    }
  });
});

describe('movement on top of the pose', () => {
  const live = (inp: RigInput, seconds: number): { sk: Skeleton; sk0: Skeleton } => {
    const key = {};
    let out = enliven(skeletonFor(inp), inp, key, 0, 0.3);
    for (let t = 0; t < seconds; t += 1 / 60) out = enliven(skeletonFor(inp), inp, key, t, 0.3);
    return { sk: out.sk, sk0: skeletonFor(inp) };
  };
  it.each(POSES)('keeps the feet planted: %s', (_, inp) => {
    for (const lefty of [false, true]) {
      const { sk, sk0 } = live({ ...inp, lefty, life: { key: {}, time: 0, seed: 0 } }, 3);
      expect(dist(sk.toeL, sk0.toeL)).toBeLessThan(1e-9);
      expect(dist(sk.toeR, sk0.toeR)).toBeLessThan(1e-9);
      expect(dist(sk.footL, sk0.footL)).toBeLessThan(0.03);
      expect(dist(sk.footR, sk0.footR)).toBeLessThan(0.03);
    }
  });
  it.each(POSES.filter(([, i]) => i.anim))('leaves the racquet where it meets the ball: %s', (_, inp) => {
    const { sk, sk0 } = live(inp, 3);
    expect(dist(sk.racketHead, sk0.racketHead)).toBeLessThan(1e-9);
    expect(dist(sk.handR, sk0.handR)).toBeLessThan(0.03);
  });
  it('looks at the ball, but never further round than a neck goes', () => {
    const at = (x: number, z: number) => {
      const inp = rig({ facing: 0, lookAt: [x, 1, z] });
      const { sk } = live(inp, 2);
      return Math.atan2(sk.headFwd[0], -sk.headFwd[2]);
    };
    expect(at(4, 2)).toBeGreaterThan(0.3);
    expect(at(0, 2)).toBeLessThan(-0.3);
    for (const [x, z] of [[2.3, 9], [1.7, 9], [5, 5]]) expect(Math.abs(at(x, z))).toBeLessThan(1.6);
  });
  it('turns to a ball going past close behind without the head whipping round', () => {
    const key = {};
    let was: number | null = null;
    for (let t = 0; t < 2; t += 1 / 60) {
      const inp = rig({ facing: 0, lookAt: [2 + 1.5 - t * 1.5, 0.1, 6.6] });
      const { sk } = enliven(skeletonFor(inp), { ...inp, x: 2, z: 6 }, key, t, 0.3);
      const yaw = Math.atan2(sk.headFwd[0], -sk.headFwd[2]);
      if (was !== null) expect(Math.abs(yaw - was)).toBeLessThan(0.16);
      was = yaw;
    }
  });
  it.each(POSES)('never stretches the neck, wherever the ball is: %s', (_, inp) => {
    const spots: V3[] = [[2, 0.04, 5], [2.1, 0.04, 6.2], [3.5, 0.04, 5.5], [0.5, 0.3, 7.5], [2, 4, 3]];
    for (const lefty of [false, true]) for (const lookAt of spots) {
      const i = { ...inp, lefty, lookAt };
      const { sk } = live(i, 1);
      const m = boneMatrices(sk, place(i), BUILDS.lean, null);
      // The same point of the neck, as each of the bones that meet there puts it.
      const at = (b: number, [x, y, z]: V3): V3 => [0, 4, 8].map((r) => m[b * 12 + r] * x + m[b * 12 + r + 1] * y + m[b * 12 + r + 2] * z + m[b * 12 + r + 3]) as V3;
      expect(dist(at(BONE.head, NECK_TOP), at(BONE.neck, NECK_TOP))).toBeLessThan(0.002);
      expect(dist(at(BONE.neck, NECK_BASE), at(BONE.chest, NECK_BASE))).toBeLessThan(0.002);
    }
  });
  it('blinks now and then, for a moment', () => {
    let shut = 0;
    for (let t = 0; t < 60; t += 0.01) if (blinkAt(t, 0.4) > 0.5) shut++;
    expect(shut / 6000).toBeGreaterThan(0.005);
    expect(shut / 6000).toBeLessThan(0.05);
  });
});

describe('keeping pace', () => {
  /** Run it at so many ms a frame for each level, and see where it settles. */
  const settle = (ms: number[], from = 0): number => {
    const p = new Pace(from);
    for (let i = 0; i < 3000; i++) p.add(ms[p.level] / 1000);
    return p.level;
  };
  it('leaves a device that manages alone', () => {
    expect(settle([8, 8, 8, 8])).toBe(0);
    expect(settle([17, 17, 17, 17], 1)).toBe(1);
  });
  it('steps down until it keeps up', () => {
    expect(settle([28, 17, 12, 8])).toBe(1);
    expect(settle([40, 32, 25, 16])).toBe(3);
  });
  it('gives the graphics back if turning them down is no help', () => {
    expect(settle([30, 30, 30, 30])).toBe(0);
    expect(settle([30, 30, 30, 30], 1)).toBe(1);
  });
  it('ignores a stall', () => {
    const p = new Pace();
    for (let i = 0; i < 500; i++) p.add(i % 2 ? 0.4 : 0.008);
    expect(p.level).toBe(0);
  });
});

describe('faces', () => {
  it('are always the same for the same person, and not all alike', () => {
    for (const m of MEMBERS) {
      expect(faceOf({ ...m })).toBe(faceOf(m));
      expect(eyesOf({ ...m })).toBe(eyesOf(m));
      // Without one picked, there's still a face.
      expect(Object.values(FACES)).toContain(faceOf({ ...m, face: undefined }));
    }
    expect(new Set(MEMBERS.map(faceOf)).size).toBe(MEMBERS.length);
  });
});

describe('the crowd', () => {
  it('comes in all shapes and sizes', () => {
    const all = Object.values(BODIES);
    expect(new Set(all.map((b) => b.tall)).size).toBeGreaterThan(5);
    // Hardly anyone's broader in the shoulder than round the middle.
    expect(all.filter((b) => b.build.shoulders > b.build.waist).length).toBeLessThanOrEqual(3);
  });

  const pose = (o: Partial<Pose> = {}): Pose => ({ x: 0, y: 0, z: 0, facing: 0, size: 1, sit: false, stride: null, up: 0, sink: 0, sway: 0, hands: [null, null], nod: 0, turn: 0, mouth: 0, blink: 0, ...o });
  const all: [string, Pose][] = [
    ['standing', pose()],
    ['sitting', pose({ sit: true })],
    ...Array.from({ length: 8 }, (_, i): [string, Pose] => [`walking ${i}`, pose({ stride: (i * Math.PI) / 4 })]),
    ['cheering', pose({ hands: [[-0.16, 0.47, -0.1], [0.16, 0.47, -0.1]] })],
    ...[0.2, 0.6, 1].map((k): [string, Pose] => [`over the table ${k}`, pose({ bend: { k, left: [0, 0.9, -0.8], right: [0, 0.95, 0.1] } })]),
  ];
  it.each(all)('has arms and legs of the right length, and feet on the floor: %s', (_, p) => {
    const s = crowdSkeleton(p);
    for (const [a, b, l] of [[s.hipL, s.kneeL, 0.47], [s.kneeL, s.footL, 0.47], [s.hipR, s.kneeR, 0.47], [s.kneeR, s.footR, 0.47], [s.shL, s.elbowL, 0.3], [s.elbowL, s.handL, 0.29], [s.shR, s.elbowR, 0.3], [s.elbowR, s.handR, 0.29]] as [V3, V3, number][]) expect(dist(a, b)).toBeCloseTo(l, 2);
    expect(Math.min(s.footL[1], s.footR[1])).toBeGreaterThan(0.04);
    expect(Math.min(s.footL[1], s.footR[1])).toBeLessThan(0.1);
  });
});
