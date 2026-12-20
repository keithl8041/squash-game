import { describe, expect, it } from 'vitest';
import { Match } from '../src/game/match';
import { DEFAULT_OPTIONS, OPTION_ROWS, cycle, loadOptions } from '../src/game/options';

const play = (m: Match, winners: number[]) => winners.map((w) => m.pointWon(w));

describe('English scoring (hand-in, hand-out)', () => {
  it('only the server scores; the receiver winning just takes the serve', () => {
    const m = new Match(1, 'english');
    expect(m.server).toBe(0);
    expect(m.pointWon(0)).toEqual({ gameWon: false, matchWon: false });
    expect(m.scores).toEqual([1, 0]);
    expect(m.pointWon(1)).toMatchObject({ handOut: true });
    expect(m.scores).toEqual([1, 0]);
    expect(m.server).toBe(1);
    m.pointWon(1);
    expect(m.scores).toEqual([1, 1]);
  });

  it('a game is to 9, no need to win by 2', () => {
    const m = new Match(1, 'english');
    play(m, [0, 0, 0, 0, 0, 0, 0, 0]);
    m.pointWon(1); // hand out
    play(m, [1, 1, 1, 1, 1, 1, 1]); // 8-7
    expect(m.scores).toEqual([8, 7]);
    m.pointWon(0); // hand out
    expect(m.pointWon(0)).toMatchObject({ gameWon: true, matchWon: true });
    expect(m.gameScores).toEqual([[9, 7]]);
  });

  it('at 8-all the game goes to 10', () => {
    const m = new Match(1, 'english');
    play(m, [0, 0, 0, 0, 0, 0, 0, 0]);
    m.pointWon(1);
    play(m, [1, 1, 1, 1, 1, 1, 1, 1]);
    expect(m.scores).toEqual([8, 8]);
    expect(m.pointsToWin).toBe(10);
    expect(m.pointWon(1).gameWon).toBe(false);
    expect(m.pointWon(1).gameWon).toBe(true);
  });
});

describe('match length', () => {
  it('best of 3: two games wins; scores reset between games and are kept', () => {
    const m = new Match(2);
    const eleven = Array(11).fill(0);
    expect(play(m, eleven).at(-1)).toEqual({ gameWon: true, matchWon: false });
    expect(m.scores).toEqual([0, 0]);
    expect(play(m, eleven).at(-1)).toEqual({ gameWon: true, matchWon: true });
    expect(m.games).toEqual([2, 0]);
    expect(m.gameScores).toEqual([[11, 0], [11, 0]]);
  });
});

describe('options', () => {
  it('falls back to defaults without storage', () => {
    expect(loadOptions()).toEqual(DEFAULT_OPTIONS);
  });

  it('cycles values; volume stops at the ends', () => {
    const vol = OPTION_ROWS.find((r) => r.key === 'volume')!;
    expect(cycle({ ...DEFAULT_OPTIONS, volume: 10 }, vol, 1).volume).toBe(10);
    expect(cycle({ ...DEFAULT_OPTIONS, volume: 0 }, vol, -1).volume).toBe(0);
    const scoring = OPTION_ROWS.find((r) => r.key === 'scoring')!;
    expect(cycle(DEFAULT_OPTIONS, scoring, 1).scoring).toBe('english');
    expect(cycle(cycle(DEFAULT_OPTIONS, scoring, 1), scoring, 1).scoring).toBe('par');
  });
});
