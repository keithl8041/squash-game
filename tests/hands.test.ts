import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { NO_INTENT } from '../src/game/controls';
import type { SimEvent } from '../src/game/sim';
import { rigInputFor } from '../src/render/entityRenderer';
import { skeletonFor, type RigInput, type V3 } from '../src/render/rig';
import { DT, newSim } from './headless';

const world = (inp: RigInput, v: V3): V3 => {
  const [c, s] = [Math.cos(inp.facing), Math.sin(inp.facing)];
  return [inp.x + c * v[0] - s * v[2], v[1], inp.z + s * v[0] + c * v[2]];
};
const gap = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe.each([false, true])('hands and strings meet the ball (left-handed: %s)', (lefty) => {
  it('carried, held to serve and bounced, in either box', () => {
    const worst = { carry: 0, hold: 0, tap: 0 };
    for (const loser of [0, 1]) for (const box of ['L', 'R'] as const) {
      const sim = newSim(BALL_TYPES[2], mulberry32(3));
      sim.state = 'rally';
      sim.ball.held = false;
      sim.players[0].place(1.8, 3.4);
      sim.players[1].place(4.6, 7.4);
      for (const p of sim.players) p.lefty = lefty;
      sim.ball.set(1.4, 0.3, 2.2, 0.3, 1, 0.4);
      (sim as unknown as { endRally(r: unknown, at: unknown): SimEvent }).endRally(
        { winner: 1 - loser, loser, call: 'NOT UP' }, { surface: 'floor', out: false, x: 0, y: 0, z: 0, speed: 0 });
      sim.match.box[sim.match.server] = box;
      for (let i = 0; i < 120 * 6; i++) {
        const evs = sim.step(DT, [NO_INTENT, NO_INTENT]);
        const ball: V3 = [sim.ball.x, sim.ball.y, sim.ball.z];
        for (const p of sim.players) {
          const inp = rigInputFor(p, null, p.x, p.z, i * DT);
          const k = skeletonFor(inp);
          if (p.handAt && p.handHold === 1) {
            const at = (sim.state as string) === 'serve' ? 'hold' : 'carry';
            if (at === 'carry' && sim.between!.phase !== 'carry') continue;
            worst[at] = Math.max(worst[at], gap(world(inp, k.handL), ball));
          }
          if (sim.bounce !== null && sim.bounce > 0.5 && evs.some((e) => e.type === 'handle' && e.what === 'tap') && p.id === sim.match.server) {
            worst.tap = Math.max(worst.tap, gap(world(inp, k.racketHead), ball));
          }
        }
      }
    }
    console.log(`left-handed ${lefty}: furthest off (m)`, worst);
    expect(worst.tap).toBeGreaterThan(0);
    expect(worst.carry).toBeLessThan(0.15);
    expect(worst.hold).toBeLessThan(0.15);
    expect(worst.tap).toBeLessThan(0.12);
  });
});
