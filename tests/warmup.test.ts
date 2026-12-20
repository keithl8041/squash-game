import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { NO_INTENT } from '../src/game/controls';
import { WARM_UP_TIME } from '../src/game/sim';
import { cpuMatch, newSim } from './headless';

describe('ball warm-up', () => {
  it('a new ball starts cold: it bounces lower', () => {
    const type = BALL_TYPES[3];
    const sim = newSim(type, mulberry32(1));
    expect(sim.warmth).toBe(0);
    expect(sim.ball.phys.floorRestitution).toBeCloseTo(type.floorRestitution - type.cold);
  });

  it('warms up with rally time, to the normal bounce for that ball', () => {
    const type = BALL_TYPES[3];
    const sim = newSim(type, mulberry32(3));
    for (let t = 0; t < WARM_UP_TIME / 2; t += 1 / 120) {
      sim.state = 'rally';
      sim.step(1 / 120, [NO_INTENT, NO_INTENT]);
    }
    expect(sim.warmth).toBeCloseTo(0.5, 1);
    for (let t = 0; t < WARM_UP_TIME; t += 1 / 120) {
      sim.state = 'rally';
      sim.step(1 / 120, [NO_INTENT, NO_INTENT]);
    }
    expect(sim.warmth).toBe(1);
    expect(sim.ball.phys.floorRestitution).toBeCloseTo(type.floorRestitution);
  });

  it('is well on its way to warm by the end of a match', () => {
    expect(cpuMatch(3, 4).sim.warmth).toBeGreaterThan(0.7);
  });

  it('the double yellow changes the most, the blue the least', () => {
    const colds = BALL_TYPES.map((t) => t.cold);
    expect(colds).toEqual([...colds].sort((a, b) => a - b));
  });

  it('drills start with a warm ball', async () => {
    const { DrillRunner, DRILLS } = await import('../src/game/drills');
    const sim = newSim(BALL_TYPES[3], mulberry32(2), [1, 1]);
    new DrillRunner(DRILLS[0], sim);
    expect(sim.warmth).toBe(1);
  });
});
