import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl, IdleControl, stepWith, type Controller } from '../src/game/controllers';
import { DRILLS, DrillRunner } from '../src/game/drills';
import { MatchStats } from '../src/game/stats';
import { cpuMatch, DT, newSim } from './headless';

describe('volleys', () => {
  it('a strike before the bounce is flagged as a volley, and counted', () => {
    const stats = new MatchStats();
    let volleys = 0;
    let strikes = 0;
    cpuMatch(2, 9, (ev) => {
      stats.onEvent(ev);
      if (ev.type === 'strike') {
        strikes++;
        if (ev.volley) volleys++;
      }
    });
    expect(volleys).toBeGreaterThan(0);
    expect(volleys).toBeLessThan(strikes);
    expect(stats.players[0].volleys + stats.players[1].volleys).toBe(volleys);
  });

  it('Volley & Recover: a player on the T cuts the feed off and scores', () => {
    const sim = newSim(BALL_TYPES[1], mulberry32(4), [1, 1]);
    const runner = new DrillRunner(DRILLS.find((d) => d.id === 'volley')!, sim, 3);
    const controllers: [Controller, Controller] = [new CpuControl(sim, 0, { ...BALL_TYPES[3].cpu, aimError: 0.5 }, mulberry32(5)), new IdleControl()];
    let volleys = 0;
    for (let t = 0; t < 120 && !runner.done; t += DT) {
      for (const ev of stepWith(sim, controllers, DT)) {
        runner.onEvent(ev);
        if (ev.type === 'strike' && ev.player === 0 && ev.volley) volleys++;
      }
      runner.update(DT);
    }
    expect(runner.done).toBe(true);
    expect(volleys).toBeGreaterThan(3);
    expect(runner.shotPoints).toBeGreaterThan(2);
  });
});
