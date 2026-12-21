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
  it('CPUs walk to their serving spots instead of the T, and stay put once the match is won', () => {
    const type = BALL_TYPES[2];
    const rng = mulberry32(8);
    const sim = newSim(type, rng);
    const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
    let checked = 0;
    const misses: number[] = [];
    for (let t = 0; t < 1500 && !sim.matchOver; t += DT) {
      const pausing = sim.state === 'point';
      stepWith(sim, cpus, DT);
      // The last moment of the pause, before the serve sets them in place.
      if (pausing && sim.state === 'point' && sim.stateTimer <= DT && !sim.matchOver) {
        const spots = sim.servePositions();
        sim.players.forEach((p, i) => misses.push(Math.hypot(p.x - spots[i].x, p.z - spots[i].z)));
        checked++;
      }
    }
    expect(sim.matchOver).toBe(true);
    expect(checked).toBeGreaterThan(5);
    // Nearly always there; now and then one is still getting up from a dive, and the serve sets them in place.
    expect(misses.filter((m) => m < 0.1).length / misses.length).toBeGreaterThan(0.9);
    const at = sim.players.map((p) => [p.x, p.z]);
    for (let i = 0; i < 240; i++) stepWith(sim, cpus, DT);
    sim.players.forEach((p, i) => expect(Math.hypot(p.x - at[i][0], p.z - at[i][1])).toBeLessThan(0.3));
  });
});
