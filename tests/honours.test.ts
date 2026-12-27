import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HONOURS, HonoursWatch, board, loadHonours } from '../src/game/honours';
import { LADDER, saveProgress } from '../src/game/ladder';
import type { SimEvent } from '../src/game/sim';
import { HonoursScene } from '../src/scenes/honours';
import { MatchScene } from '../src/scenes/match';
import type { GameMode } from '../src/scenes/scene';
import { TitleScene } from '../src/scenes/title';
import { app, stubContext } from './tools/sceneKit';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

const rally = (w: HonoursWatch, shots: number, winner: number, o: { game?: boolean; match?: boolean; let?: boolean; call?: string } = {}) => {
  for (let i = 0; i < shots; i++) w.onEvent({ type: 'strike' } as SimEvent);
  return w.onEvent({ type: 'rallyEnd', result: { winner, loser: 1 - winner, call: o.call ?? 'NOT UP', replay: o.let }, outcome: { gameWon: !!(o.game || o.match), matchWon: !!o.match } } as SimEvent);
};
const line = (id: string) => board().find((l) => l.honour.id === id)!;

describe('the honours board', () => {
  it('starts with members on every line', () => {
    expect(board().map((l) => l.yours)).toEqual(HONOURS.map(() => false));
    expect(line('champion').name).toBe('Club Champion');
    expect(line('rally').figure).toBe('14 shots');
  });

  it('a longer rally goes up, win or lose, but not a let or a tie', () => {
    const w = new HonoursWatch(0);
    expect(rally(w, 14, 0)).toEqual([]);
    expect(rally(w, 30, 0, { let: true })).toEqual([]);
    expect(rally(w, 16, 1)).toEqual(['rally']);
    expect(line('rally')).toMatchObject({ yours: true, name: 'You', figure: '16 shots' });
    expect(line('rally').when).toMatch(/^[A-Z][a-z]{2} \d{4}$/);
    // Better still: painted over, but only news once a match.
    expect(rally(w, 18, 1)).toEqual([]);
    expect(line('rally').figure).toBe('18 shots');
    expect(rally(new HonoursWatch(0), 17, 0)).toEqual([]);
  });

  it('winners count by the game, and only yours', () => {
    const w = new HonoursWatch(1);
    for (let i = 0; i < 10; i++) expect(rally(w, 3, 1)).toEqual([]);
    rally(w, 3, 1, { call: 'TIN' });
    rally(w, 3, 0, { game: true });
    expect(rally(w, 3, 1)).toEqual([]);
    for (let i = 0; i < 9; i++) rally(w, 3, 1);
    expect(rally(w, 3, 1)).toEqual(['winners']);
  });

  it('a run of wins carries over from match to match, until a defeat', () => {
    const match = (winner: number) => rally(new HonoursWatch(0), 3, winner, { match: true });
    for (let i = 0; i < 5; i++) expect(match(0)).toEqual([]);
    expect(match(0)).toEqual(['streak']);
    match(1);
    expect(loadHonours().run).toBe(0);
    expect(line('streak').figure).toBe('6 in a row');
  });

  it('champion: beating the top of the ladder, now or before the board went up', () => {
    expect(rally(new HonoursWatch(0, 3), 3, 0, { match: true })).toEqual([]);
    expect(rally(new HonoursWatch(0, LADDER.length - 1), 3, 0, { match: true })).toEqual(['champion']);
    store.clear();
    saveProgress({ beaten: LADDER.length });
    expect(line('champion').yours).toBe(true);
  });

  it('a reign as King', () => {
    const w = new HonoursWatch(2);
    expect(w.reign(4)).toEqual([]);
    expect(w.reign(5)).toEqual(['reign']);
    expect(line('reign').figure).toBe('5 in a row');
  });

  it('nonsense in storage, or none at all, is a fresh board', () => {
    for (const bad of ['{', 'null', '{"lines":{"rally":{"n":"x"}},"run":-3}', '{"lines":{"rally":{"n":2,"on":"2026-01-01"}}}']) {
      store.set('backToTheT.honours', bad);
      expect(board().some((l) => l.yours)).toBe(false);
      expect(loadHonours().run).toBe(0);
    }
    vi.unstubAllGlobals();
    expect(rally(new HonoursWatch(0), 20, 0)).toEqual(['rally']);
  });
});

describe('getting on it, in the game', () => {
  const watching = (m: GameMode) => {
    const s = new MatchScene(app(m));
    return (s as unknown as { mode: { honours?: HonoursWatch | null } }).mode.honours ?? null;
  };

  it('counts matches of your own only', () => {
    expect(watching('1p')).not.toBeNull();
    expect(watching('ladder')).not.toBeNull();
    for (const m of ['2p', 'drills', 'tutorial'] as GameMode[]) expect(watching(m)).toBeNull();
  });

  it('opens from the title, and goes back there', () => {
    const a = app('1p');
    a.scene = new TitleScene(a);
    a.tap('KeyH');
    a.scene.update(0);
    expect(a.scene).toBeInstanceOf(HonoursScene);
    a.scene!.render(stubContext(), 0);
    a.input.endStep();
    a.tap('Escape');
    a.scene!.update(0);
    expect(a.scene).toBeInstanceOf(TitleScene);
  });
});
