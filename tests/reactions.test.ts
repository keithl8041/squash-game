import { describe, expect, it } from 'vitest';
import { LONG_RALLY, mix, reactions, type PointEnd } from '../src/game/reactions';
import { Match } from '../src/game/match';

const point = (p: Partial<PointEnd> = {}): PointEnd => ({ call: 'NOT UP', winner: 0, loser: 1, gameWon: false, matchWon: false, shots: 5, saved: false, ...p });
const MID: [number, number] = [0.6, 0.6];

describe('reactions fit the moment', () => {
  it('most routine points pass without one', () => {
    let quiet = 0;
    for (let i = 0; i < 500; i++) if (reactions(point(), [mix(0, i), mix(1, i)]).every((r) => r === null)) quiet++;
    expect(quiet / 500).toBeGreaterThan(0.5);
    expect(quiet / 500).toBeLessThan(0.65);
  });

  it.each(['TIN', 'OUT', 'DOWN', 'FAULT', 'FOOT FAULT'] as const)('%s: the loser blames their strings', (call) => {
    expect(reactions(point({ call }), MID)).toEqual([null, 'strings']);
  });

  it('long rallies, nicks and saved game balls get a fist', () => {
    for (const e of [{ shots: LONG_RALLY }, { call: 'NICK' as const }, { saved: true }]) expect(reactions(point(e), MID)).toEqual(['fist', 'headDown']);
    expect(reactions(point({ call: 'NICK' }), [0.2, 0.2])[1]).toBe('applaud');
  });

  it('a stroke or no let against you: arms out to the referee', () => {
    for (const call of ['STROKE', 'NO LET'] as const) expect(reactions(point({ call, winner: 1, loser: 0 }), MID)).toEqual(['argue', null]);
  });

  it('a let: at most a shrug from the player held up', () => {
    expect(reactions(point({ call: 'LET' }), [0.2, 0.2])).toEqual(['shrug', null]);
    expect(reactions(point({ call: 'LET' }), [0.8, 0.2])).toEqual([null, null]);
  });

  it('winning a game, then the match', () => {
    expect(reactions(point({ gameWon: true }), MID)).toEqual(['bigFist', 'slump']);
    expect(reactions(point({ gameWon: true, matchWon: true }), MID)).toEqual(['armsUp', 'despair']);
  });

  it('knows a game ball', () => {
    const m = new Match(1, 'par');
    m.scores = [10, 9];
    expect([m.gameBall(0), m.gameBall(1)]).toEqual([true, false]);
    m.scores = [10, 10];
    expect([m.gameBall(0), m.gameBall(1)]).toEqual([false, false]);
    const e = new Match(1, 'english');
    e.scores = [8, 8];
    e.server = 1;
    expect([e.gameBall(0), e.gameBall(1)]).toEqual([false, true]);
  });
});
