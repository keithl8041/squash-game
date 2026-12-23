import { expect, it } from 'vitest';
import { drawReplayR } from '../src/render/replayR';
import { RallyRecorder } from '../src/game/replay';
import { MatchScene } from '../src/scenes/match';
import { app, stubContext } from './tools/sceneKit';

it('the replay symbol is a capital R going big, small, big, small, about once a second', () => {
  const ctx = stubContext();
  const seen: string[] = [];
  ctx.fillText = (t: string) => void seen.push(`${t}${/(\d+)px/.exec(ctx.font)![1]}`);
  for (let i = 0; i < 4; i++) drawReplayR(ctx, 0.2 + i * 0.45);
  expect(seen).toEqual(['R104', 'R62', 'R104', 'R62']);
});

it('every replay flashes it', () => {
  const scene = new MatchScene(app('1p'));
  const rec = new RallyRecorder();
  for (let i = 0; i < 240; i++) rec.record(scene.sim, []);
  const words = (title: string) => {
    scene.replay(rec.tail(1)!, 1, title);
    // Once the wipe has cleared.
    for (let i = 0; i < 118; i++) scene.update(1 / 120);
    const seen: string[] = [];
    const ctx = stubContext();
    ctx.fillText = (t: string) => void seen.push(t);
    scene.render(ctx, 0.5);
    return seen;
  };
  for (const title of ['REPLAY', 'THE NICK', 'RALLY OF THE MATCH']) expect(words(title)).toEqual(expect.arrayContaining(['R', title]));
});
