import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl, stepWith, type Controller } from '../src/game/controllers';
import type { Player } from '../src/game/player';
import { predictContact } from '../src/render/contact';
import { rigInputFor } from '../src/render/entityRenderer';
import { skeletonFor, type RigInput } from '../src/render/rig';
import { DT, newSim } from './headless';

/** The drawn racket head in world space. */
function racketHead(inp: RigInput): [number, number, number] {
  const h = skeletonFor(inp).racketHead;
  const c = Math.cos(inp.facing);
  const s = Math.sin(inp.facing);
  return [inp.x + c * h[0] - s * h[2], h[1], inp.z + s * h[0] + c * h[2]];
}

/** Plays a CPU match frame by frame as the renderer would draw it; at each hit, how far the drawn racket head is from the ball. */
function missDistances(timed: boolean, seed: number, seconds = 240): { miss: number[]; timedMiss: number[]; timedShare: number; noPrep: number } {
  const type = BALL_TYPES[2];
  const rng = mulberry32(seed);
  const sim = newSim(type, rng);
  const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
  const out: number[] = [];
  const timedOut: number[] = [];
  let timedHits = 0;
  let noPrep = 0;
  const prepped = new Set<number>();
  const frame = (p: Player) => {
    const contact = timed && p.anim?.phase === 'prep' && !p.dive ? predictContact(sim.ball, sim.referee, p) : null;
    return rigInputFor(p, contact);
  };
  for (let t = 0; t < seconds && !sim.matchOver; t += DT) {
    for (const p of sim.players) if (p.anim?.phase === 'prep') prepped.add(p.id);
    const events = stepWith(sim, cpus, DT);
    const inputs = sim.players.map(frame);
    for (const ev of events) {
      if (ev.type !== 'strike' || ev.kind.endsWith('Serve') || sim.players[ev.player].dive) continue;
      if (!prepped.has(ev.player)) noPrep++;
      prepped.delete(ev.player);
      const h = racketHead(inputs[ev.player]);
      const miss = Math.hypot(h[0] - ev.x, h[1] - ev.y, h[2] - ev.z);
      out.push(miss);
      if (inputs[ev.player].timed) {
        timedHits++;
        timedOut.push(miss);
      }
    }
  }
  return { miss: out, timedMiss: timedOut, timedShare: timedHits / out.length, noPrep: noPrep / out.length };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe('swings meet the ball', () => {
  it('with the hit predicted, the drawn racket is on the ball at contact', () => {
    // Pooled over several matches: one match's median swings a lot with the rallies it happens to play.
    const pool = (timed: boolean) => {
      const runs = [17, 3, 11, 5, 8, 21, 29, 34].map((seed) => missDistances(timed, seed));
      const n = runs.reduce((a, r) => a + r.miss.length, 0);
      return {
        miss: runs.flatMap((r) => r.miss),
        timedMiss: runs.flatMap((r) => r.timedMiss),
        timedShare: runs.reduce((a, r) => a + r.timedShare * r.miss.length, 0) / n,
        noPrep: runs.reduce((a, r) => a + r.noPrep * r.miss.length, 0) / n,
      };
    };
    const timed = pool(true);
    const untimed = pool(false);
    expect(timed.miss.length).toBeGreaterThan(20);
    console.log('racket-to-ball at contact (m): timed swings median', median(timed.timedMiss).toFixed(3), `(${Math.round(timed.timedShare * 100)}% timed, ${Math.round(timed.noPrep * 100)}% hit on the press with no preparation)`, '| all, median', median(timed.miss).toFixed(3), '| no prediction, median', median(untimed.miss).toFixed(3));
    expect(median(timed.timedMiss)).toBeLessThan(0.22);
    expect(median(timed.miss)).toBeLessThan(median(untimed.miss) / 2);
  }, 60000);
});
