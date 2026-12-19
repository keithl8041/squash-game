import { describe, expect, it } from 'vitest';
import { PLAYER, strideFor } from '../src/game/player';
import { RALLY_SHOTS } from '../src/game/shots';
import { ANKLE_Y, SHOT_POSES, buildSkeleton, evalPose, mirrorPose } from '../src/render/rig';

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
