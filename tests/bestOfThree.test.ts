import { describe, expect, it } from 'vitest';
import { GameOverScene } from '../src/scenes/gameOver';
import { app, runScene, stubContext } from './tools/sceneKit';

// In a file of its own so it runs alongside the other scene tests.
describe('a whole best-of-3, drawn frame by frame', () => {
  it('a best-of-3 English match runs to the results screen', () => {
    const a = app('1p', {}, { gamesToWin: 2, scoring: 'english' });
    const s = runScene(a, 900);
    expect(s.sim.match.games[1]).toBe(2);
    expect(a.scene).toBeInstanceOf(GameOverScene);
    a.scene!.render(stubContext(), 0);
  }, 60_000);
});
