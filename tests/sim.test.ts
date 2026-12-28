import { describe, expect, it } from 'vitest';
import { BALL_TYPES } from '../src/game/ballTypes';
import { mulberry32 } from '../src/engine/math';
import { CpuControl, stepWith, type Controller } from '../src/game/controllers';
import { DT, cpuMatch, newSim } from './headless';

/** Two CPUs play a full match headlessly; returns rally statistics. */
function statsMatch(ballIndex: number, seed: number) {
  let strikes = 0;
  let rallies = 0;
  const calls: Record<string, number> = {};
  const r = cpuMatch(ballIndex, seed, (ev) => {
    if (ev.type === 'strike') strikes++;
    else if (ev.type === 'rallyEnd') {
      rallies++;
      calls[ev.result.call] = (calls[ev.result.call] ?? 0) + 1;
    }
  });
  return { ...r, strikes, rallies, calls };
}

describe('CPU vs CPU full match', () => {
  for (let i = 0; i < BALL_TYPES.length; i++) {
    it(`${BALL_TYPES[i].id}: completes with real rallies`, () => {
      const r = statsMatch(i, 1234 + i);
      // Rally length over two matches: one match alone can sit right on the line.
      const r2 = statsMatch(i, 4321 + i);
      const avg = (r.strikes + r2.strikes) / (r.rallies + r2.rallies);
      console.log(BALL_TYPES[i].id, `${r.rallies} rallies, ${avg.toFixed(1)} shots/rally, ${Math.round(r.seconds)}s`, r.calls,
        'T%', r.sim.players.map((p) => Math.round((100 * p.stats.onT) / Math.max(1, p.stats.chances))));
      expect(r.finished).toBe(true);
      expect(r.rallies).toBeGreaterThanOrEqual(11);
      expect(avg).toBeGreaterThan(2.5);
    });
  }
});

describe('between points', () => {
  it('everyone is on their mark when the serve starts, and has settled a while after the match is won', () => {
    const type = BALL_TYPES[2];
    for (let seed = 8; seed < 14; seed++) {
      const rng = mulberry32(seed);
      const sim = newSim(type, rng);
      const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
      for (let t = 0; t < 1500 && !sim.matchOver; t += DT) {
        if (!stepWith(sim, cpus, DT).some((e) => e.type === 'serveReady')) continue;
        const spots = sim.servePositions();
        sim.players.forEach((p, i) => expect(Math.hypot(p.x - spots[i].x, p.z - spots[i].z)).toBeLessThan(0.15));
      }
      expect(sim.matchOver).toBe(true);
      // Celebrate, shake hands, then the winner celebrates out of the way and stays there (the loser has a knock).
      const wait = (seconds: number) => {
        for (let t = 0; t < seconds; t += DT) stepWith(sim, cpus, DT);
        return sim.players.map((p) => [p.x, p.z]);
      };
      const [settled, later] = [wait(10), wait(2)].map((at) => at[sim.match.winner!]);
      expect(Math.hypot(later[0] - settled[0], later[1] - settled[1])).toBeLessThan(0.01);
    }
  });
});
