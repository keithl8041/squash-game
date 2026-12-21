import { describe, expect, it } from 'vitest';
import { PLAYER, strideFor } from '../src/game/player';
import { RALLY_SHOTS, SERVES, type ShotKind } from '../src/game/shots';
import { ANKLE_Y, SHOT_POSES, buildSkeleton, evalPose, lerpPose, mirrorPose, skeletonFor, type RigInput } from '../src/render/rig';

const ground = (y: number) => Math.abs(y - ANKLE_Y) < 0.005;

describe('rig feet', () => {
  it('every shot pose keeps both feet on the floor', () => {
    for (const kind of RALLY_SHOTS) {
      for (const phase of ['prep', 'contact', 'follow'] as const) {
        for (const pose of [SHOT_POSES[kind][phase], mirrorPose(SHOT_POSES[kind][phase])]) {
          const sk = buildSkeleton(pose);
          expect(ground(sk.footL[1]), `${kind} ${phase} L`).toBe(true);
          expect(ground(sk.footR[1]), `${kind} ${phase} R`).toBe(true);
        }
      }
    }
  });

  it('the planted foot does not slide while running', () => {
    for (const [vx, vz, facing] of [[0, -4, 0], [4, 0, 1.2], [0, 4, 1.2], [-3, -3, -0.78]]) {
      const speed = Math.hypot(vx, vz);
      const rate = speed / (2 * strideFor(speed));
      const worldFoot = (t: number, foot: 'footL' | 'footR') => {
        const sk = buildSkeleton(evalPose({ x: vx * t, z: vz * t, facing, speed, vx, vz, runPhase: 0.2 + rate * t, anim: null }));
        const f = sk[foot];
        const c = Math.cos(facing);
        const s = Math.sin(facing);
        return { x: vx * t + c * f[0] - s * f[2], y: f[1], z: vz * t + s * f[0] + c * f[2] };
      };
      // Phase 0.2..0.25 is mid-stance for the left foot.
      const a = worldFoot(0, 'footL');
      const b = worldFoot(0.05 / rate, 'footL');
      expect(ground(a.y)).toBe(true);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.02);
    }
  });

  it('dive pose lies low toward the ball', () => {
    const sk = buildSkeleton(evalPose({ x: 0, z: 0, facing: 0, speed: 0, runPhase: 0, anim: null, dive: 0.4 }));
    expect(sk.head[1]).toBeLessThan(0.6);
    expect(sk.head[2]).toBeLessThan(-0.4);
    expect(PLAYER.diveReach).toBeGreaterThan(PLAYER.reach);
  });
});

describe('skeleton v2', () => {
  const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const shotInput = (kind: ShotKind, side: 1 | -1, t: number, lefty = false): RigInput => ({
    x: 0, z: 0, facing: 0.3, speed: 0, runPhase: 0, lefty,
    anim: { kind, side, phase: t < 0 ? 'prep' : 'swing', t: Math.abs(t), contactY: 0.9 },
  });
  const everyPose = () => {
    const out: RigInput[] = [];
    for (const kind of [...RALLY_SHOTS, ...SERVES]) for (const side of [1, -1] as const) for (const t of [-0.3, 0, 0.03, 0.06, 0.15, 0.24, 0.35]) out.push(shotInput(kind, side, t));
    return out;
  };

  it('bones keep their length in every pose', () => {
    for (const inp of everyPose()) {
      const k = skeletonFor(inp);
      for (const [a, b, len] of [[k.hipL, k.kneeL, 0.47], [k.kneeR, k.footR, 0.47], [k.shR, k.elbowR, 0.3], [k.elbowR, k.handR, 0.29], [k.shL, k.elbowL, 0.3]] as const) {
        expect(d(a, b)).toBeCloseTo(len, 2);
      }
    }
  });

  it('knees bend forward over the toes, never backwards', () => {
    for (const inp of everyPose()) {
      const k = skeletonFor(inp);
      for (const [hip, knee, foot, toe] of [[k.hipL, k.kneeL, k.footL, k.toeL], [k.hipR, k.kneeR, k.footR, k.toeR]]) {
        // The knee sits on the toe side of the hip-ankle line.
        const mid = [(hip[0] + foot[0]) / 2, (hip[1] + foot[1]) / 2, (hip[2] + foot[2]) / 2];
        const toKnee = [knee[0] - mid[0], knee[2] - mid[2]];
        const toToe = [toe[0] - foot[0], toe[2] - foot[2]];
        expect(toKnee[0] * toToe[0] + toKnee[1] * toToe[1]).toBeGreaterThan(-0.01);
      }
    }
  });

  it('the racket hand never bends the elbow backwards (arm reaches, elbow stays bent or straight)', () => {
    for (const inp of everyPose()) {
      const k = skeletonFor(inp);
      expect(d(k.shR, k.handR)).toBeLessThanOrEqual(0.3 + 0.29 + 1e-6);
    }
  });

  it('a left-hander is the exact mirror of a right-hander', () => {
    for (const [kind, side] of [['drive', 1], ['drop', -1], ['lobServe', 1]] as const) {
      const right = skeletonFor({ ...shotInput(kind, side, 0.06), facing: 0 });
      const left = skeletonFor({ ...shotInput(kind, -side as 1 | -1, 0.06, true), facing: 0 });
      expect(left.handR[0]).toBeCloseTo(-right.handR[0], 6);
      expect(left.handR[2]).toBeCloseTo(right.handR[2], 6);
      expect(left.racketHead[0]).toBeCloseTo(-right.racketHead[0], 6);
      expect(left.footL[0]).toBeCloseTo(-right.footR[0], 6);
    }
  });

  it('blending swings the hand round the shoulder in an arc, not a straight cut', () => {
    const a = SHOT_POSES.drive.prep;
    const b = SHOT_POSES.drive.contact;
    const pivot = [0.19, 1.38, 0];
    const r = (v: number[]) => d(v, pivot);
    const mid = lerpPose(a, b, 0.5).hand;
    const straight = a.hand.map((v, i) => (v + b.hand[i]) / 2);
    expect(r(mid)).toBeGreaterThanOrEqual(Math.min(r(a.hand), r(b.hand)) - 1e-6);
    expect(r(mid)).toBeGreaterThan(r(straight));
  });
});
