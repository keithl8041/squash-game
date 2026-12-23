import { describe, expect, it } from 'vitest';
import { Camera } from '../src/engine/camera';
import { COURT } from '../src/game/court';
import { LADDER } from '../src/game/ladder';
import { Head } from '../src/render/head';
import { MEMBERS, lookFor, newOpponents } from '../src/render/looks';
import { CourtWear, cleanCourt } from '../src/render/wear';

describe('player looks', () => {
  it('every ladder opponent is somebody in particular', () => {
    const looks = LADDER.map((r) => lookFor(r.short, 1));
    expect(new Set(looks).size).toBe(LADDER.length);
    LADDER.forEach((r, i) => expect(lookFor(r.short, 1)).toBe(looks[i]));
    expect(looks).not.toContain(lookFor('PLAYER 2', 1));
  });

  it('two CPUs never look the same, and new ones turn up each match', () => {
    for (let i = 0; i < MEMBERS.length; i++) {
      const was = lookFor('CPU', 1);
      expect(lookFor('CPU', 0)).not.toBe(was);
      newOpponents();
      expect(lookFor('CPU', 1)).not.toBe(was);
    }
  });

  it('player 1 wears a Christmas hat in December, and only then', () => {
    const on = (id: number, day: string) => lookFor(`PLAYER ${id + 1}`, id, new Date(`${day}T12:00:00`)).santa ?? false;
    expect(on(0, '2026-12-31')).toBe(true);
    expect(on(1, '2026-12-31')).toBe(false);
    expect(on(0, '2027-01-01')).toBe(false);
    // One of the two CPUs on the title screen joins in.
    const xmas = new Date('2026-12-25T12:00:00');
    expect(lookFor('CPU', 0, xmas).santa).toBe(true);
    expect(lookFor('CPU', 1, xmas).santa).toBeUndefined();
  });

  it('a face shows from the front and not from behind', () => {
    const P = (v: readonly number[]) => ({ x: v[0] * 100, y: -v[1] * 100, scale: 100, depth: 10 - v[2] });
    const face = (toUs: 1 | -1) => {
      const head = new Head(P, [0, 1.6, 0], [0, 0, toUs], MEMBERS[0]);
      return head.cap(head.dir(0, 0), 0.5).length;
    };
    expect(face(1)).toBeGreaterThan(2);
    expect(face(-1)).toBe(0);
  });
});

describe('sweat by a wall', () => {
  it('stays on the floor', () => {
    const cam = new Camera();
    const spots: { x: number; z: number }[] = [];
    cam.project = (x, _y, z) => (spots.push({ x, z }), { x, y: z, scale: 1, depth: 1 });
    const ctx = new Proxy({}, { get: () => () => {}, set: () => true }) as CanvasRenderingContext2D;
    const wear = new CourtWear(cam);
    cleanCourt();
    wear.sweat(0.05, 0.1, -1, 0);
    wear.sweat(COURT.width - 0.05, COURT.length - 0.05, 0.6, 0.8);
    wear.drawFloor(ctx);
    cleanCourt();
    expect(spots.length).toBeGreaterThan(100);
    for (const s of spots) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThanOrEqual(COURT.width);
      expect(s.z).toBeGreaterThanOrEqual(0);
      expect(s.z).toBeLessThanOrEqual(COURT.length);
    }
  });
});
