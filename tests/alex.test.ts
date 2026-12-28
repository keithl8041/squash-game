import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { chooseCpuServe } from '../src/game/cpu';
import { GUESTS, LADDER } from '../src/game/ladder';
import { lookFor } from '../src/render/looks';
import { RACQUETS, racquetFor } from '../src/render/racquet';
import { MatchScene } from '../src/scenes/match';
import { SetupScene } from '../src/scenes/setup';
import { app } from './tools/sceneKit';

const alex = GUESTS.find((g) => g.short === 'ALEX')!;
type Peek = { sim: { players: { name: string; lefty: boolean }[] } };
const opponent = (extra: object, mode: '1p' | 'ladder' = '1p') => (new MatchScene(app(mode, extra)) as unknown as Peek).sim.players[1];

describe('Alex', () => {
  it('turns up when asked for, right-handed every time, and only in a one-off match', () => {
    for (let seed = 1; seed < 25; seed++) {
      const a = app('1p', { guest: 'ALEX' });
      a.seed = seed;
      expect((new MatchScene(a) as unknown as Peek).sim.players[1]).toMatchObject({ name: 'ALEX', lefty: false });
    }
    expect(opponent({}).name).toBe('CPU');
    expect(opponent({ guest: 'ALEX' }, 'ladder').name).toBe(LADDER[0].short);
  });

  it('is picked on the setup screen, and put back', () => {
    const a = app('1p');
    const s = new SetupScene(a);
    const press = (key: string) => {
      a.tap(key);
      s.update();
      a.input.endStep();
    };
    press('ArrowUp');
    press('ArrowRight');
    expect(a.settings.guest).toBe('ALEX');
    press('ArrowRight');
    expect(a.settings.guest).toBeUndefined();
  });

  it('has a kit and a racquet of their own', () => {
    expect(lookFor('ALEX', 1).kit).toBeDefined();
    expect(lookFor('ALEX', 1).headband).toBeDefined();
    for (const dealt of [undefined, 0, 3]) expect(RACQUETS).not.toContain(racquetFor('ALEX', 1, dealt));
  });

  it('mostly serves lobs, whatever the ball', () => {
    const rng = mulberry32(5);
    for (const { cpu } of BALL_TYPES) {
      let lobs = 0;
      for (let i = 0; i < 1000; i++) if (chooseCpuServe(cpu, rng, alex.style) === 'lobServe') lobs++;
      expect(lobs).toBeGreaterThan(600);
    }
  });
});
