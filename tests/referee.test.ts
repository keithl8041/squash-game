import { describe, expect, it } from 'vitest';
import type { BallEvent, Surface } from '../src/game/ball';
import { Match } from '../src/game/match';
import { Referee } from '../src/game/referee';

const ev = (surface: Surface, y = 1, out = false): BallEvent => ({ surface, out, x: 1, y, z: 0, speed: 5 });

describe('referee', () => {
  it('tin loses the rally for the striker', () => {
    const r = new Referee();
    r.onStrike(0, false);
    expect(r.onEvent(ev('tin', 0.3))).toEqual({ winner: 1, loser: 0, call: 'TIN' });
  });

  it('floor before front wall is DOWN', () => {
    const r = new Referee();
    r.onStrike(1, false);
    expect(r.onEvent(ev('floor', 0))?.call).toBe('DOWN');
    expect(r.result?.winner).toBe(0);
  });

  it('out above the line', () => {
    const r = new Referee();
    r.onStrike(0, false);
    expect(r.onEvent(ev('front', 4.8, true))?.call).toBe('OUT');
  });

  it('out on a side wall after the front wall', () => {
    const r = new Referee();
    r.onStrike(0, false);
    expect(r.onEvent(ev('front'))).toBeNull();
    expect(r.onEvent(ev('right', 4, true))?.loser).toBe(0);
  });

  it('side wall before front wall is fine (boast)', () => {
    const r = new Referee();
    r.onStrike(0, false);
    expect(r.onEvent(ev('left'))).toBeNull();
    expect(r.onEvent(ev('front'))).toBeNull();
    expect(r.phase).toBe('live');
  });

  it('second bounce is NOT UP against the receiver', () => {
    const r = new Referee();
    r.onStrike(0, false);
    r.onEvent(ev('front'));
    expect(r.canHit(1)).toBe(true);
    expect(r.canHit(0)).toBe(false);
    expect(r.onEvent(ev('floor', 0))).toBeNull();
    expect(r.canHit(1)).toBe(true);
    expect(r.onEvent(ev('floor', 0))).toEqual({ winner: 0, loser: 1, call: 'NOT UP' });
  });

  it('cannot hit before the ball reaches the front wall', () => {
    const r = new Referee();
    r.onStrike(0, false);
    expect(r.canHit(1)).toBe(false);
    expect(r.awaiting(1)).toBe(true);
  });

  it('serve below the service line is a FAULT', () => {
    const r = new Referee();
    r.onStrike(0, true);
    expect(r.onEvent(ev('front', 1.5))?.call).toBe('FAULT');
    const r2 = new Referee();
    r2.onStrike(0, true);
    expect(r2.onEvent(ev('front', 2.2))).toBeNull();
  });

  it('a new strike resets the bounce count', () => {
    const r = new Referee();
    r.onStrike(0, false);
    r.onEvent(ev('front'));
    r.onEvent(ev('floor', 0));
    r.onStrike(1, false);
    r.onEvent(ev('front'));
    expect(r.onEvent(ev('floor', 0))).toBeNull();
  });
});

describe('match scoring', () => {
  it('server who wins keeps serve and switches box', () => {
    const m = new Match();
    m.pointWon(0);
    expect(m.server).toBe(0);
    expect(m.box[0]).toBe('L');
    m.pointWon(0);
    expect(m.box[0]).toBe('R');
  });

  it('receiver who wins takes serve from the right box', () => {
    const m = new Match();
    m.pointWon(0);
    m.pointWon(1);
    expect(m.server).toBe(1);
    expect(m.box[1]).toBe('R');
  });

  it('game to 11, win by 2', () => {
    const m = new Match();
    for (let i = 0; i < 10; i++) {
      m.pointWon(0);
      m.pointWon(1);
    }
    expect(m.pointWon(0).matchWon).toBe(false); // 11-10
    expect(m.pointWon(1).matchWon).toBe(false); // 11-11
    m.pointWon(1);
    expect(m.pointWon(1).matchWon).toBe(true); // 11-13
    expect(m.winner).toBe(1);
  });

  it('11-0 wins outright', () => {
    const m = new Match();
    let out = { gameWon: false, matchWon: false };
    for (let i = 0; i < 11; i++) out = m.pointWon(0);
    expect(out.matchWon).toBe(true);
  });
});
