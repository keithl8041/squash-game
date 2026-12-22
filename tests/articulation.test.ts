import { describe, expect, it } from 'vitest';
import { CLIPS, clipPose } from '../src/render/clips';
import { Stepper } from '../src/render/footwork';
import { RACQUETS, halfWidthAt, racquetFor } from '../src/render/racquet';
import { buildSkeleton, skeletonFor, stanceFeet, type RigInput, type Skeleton } from '../src/render/rig';
import { Camera } from '../src/engine/camera';
import { Ball, physicsFor } from '../src/game/ball';
import { BALL_TYPES } from '../src/game/ballTypes';
import { mulberry32 } from '../src/engine/math';
import { hidesBall } from '../src/render/entityRenderer';
import { DT, newSim } from './headless';

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V) => Math.hypot(...a);
const angle = (a: V, b: V) => (Math.acos((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b))) * 180) / Math.PI;

/** A steady run toward the front wall, through the stepper. */
function run(speed: number, lefty = false): Skeleton[] {
  const stepper = new Stepper();
  const out: Skeleton[] = [];
  for (let i = 0; i < 240; i++) {
    const base: RigInput = { x: 0, z: -speed * i * DT, facing: 0, speed, vx: 0, vz: -speed, runPhase: 0, anim: null, lefty };
    const feet = stepper.update(DT, { x: 0, z: base.z, facing: 0, vx: 0, vz: -speed }, stanceFeet(base));
    if (i > 60) out.push(skeletonFor({ ...base, feet: { L: feet.L, R: feet.R }, gait: feet.gait }));
  }
  return out;
}

describe('running arms', () => {
  it('no chicken wings: elbows stay by the ribs and bent about a right angle', () => {
    for (const k of [...run(4.2), ...run(2.5), ...run(4.2, true)]) {
      for (const [sh, el, ha] of [[k.shL, k.elbowL, k.handL], [k.shR, k.elbowR, k.handR]]) {
        // Out to the side by less than 10 cm, and always below the shoulder.
        expect(Math.abs(el[0]) - Math.abs(sh[0])).toBeLessThan(0.1);
        expect(el[1]).toBeLessThan(sh[1] - 0.12);
        const bend = angle(sub(sh, el), sub(ha, el));
        expect(bend).toBeGreaterThan(55);
        expect(bend).toBeLessThan(125);
      }
    }
  });

  it('the free arm swings with the opposite leg, and further than the racket arm', () => {
    const ks = run(4.2);
    const corr = (a: number[], b: number[]) => {
      const m = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;
      const [ma, mb] = [m(a), m(b)];
      const c = a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0);
      return c / Math.sqrt(a.reduce((s, v) => s + (v - ma) ** 2, 0) * b.reduce((s, v) => s + (v - mb) ** 2, 0));
    };
    const lead = ks.map((k) => k.footL[2] - k.footR[2]);
    const free = ks.map((k) => k.shL[2] - k.handL[2]);
    const racket = ks.map((k) => k.shR[2] - k.handR[2]);
    // Right foot in front goes with the left hand in front.
    expect(corr(lead, free)).toBeGreaterThan(0.6);
    expect(corr(lead, racket)).toBeLessThan(-0.4);
    const range = (x: number[]) => Math.max(...x) - Math.min(...x);
    expect(range(free)).toBeGreaterThan(range(racket));
  });
});

describe('stroke flow', () => {
  it('the racket never stalls on the way to the ball, or stops dead on it', () => {
    for (const [kind, clip] of Object.entries(CLIPS)) {
      const at = (t: number) => buildSkeleton(clipPose(clip, t)).racketHead;
      const speed = (t: number) => len(sub(at(t + 0.004), at(t))) / 0.004;
      let best = 0;
      for (let t = clip.top + 0.02; t < 0; t += 0.004) {
        const v = speed(t);
        expect(v, `${kind} at ${t.toFixed(3)}`).toBeGreaterThan(best * 0.35);
        best = Math.max(best, v);
      }
      // No jolt at contact.
      expect(speed(0.004) / speed(-0.008), kind).toBeGreaterThan(0.7);
    }
  });
});

describe('racquets', () => {
  it('are teardrops: widest towards the tip, tapering all the way to the shaft', () => {
    expect(halfWidthAt(0.48)).toBeGreaterThan(0.095);
    for (let d = 0.46; d > 0.24; d -= 0.02) expect(halfWidthAt(d - 0.01)).toBeLessThan(halfWidthAt(d));
  });

  it('stay with their player, and are never shared by two on court', () => {
    expect(racquetFor('The Lobber', 1)).toBe(racquetFor('The Lobber', 1));
    for (const [a, b] of [['CPU', 'CPU'], ['P1', 'P2'], ['PLAYER 1', 'The Boaster']]) expect(racquetFor(a, 0)).not.toBe(racquetFor(b, 1));
    expect(new Set(RACQUETS.map((r) => r.grip.join())).size).toBe(RACQUETS.length);
  });
});

describe('see-through players', () => {
  it('only while they are between us and the ball', () => {
    const cam = new Camera();
    cam.fit(1280, 720, { top: 24, bottom: 8, side: 40 });
    const p = newSim(BALL_TYPES[2], mulberry32(1)).players[0];
    p.x = 3.2;
    p.z = 7;
    const ball = new Ball(physicsFor(BALL_TYPES[2]));
    ball.set(3.2, 0.3, 5.5);
    expect(hidesBall(cam, p, ball, 1)).toBe(true);
    ball.set(1, 0.3, 5.5);
    expect(hidesBall(cam, p, ball, 1)).toBe(false);
    ball.set(3.2, 0.3, 8);
    expect(hidesBall(cam, p, ball, 1)).toBe(false);
  });
});
