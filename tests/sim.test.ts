import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuController } from '../src/game/cpu';
import { MatchSim } from '../src/game/sim';

const DT = 1 / 120;
const MAX_SECONDS = 60 * 20;

/** Two CPUs play a full match headlessly; returns rally statistics. */
function cpuMatch(ballIndex: number, seed: number) {
  const type = BALL_TYPES[ballIndex];
  const rng = mulberry32(seed);
  const sim = new MatchSim(type, ['A', 'B'], ['#00f', '#f00'], [type.cpu.aimError, type.cpu.aimError], rng);
  const cpus = [0, 1].map((i) => new CpuController(sim.players[i], type.cpu, rng));
  cpus.forEach((c) => c.onRallyStart());

  let strikes = 0;
  let rallies = 0;
  const calls: Record<string, number> = {};
  let t = 0;
  while (!(sim.matchOver && sim.stateTimer <= 0) && t < MAX_SECONDS) {
    const events = sim.step(DT, [cpus[0].think(DT, sim.world(0)), cpus[1].think(DT, sim.world(1))]);
    for (const ev of events) {
      if (ev.type === 'strike') {
        strikes++;
        cpus.forEach((c) => c.onStrike(ev.player));
      } else if (ev.type === 'rallyEnd') {
        rallies++;
        calls[ev.result.call] = (calls[ev.result.call] ?? 0) + 1;
      } else if (ev.type === 'serveReady') {
        cpus.forEach((c) => c.onRallyStart());
      }
    }
    t += DT;
  }
  return { finished: sim.matchOver, strikes, rallies, calls, seconds: t, sim };
}

describe('CPU vs CPU full match', () => {
  for (let i = 0; i < BALL_TYPES.length; i++) {
    it(`${BALL_TYPES[i].id}: completes with real rallies`, () => {
      const r = cpuMatch(i, 1234 + i);
      const avg = r.strikes / r.rallies;
      console.log(BALL_TYPES[i].id, `${r.rallies} rallies, ${avg.toFixed(1)} shots/rally, ${Math.round(r.seconds)}s`, r.calls,
        'T%', r.sim.players.map((p) => Math.round((100 * p.stats.onT) / Math.max(1, p.stats.chances))));
      expect(r.finished).toBe(true);
      expect(r.rallies).toBeGreaterThanOrEqual(11);
      expect(avg).toBeGreaterThan(2.5);
    });
  }
});
