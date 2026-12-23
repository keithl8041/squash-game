import { describe, expect, it } from 'vitest';
import { BALL_TYPES } from '../src/game/ballTypes';
import { MatchScene } from '../src/scenes/match';
import { app, stubContext } from './tools/sceneKit';

/** Everything written on screen while player 1 throws up and hits a serve, then plays on; optionally from outside the box. */
function wordsOn(ballIndex: number, stray = false): string {
  const a = app('1p', { ballIndex });
  a.seed = 7;
  const scene = new MatchScene(a);
  const seen = new Set<string>();
  const ctx = stubContext();
  ctx.fillText = (t: string) => void seen.add(t);
  const { sim } = scene;
  for (let i = 0; i < 120 * 8; i++) {
    if (stray) sim.players[0].x = 3.2;
    if (sim.match.server === 0 && sim.state === 'serve' && (i === 60 || i === 180)) a.tap('Period');
    scene.update(1 / 120);
    a.input.endStep();
    scene.render(ctx, 0.5);
  }
  expect(sim.players[0].name).toBe('PLAYER 1');
  return [...seen].join('\n');
}

describe('on-court guides fade out as the ball gets harder', () => {
  it('drops a level with every ball, down to none', () => {
    expect(BALL_TYPES.map((b) => b.guides)).toEqual([3, 2, 1, 0]);
  });

  it('blue and red: the keys, the meter and what your timing did', () => {
    for (const ball of [0, 1]) {
      const w = wordsOn(ball);
      expect(w).toMatch(/tap to pick a serve/);
      expect(w).toMatch(/tap in the green/);
    }
  });

  it('only blue nags you back to the T', () => {
    expect(wordsOn(0)).toMatch(/BACK TO THE T!/);
    for (const ball of [1, 2, 3]) expect(wordsOn(ball)).not.toMatch(/BACK TO THE T!/);
  });

  it('yellow: whose serve, one word on the timing, and a warning out of the box', () => {
    const w = wordsOn(2);
    expect(w).toMatch(/PLAYER 1 to serve$/m);
    expect(w).toMatch(/PERFECT!|A BIT|TOO (EARLY|LATE)/);
    expect(w).not.toMatch(/green/i);
    expect(wordsOn(2, true)).toMatch(/foot fault!/);
  });

  it('double yellow: nothing, in the box or out of it', () => {
    for (const stray of [false, true]) expect(wordsOn(3, stray)).not.toMatch(/to serve|green|foot fault!|PERFECT!|A BIT|TOO (EARLY|LATE)/i);
  });
});
