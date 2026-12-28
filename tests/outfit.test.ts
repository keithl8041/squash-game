import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { lookFor } from '../src/render/looks';
import { OUTFIT_ROWS, USUAL, change, loadOutfit, lookOf, saveOutfit, surprise } from '../src/render/outfit';
import { RACQUETS, racquetFor } from '../src/render/racquet';
import { RallyRecorder } from '../src/game/replay';
import { restore, snapshot } from '../src/game/snapshot';
import { DressingScene } from '../src/scenes/dressing';
import { MatchScene } from '../src/scenes/match';
import { SetupScene } from '../src/scenes/setup';
import { app, stubContext } from './tools/sceneKit';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());
const july = new Date('2026-07-01T12:00:00');

describe('choosing your look', () => {
  it('starts from how players 1 and 2 have always looked', () => {
    for (const i of [0, 1] as const) {
      const was = lookFor(`PLAYER ${i + 1}`, i, july);
      const { skin, hair, style, build, headband } = lookOf(USUAL[i]);
      expect({ skin, hair, style, build, headband }).toEqual({ skin: was.skin, hair: was.hair, style: was.style, build: was.build, headband: was.headband });
      expect(RACQUETS[USUAL[i].racquet]).toBe(racquetFor(`PLAYER ${i + 1}`, i));
    }
    expect(loadOutfit(0)).toBeNull();
  });

  it('every choice goes round and comes back, and looks different on the way', () => {
    for (const row of OUTFIT_ROWS) {
      let o = USUAL[1];
      const seen = new Set<number>();
      do {
        seen.add(o[row.key]);
        o = change(o, row, 1);
      } while (o[row.key] !== USUAL[1][row.key]);
      expect(seen.size).toBe((row.names ?? row.colors)!.length);
      expect(change(change(o, row, 1), row, -1)).toEqual(o);
    }
  });

  it('is kept for each player, and nonsense in storage is ignored', () => {
    const o = surprise(mulberry32(4));
    saveOutfit(1, o);
    expect(loadOutfit(1)).toEqual(o);
    expect(loadOutfit(0)).toBeNull();
    saveOutfit(1, null);
    expect(loadOutfit(1)).toBeNull();
    store.set('backToTheT.looks', '[{"skin":99,"hair":"x","style":1}]');
    expect(loadOutfit(0)).toEqual({ ...USUAL[0], style: 1 });
    store.set('backToTheT.looks', '{');
    expect(loadOutfit(0)).toBeNull();
    vi.unstubAllGlobals();
    expect(loadOutfit(0)).toBeNull();
    saveOutfit(0, o);
  });
});

describe('wearing it', () => {
  it('in a match, its replays and after a correction from the server', () => {
    const mine = { ...USUAL[0], skin: 7, racquet: 5 };
    saveOutfit(0, mine);
    const s = new MatchScene(app('1p'));
    expect(s.sim.players[0].outfit).toEqual(mine);
    expect(s.sim.players[1].outfit).toBeUndefined();
    const rec = new RallyRecorder();
    rec.record(s.sim, []);
    const clip = (rec as unknown as { current: { frames: { players: { outfit?: unknown }[] }[] } }).current;
    expect(clip.frames[0].players[0].outfit).toEqual(mine);
    restore(s.sim, snapshot(s.sim));
    expect(s.sim.players[0].outfit).toEqual(mine);
  });

  it('whichever racquet you pick, the other player has a different one', () => {
    for (let racquet = 0; racquet < RACQUETS.length; racquet++) {
      saveOutfit(0, { ...USUAL[0], racquet });
      for (const mode of ['1p', 'ladder', '2p'] as const) {
        const [a, b] = new MatchScene(app(mode)).sim.players;
        expect(racquetFor(b.name, b.who, b.outfit?.racquet ?? b.racquet)).not.toBe(RACQUETS[a.outfit!.racquet]);
      }
    }
  });

  it('the changing room: from setup and back, saved as you go', () => {
    const a = app('1p');
    a.scene = new SetupScene(a);
    const press = (key: string) => {
      a.tap(key);
      a.scene!.update(0.1);
      a.input.endStep();
      a.scene!.render(stubContext(), 0);
    };
    press('KeyL');
    expect(a.scene).toBeInstanceOf(DressingScene);
    press('ArrowRight');
    expect(loadOutfit(0)!.skin).toBe(USUAL[0].skin + 1);
    press('KeyR');
    press('KeyU');
    expect(loadOutfit(0)).toBeNull();
    // Player 2.
    press('ArrowUp');
    press('ArrowRight');
    press('ArrowDown');
    press('ArrowLeft');
    expect(loadOutfit(1)!.skin).toBe(USUAL[1].skin - 1);
    expect(loadOutfit(0)).toBeNull();
    press('Escape');
    expect(a.scene).toBeInstanceOf(SetupScene);
  });
});
