import { describe, expect, it } from 'vitest';
import { MatchScene } from '../src/scenes/match';
import { CpuControl } from '../src/game/controllers';
import { BALL_TYPES } from '../src/game/ballTypes';
import { mulberry32 } from '../src/engine/math';
import { app } from './tools/sceneKit';

/** A minute of knock-about; `play`: a decent player in your place, else you stand still. */
function knock(ball: number, seconds: number, play: boolean) {
  const a = app('online');
  a.seed = 11 + ball;
  const s = new MatchScene(a, null, ball);
  if (play) {
    s.sim.players[0].timed = false;
    s.controllers[0] = new CpuControl(s.sim, 0, BALL_TYPES[3].cpu, mulberry32(4));
  }
  let fed = 0;
  let last = 'point';
  let closest = 9;
  for (let t = 0; t < seconds; t += 1 / 120) {
    s.update(1 / 120);
    a.input.endStep();
    if (s.sim.state === 'rally' && last !== 'rally') fed++;
    last = s.sim.state;
    const [p, q] = s.sim.players;
    closest = Math.min(closest, Math.hypot(p.x - q.x, p.z - q.z));
  }
  return { s, fed, closest, a };
}

describe('the knock-about while you wait online', () => {
  it.each([0, 1, 2, 3])('ball %i: a rally you can keep going, with no score', (ball) => {
    const { s, fed, closest } = knock(ball, 60, true);
    // Can be one long rally: a good player may never miss.
    expect(fed).toBeGreaterThan(0);
    expect(s.rally!.best).toBeGreaterThanOrEqual(5);
    expect(s.sim.match.scores).toEqual([0, 0]);
    expect(s.sim.matchOver).toBe(false);
    expect(closest).toBeGreaterThan(0.3);
  });

  it('standing still, the balls keep coming', () => {
    const { fed, a } = knock(1, 40, false);
    expect(fed).toBeGreaterThan(5);
    expect(a.scene).toBeNull();
  });
});
