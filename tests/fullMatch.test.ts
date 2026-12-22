import { describe, expect, it } from 'vitest';
import { GameOverScene } from '../src/scenes/gameOver';
import { app, runScene, stubContext } from './tools/sceneKit';

// In a file of its own so it runs alongside the other scene tests.
describe('a whole match, drawn frame by frame', () => {
  it('a full match ends on the results screen, which draws', () => {
    const a = app('1p');
    // Player 1 only ever serves, so the CPU wins the match.
    runScene(a, 600);
    expect(a.scene).toBeInstanceOf(GameOverScene);
    a.scene!.render(stubContext(), 0);
  }, 20_000);
});
