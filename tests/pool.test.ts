import { describe, expect, it } from 'vitest';
import { BALL_R, POOL, PoolBalls, PoolGame, chooseShot, standFor, wayRound } from '../src/render/pool';

const onlyBalls = (at: Record<number, [number, number]>) => {
  const t = new PoolBalls();
  for (const [n, [x, z]] of Object.entries(at)) Object.assign(t.balls[Number(n)], { x, z, down: false });
  return t;
};
const EDGE = { x: POOL.halfW + POOL.rail + 0.32, z: POOL.halfD + POOL.rail + 0.32 };

describe('the balls', () => {
  it('a break scatters the pack, everything stays on the table, and it all stops', () => {
    const t = new PoolBalls();
    t.rack();
    const was = t.balls.map((b) => ({ ...b }));
    Object.assign(t.balls[0], { vx: 4.6, vz: 0.05 });
    let time = 0;
    for (; t.moving && time < 30; time += 1 / 60) {
      t.update(1 / 60);
      for (const b of t.balls) if (!b.down) expect(Math.abs(b.x) <= POOL.halfW && Math.abs(b.z) <= POOL.halfD).toBe(true);
    }
    expect(time).toBeLessThan(15);
    expect(t.balls.filter((b, i) => b.down || Math.hypot(b.x - was[i].x, b.z - was[i].z) > 0.05).length).toBeGreaterThan(8);
    const up = t.balls.filter((b) => !b.down);
    for (const a of up) for (const b of up) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(BALL_R * 1.9);
  });

  it('a well-judged shot goes in, and a blocked one is not tried', () => {
    const t = onlyBalls({ 0: [-0.2, 0], 1: [0.4, 0.2] });
    const s = chooseShot(t, [1]);
    Object.assign(t.balls[0], { vx: s.dx * s.speed, vz: s.dz * s.speed });
    while (t.moving) t.update(1 / 60);
    expect(t.potted).toContain(1);
    const blocked = onlyBalls({ 0: [-0.5, 0], 1: [0.5, 0], 9: [0, 0] });
    expect(blocked.clear(blocked.balls[0], blocked.balls[1], [0, 1])).toBe(false);
  });
});

describe('getting round the table', () => {
  it('stands behind the cue ball, off the table', () => {
    for (let a = 0; a < 6.28; a += 0.3) {
      const cue = { x: 0.3, z: -0.2 };
      const at = standFor(cue, Math.cos(a), Math.sin(a));
      expect(Math.max(Math.abs(at.x) - EDGE.x, Math.abs(at.z) - EDGE.z)).toBeCloseTo(0, 5);
      expect((cue.x - at.x) * Math.cos(a) + (cue.z - at.z) * Math.sin(a)).toBeGreaterThan(0);
    }
  });

  it('goes round by the corners, the shorter way', () => {
    expect(wayRound({ x: -0.5, z: -EDGE.z }, { x: 0.5, z: -EDGE.z })).toHaveLength(1);
    expect(wayRound({ x: 0.9, z: -EDGE.z }, { x: 0.9, z: EDGE.z })).toEqual([{ x: EDGE.x, z: -EDGE.z }, { x: EDGE.x, z: EDGE.z }, { x: 0.9, z: EDGE.z }]);
  });
});

describe('a night of it', () => {
  it('opens with the balls in a triangle and a proper break', () => {
    const g = new PoolGame();
    const at = () => g.table.balls.map((b) => [b.x, b.z]);
    const rack = at();
    expect(g.table.balls.every((b) => !b.down)).toBe(true);
    let t = 0;
    for (; g.shots === 0; t += 0.05) {
      expect(at()).toEqual(rack);
      g.update(0.05, false);
    }
    expect(t).toBeLessThan(12);
    while (g.table.moving) g.update(0.05, false);
    expect(g.table.balls.filter((b, i) => b.down || Math.hypot(b.x - rack[i][0], b.z - rack[i][1]) > 0.05).length).toBeGreaterThan(8);
  });

  it('games get finished, both win some, glasses are emptied and refilled, and nobody walks through the table or each other', () => {
    const g = new PoolGame();
    let drinks = 0;
    let quiet = 0;
    let shots = g.shots;
    const waiting: { p: (typeof g.players)[number]; t: number }[] = [];
    for (let t = 0; t < 3600; t += 0.05) {
      for (const p of g.update(0.05, false)) waiting.push({ p, t: 8 });
      for (const w of waiting) if ((w.t -= 0.05) <= 0 && w.t > -0.05) (drinks++, w.p.take());
      quiet = g.shots === shots ? quiet + 0.05 : 0;
      shots = g.shots;
      if (quiet > 100) throw new Error(`stuck: ${g.state}`);
      const all = [...g.players, ...g.leavers];
      // Off the left of the picture they can be where they like.
      for (const a of all) for (const b of all) if (a !== b && a.x > -9 && b.x > -9 && Math.hypot(a.x - b.x, a.z - b.z) < 0.45) throw new Error(`through each other: ${g.state} ${a.errand} ${b.errand} at ${t}`);
      for (const p of all) {
        const [x, z] = [Math.abs(p.x - POOL.x), Math.abs(p.z - POOL.z)];
        // Room for their width too.
        if (x < POOL.halfW + POOL.rail + 0.25 && z < POOL.halfD + POOL.rail + 0.25) throw new Error('on the table');
        if (!(p.level >= 0 && p.level <= 1)) throw new Error('glass');
      }
    }
    expect(g.won[0]).toBeGreaterThan(1);
    expect(g.won[1]).toBeGreaterThan(1);
    expect(drinks).toBeGreaterThan(10);
  });

  it('when a game is over another couple come and pay, and only then are there balls to rack', () => {
    const g = new PoolGame();
    const until = (state: string) => {
      for (let t = 0; g.state !== state; t += 0.05) {
        // Nobody serving here, so drinks come straight away.
        for (const p of g.update(0.05, false)) p.take();
        if (t > 1500) throw new Error(`never ${state}: ${g.state}`);
      }
    };
    const first = g.players;
    until('over');
    expect(g.players).toBe(first);
    until('changing');
    const next = g.players;
    expect(next.map((p) => p.who)).not.toEqual(first.map((p) => p.who));
    expect(g.leavers).toEqual(first);
    until('paying');
    // Every ball is in the table until the coin's in.
    expect([...g.tray].sort((a, b) => a - b)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    expect(g.coins).toBe(0);
    expect(g.shooter.cue).toBe(false);
    expect(g.leavers).toHaveLength(0);
    const payer = g.shooter;
    until('racking');
    expect(g.coins).toBe(1);
    expect(g.tray).toHaveLength(0);
    until('walking');
    // Whoever didn't pay breaks.
    expect(g.shooter).not.toBe(payer);
    expect(g.table.balls.every((b) => !b.down)).toBe(true);
    expect(g.players).toBe(next);
  });

  it('nobody starts a shot while a point is being celebrated, but one under way is finished', () => {
    const g = new PoolGame();
    while (g.state !== 'down') g.update(0.05, false);
    const n = g.shots;
    g.update(60, true);
    expect(g.shots).toBe(n + 1);
  });
});
