import { describe, expect, it } from 'vitest';
import { BALL_TYPES } from '../src/game/ballTypes';
import { cpuMatch } from './headless';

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
      const avg = r.strikes / r.rallies;
      console.log(BALL_TYPES[i].id, `${r.rallies} rallies, ${avg.toFixed(1)} shots/rally, ${Math.round(r.seconds)}s`, r.calls,
        'T%', r.sim.players.map((p) => Math.round((100 * p.stats.onT) / Math.max(1, p.stats.chances))));
      expect(r.finished).toBe(true);
      expect(r.rallies).toBeGreaterThanOrEqual(11);
      expect(avg).toBeGreaterThan(2.5);
    });
  }
});
