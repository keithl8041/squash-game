import { describe, expect, it } from 'vitest';
import { Camera } from '../src/engine/camera';
import { mulberry32 } from '../src/engine/math';
import { Ball, physicsFor, type BallEvent } from '../src/game/ball';
import { BALL_TYPES } from '../src/game/ballTypes';
import { COURT } from '../src/game/court';

describe('camera', () => {
  const cam = new Camera();
  cam.fit(1280, 720, { top: 78, bottom: 14, side: 40 });

  it('nearer points (bigger z) are drawn bigger and lower', () => {
    const front = cam.project(3.2, 0, 1);
    const back = cam.project(3.2, 0, 9);
    expect(back.scale).toBeGreaterThan(front.scale);
    expect(back.y).toBeGreaterThan(front.y);
  });

  it('fits everything in play inside the view', () => {
    const corners = [
      cam.project(0, 0, 9.5),
      cam.project(COURT.width, 0, 9.5),
      cam.project(0, COURT.frontOut, 0),
      cam.project(COURT.width, COURT.frontOut, 0),
    ];
    for (const p of corners) {
      expect(p.x).toBeGreaterThanOrEqual(39);
      expect(p.x).toBeLessThanOrEqual(1241);
      expect(p.y).toBeGreaterThanOrEqual(77);
      expect(p.y).toBeLessThanOrEqual(707);
    }
  });
});

describe('ball physics', () => {
  function dropBounce(typeIndex: number): number {
    const b = new Ball(physicsFor(BALL_TYPES[typeIndex]));
    b.set(3, 1.5, 5);
    let peak = 0;
    let bounced = false;
    for (let i = 0; i < 600; i++) {
      const evs: BallEvent[] = [];
      b.step(1 / 120, evs);
      if (evs.some((e) => e.surface === 'floor')) {
        if (bounced) break;
        bounced = true;
      }
      if (bounced) peak = Math.max(peak, b.y);
    }
    return peak;
  }

  it('bouncier balls bounce higher (blue > red > yellow > double)', () => {
    const peaks = BALL_TYPES.map((_, i) => dropBounce(i));
    for (let i = 1; i < peaks.length; i++) expect(peaks[i]).toBeLessThan(peaks[i - 1]);
  });

  it('the back wall takes more out of a hard hit; the front wall always gives back the same', () => {
    const kept = (from: number, dir: number, speed: number) => {
      const b = new Ball(physicsFor(BALL_TYPES[2]));
      b.set(3, 1.5, from, 0, 0, dir * speed);
      for (let i = 0; i < 30 && Math.sign(b.vz) === dir; i++) b.step(1 / 120, null);
      expect(Math.sign(b.vz)).toBe(-dir);
      return Math.abs(b.vz) / speed;
    };
    const back = [2, 8, 14].map((v) => kept(COURT.length - 0.1, 1, v));
    // Within a little: the air takes some on the way.
    expect(back[0]).toBeCloseTo(0.6, 1);
    expect(back[1]).toBeLessThan(back[0]);
    expect(back[2]).toBeLessThan(back[1]);
    expect(back[2]).toBeCloseTo(0.4, 1);
    for (const v of [2, 8, 14]) expect(kept(0.1, -1, v)).toBeCloseTo(0.72, 1);
  });

  it('the air slows the ball a little, and a floor bounce takes a fifth of its speed along the floor', () => {
    const b = new Ball(physicsFor(BALL_TYPES[2]));
    b.set(3, 2, 1, 0, 0, 8);
    for (let i = 0; i < 60; i++) b.step(1 / 120, null);
    expect(b.vz / 8).toBeGreaterThan(0.9);
    expect(b.vz / 8).toBeLessThan(0.95);
    const evs: BallEvent[] = [];
    let before = b.vz;
    while (!evs.length) {
      before = b.vz;
      b.step(1 / 120, evs);
    }
    expect(evs[0].surface).toBe('floor');
    expect(b.vz / before).toBeCloseTo(0.8, 2);
  });

  it('tin hits are reported as tin, not front', () => {
    const b = new Ball(physicsFor(BALL_TYPES[2]));
    b.set(3, 0.3, 1, 0, 0, -10);
    const evs: BallEvent[] = [];
    for (let i = 0; i < 30; i++) b.step(1 / 120, evs);
    expect(evs.find((e) => e.surface === 'tin')).toBeDefined();
    expect(evs.find((e) => e.surface === 'front')).toBeUndefined();
  });

  it('flags out above the side-wall line', () => {
    const b = new Ball(physicsFor(BALL_TYPES[2]));
    b.set(0.5, 4.4, 8, -10, 0, 0);
    const evs: BallEvent[] = [];
    for (let i = 0; i < 20; i++) b.step(1 / 120, evs);
    expect(evs.find((e) => e.surface === 'left')?.out).toBe(true);
  });

  it('a ball that stops bouncing still reports a final floor touch', () => {
    const b = new Ball(physicsFor(BALL_TYPES[3]));
    b.set(3, 0.5, 5);
    let floors = 0;
    for (let i = 0; i < 1200; i++) {
      const evs: BallEvent[] = [];
      b.step(1 / 120, evs);
      floors += evs.filter((e) => e.surface === 'floor').length;
    }
    expect(floors).toBeGreaterThanOrEqual(2);
    expect(b.rolling).toBe(true);
  });
});

describe('rng', () => {
  it('is deterministic for a seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 5; i++) expect(a()).toBe(b());
  });
});
