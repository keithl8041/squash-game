import { describe, expect, it } from 'vitest';
import { Camera } from '../src/engine/camera';
import { VIEW_H, VIEW_W } from '../src/engine/view';
import { Clubhouse, reactionTo } from '../src/render/clubhouse';
import { overGlass } from '../src/render/courtRenderer';
import { RasterContext, asCtx } from './tools/raster';

function club(): Clubhouse {
  const cam = new Camera();
  cam.fit(VIEW_W, VIEW_H, { top: 78, bottom: 14, side: 40 });
  return new Clubhouse(cam);
}

function shot(c: Clubhouse): Uint8Array {
  const r = new RasterContext(VIEW_W, VIEW_H, '#ff00ff', 1);
  c.draw(asCtx(r));
  return r.png();
}

describe('the club around the court', () => {
  it('a point sets it off, and it settles down again', () => {
    const c = club();
    expect(c.cheering).toBe(false);
    c.cheer();
    c.update(0.5);
    expect(c.cheering).toBe(true);
    c.update(3);
    expect(c.cheering).toBe(false);
  });

  it('there is life in it: the picture changes with time and with a cheer', () => {
    const a = club();
    const b = club();
    expect(shot(a)).toEqual(shot(b));
    a.update(0.5);
    b.cheer();
    b.update(0.5);
    const quiet = shot(a);
    expect(quiet).not.toEqual(shot(club()));
    expect(quiet).not.toEqual(shot(b));
  });

  it('only finite coordinates reach the canvas, over several minutes', () => {
    const c = club();
    const bad: unknown[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) =>
        k in t ? t[k as string] : (...args: unknown[]) => {
          if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) bad.push([k, args]);
          return { addColorStop() {} };
        },
      set: (t, k, v) => ((t[k as string] = v), true),
    });
    for (let t = 0; t < 300; t += 0.37) {
      c.update(0.37);
      if (Math.floor(t) % 20 === 0) c.cheer();
      c.draw(ctx as unknown as CanvasRenderingContext2D);
    }
    expect(bad).toEqual([]);
  });
});

describe('the glass side walls', () => {
  const cam = new Camera();
  cam.fit(VIEW_W, VIEW_H, { top: 24, bottom: 8, side: 40 });

  it('knows when the ball is in front of the glass, so it can be made to stand out', () => {
    expect(overGlass(cam, 0.1, 1.5, 4)).toBe(true);
    expect(overGlass(cam, 6.3, 1.5, 4)).toBe(true);
    // Mid-court, against the front wall or the floor.
    expect(overGlass(cam, 3.2, 1.5, 4)).toBe(false);
    expect(overGlass(cam, 2, 0.05, 6)).toBe(false);
    expect(overGlass(cam, 1, 2, 0.1)).toBe(false);
  });
});

describe('a partisan crowd', () => {
  const rolls = Array.from({ length: 200 }, (_, i) => (i + 0.5) / 200);
  const seen = (winner: 0 | 1, fan?: 0 | 1) => new Set(rolls.map((r) => reactionTo(winner, fan, r)));

  it('fans of the winner celebrate in different ways; fans of the loser never do', () => {
    for (const w of [0, 1] as const) {
      for (const how of ['pump', 'cheer', 'wave', 'clap'] as const) expect(seen(w, w)).toContain(how);
      const sad = seen(w, (1 - w) as 0 | 1);
      expect(sad).toContain('nothing');
      expect(sad).toContain('despair');
      for (const how of ['pump', 'cheer', 'wave'] as const) expect(sad).not.toContain(how);
    }
  });

  it('it matters who won, and no two points look the same', () => {
    const after = (points: (0 | 1)[]) => {
      const c = club();
      for (const w of points) c.cheer(w);
      c.update(0.9);
      return shot(c);
    };
    expect(after([0])).not.toEqual(after([1]));
    expect(after([0])).not.toEqual(after([1, 0]));
  });
});
