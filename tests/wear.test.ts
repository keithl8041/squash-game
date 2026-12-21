import { beforeEach, describe, expect, it } from 'vitest';
import { Camera } from '../src/engine/camera';
import type { BallEvent } from '../src/game/ball';
import { CourtWear, cleanCourt, courtWear } from '../src/render/wear';

const hit = (surface: BallEvent['surface'], speed: number, out = false): BallEvent => ({ surface, out, x: 3, y: 1.5, z: 0, speed });

describe('court wear', () => {
  beforeEach(() => cleanCourt());

  it('hard hits on the walls leave rubber; soft ones, the floor, the glass and outs do not', () => {
    const w = new CourtWear(new Camera());
    w.hit(hit('front', 4));
    w.hit(hit('floor', 20));
    w.hit(hit('back', 20));
    w.hit(hit('front', 20, true));
    expect(courtWear().marks).toBe(0);
    w.hit(hit('front', 20));
    w.hit(hit('left', 9));
    expect(courtWear().marks).toBe(2);
  });

  it('builds up over the session, keeping the most recent marks once the court is very worn', () => {
    const w = new CourtWear(new Camera());
    for (let i = 0; i < 2000; i++) w.hit(hit('front', 15));
    const n = courtWear().marks;
    expect(n).toBeGreaterThan(1000);
    expect(n).toBeLessThanOrEqual(1600);
    // A new scene sees the same court.
    new CourtWear(new Camera()).hit(hit('front', 15));
    expect(courtWear().marks).toBe(n + 1);
  });

  it('a session starts on a lived-in court', () => {
    cleanCourt(true);
    expect(courtWear().marks).toBeGreaterThan(50);
  });

  it('sweat from a dive dries off', () => {
    const w = new CourtWear(new Camera());
    w.sweat(2, 6, 1, 0);
    w.update(30);
    expect(courtWear().sweat).toBe(1);
    w.update(30);
    expect(courtWear().sweat).toBe(0);
  });
});
