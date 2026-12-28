import { describe, expect, it } from 'vitest';
import { BarLife, COFFEE, PUMP, WINE, pourAt, type Seat } from '../src/render/barLife';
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
  const seen = (winner: 0 | 1, fan?: 0 | 1) => new Set(rolls.map((r) => reactionTo(winner, fan, r, true)));
  const share = (how: string, fan?: 0 | 1) => rolls.filter((r) => reactionTo(0, fan, r) === how).length / rolls.length;

  it('an ordinary point gets a raised glass, mostly, and hardly ever more', () => {
    expect(share('toast', 0)).toBeGreaterThan(0.6);
    expect(share('nothing', 1)).toBeGreaterThan(0.6);
    for (const fan of [0, 1, undefined] as const) expect(share('pump', fan) + share('cheer', fan) + share('wave', fan) + share('despair', fan)).toBeLessThan(0.03);
  });

  it('when a game is won, fans of the winner celebrate in different ways; fans of the loser never do', () => {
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

describe('the bar', () => {
  const seats: Seat[] = [
    { x: -3.4, z: 4.3, face: -1, drink: 'stout' },
    { x: -4.6, z: 6, face: 1, drink: 'stout', toBar: [{ x: -5.5, z: 4.4 }], toHere: [{ x: -4.2, z: 5.2 }] },
    { x: -2.9, z: 6, face: -1, drink: 'red', toBar: [{ x: -4.6, z: 4.4 }], toHere: [{ x: -2.2, z: 5.5 }] },
  ];

  it('drinks go down only by sipping, then people go up for more or have it brought over', () => {
    const bar = new BarLife(seats);
    const was = bar.drinkers.map((d) => ({ level: d.level, state: d.state }));
    const refills = seats.map(() => 0);
    const wentUp = new Set<number>();
    let delivered = 0;
    let pours = 0;
    let last = bar.barman.state;
    for (let t = 0; t < 600; t += 1 / 60) {
      bar.update(1 / 60);
      bar.drinkers.forEach((d, i) => {
        if (d.level < was[i].level) expect(d.state === 'drinking' || d.state === 'empty').toBe(true);
        if (d.level > was[i].level) {
          expect(was[i]).toMatchObject({ level: 0, state: 'waiting' });
          refills[i]++;
        }
        if (d.state === 'toBar') wentUp.add(i);
        if (d.state === 'drinking') expect([d.x, d.z]).toEqual([seats[i].x, seats[i].z]);
        was[i] = { level: d.level, state: d.state };
      });
      const now = bar.barman.state;
      if (now === 'pouring' && last !== 'pouring') pours++;
      if (now === 'handing' && last !== 'handing' && bar.barman.z > 3.8) delivered++;
      last = now;
    }
    expect(Math.min(...refills)).toBeGreaterThan(2);
    expect([...wentUp].sort()).toEqual([1, 2]);
    expect(delivered).toBeGreaterThan(2);
    expect(pours).toBeGreaterThanOrEqual(refills.reduce((a, b) => a + b));
  });

  it('a stout is half poured, left to settle, then topped up; other drinks go in one', () => {
    const run = (drink: 'stout' | 'red') => {
      const steps = [];
      for (let t = 0, p = pourAt(drink, 0); p; t += 1 / 60, p = pourAt(drink, t)) steps.push(p);
      return steps;
    };
    const stout = run('stout');
    const still = stout.filter((p) => !p.flowing);
    expect(still.length / 60).toBeGreaterThan(3);
    for (const p of still) expect(p.level).toBeCloseTo(0.55);
    // It clears as it stands, and only then gets the rest.
    expect(still[0].cloud).toBeGreaterThan(0.95);
    expect(still.at(-1)!.cloud).toBeLessThan(0.05);
    expect(stout.at(-1)).toMatchObject({ flowing: true });
    expect(stout.at(-1)!.level).toBeGreaterThan(0.95);
    expect(run('red').every((p) => p.flowing)).toBe(true);
  });

  it('stout comes from the tap, wine and coffee from their own places', () => {
    const bar = new BarLife([...seats, { x: -3.52, z: 8, face: 1, drink: 'cup', toBar: [{ x: -5, z: 4.4 }], toHere: [{ x: -4, z: 6 }] }]);
    const at: Record<string, Set<number>> = {};
    for (let t = 0; t < 600; t += 1 / 60) {
      bar.update(1 / 60);
      const p = bar.barman.pouring;
      if (p) (at[p.drink] ??= new Set()).add(bar.barman.x);
    }
    expect(at).toEqual({ stout: new Set([PUMP.x]), red: new Set([WINE.x]), cup: new Set([COFFEE.x]) });
  });

  it('nobody starts a sip while a point is being celebrated', () => {
    const bar = new BarLife(seats);
    bar.update(30, true);
    for (const d of bar.drinkers) expect(d.sip).toBe(0);
  });
});
