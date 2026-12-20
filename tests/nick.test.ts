import { describe, expect, it } from 'vitest';
import { BALL_RADIUS, Ball, physicsFor, type BallEvent } from '../src/game/ball';
import { BALL_TYPES } from '../src/game/ballTypes';
import { COURT } from '../src/game/court';
import { Referee } from '../src/game/referee';

const fly = (b: Ball, seconds: number) => {
  const events: BallEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 120) b.step(1 / 120, events);
  return events;
};

describe('the nick', () => {
  it('a ball landing in the join of side wall and floor dies: no bounce', () => {
    const b = new Ball(physicsFor(BALL_TYPES[2]));
    b.set(BALL_RADIUS + 0.004, 1.0, 6);
    const ev = fly(b, 0.8);
    const floor = ev.filter((e) => e.surface === 'floor');
    expect(floor[0].nick).toBe(true);
    expect(floor.filter((e) => e.nick)).toHaveLength(1);
    expect(b.y).toBeCloseTo(BALL_RADIUS, 3);
  });

  it('a ball meeting the side wall right at the floor is a nick too', () => {
    const b = new Ball(physicsFor(BALL_TYPES[2]));
    b.set(COURT.width - 0.12, 0.05, 6, 4, -0.5, 0);
    expect(fly(b, 0.3).some((e) => e.nick)).toBe(true);
  });

  it('a ball landing a little off the wall bounces normally', () => {
    const b = new Ball(physicsFor(BALL_TYPES[2]));
    b.set(0.15, 1.0, 6);
    const ev = fly(b, 1.5);
    expect(ev.some((e) => e.nick)).toBe(false);
    expect(ev.filter((e) => e.surface === 'floor').length).toBeGreaterThanOrEqual(2);
  });

  it('the referee gives the rally to the striker', () => {
    const r = new Referee();
    r.onStrike(1, false);
    r.onEvent({ surface: 'front', out: false, x: 1, y: 1, z: 0, speed: 8 });
    expect(r.onEvent({ surface: 'floor', out: false, x: 0.03, y: 0.02, z: 6, speed: 4, nick: true })).toEqual({ winner: 1, loser: 0, call: 'NICK' });
  });
});
