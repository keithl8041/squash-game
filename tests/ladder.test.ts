import { afterEach, describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { Ball, physicsFor } from '../src/game/ball';
import { BALL_TYPES } from '../src/game/ballTypes';
import { chooseCpuServe, chooseCpuShot } from '../src/game/cpu';
import { LADDER, isUnlocked, loadProgress, recordWin, rungSkill, saveWin } from '../src/game/ladder';
import { Player } from '../src/game/player';

afterEach(() => vi.unstubAllGlobals());

describe('club ladder', () => {
  it('wins are kept in the browser, and only a new one counts as an unlock', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(loadProgress().beaten).toBe(0);
    expect(saveWin(0)).toBe(true);
    expect(saveWin(1)).toBe(true);
    expect(saveWin(0)).toBe(false);
    expect(loadProgress().beaten).toBe(2);
  });

  it('climbs through every ball level, easiest first', () => {
    const balls = LADDER.map((r) => r.ballIndex);
    expect(balls).toEqual([...balls].sort((a, b) => a - b));
    expect(new Set(balls).size).toBe(BALL_TYPES.length);
  });

  it('only the first rung is open at the start', () => {
    const p = { beaten: 0 };
    expect(isUnlocked(p, 0)).toBe(true);
    expect(isUnlocked(p, 1)).toBe(false);
  });

  it('beating a rung unlocks the next; replaying a lower one changes nothing', () => {
    let p = recordWin({ beaten: 0 }, 0);
    expect(isUnlocked(p, 1)).toBe(true);
    p = recordWin(p, 1);
    expect(p.beaten).toBe(2);
    expect(recordWin(p, 0).beaten).toBe(2);
    expect(recordWin({ beaten: 0 }, LADDER.length - 1).beaten).toBe(LADDER.length);
  });

  it('rung skill applies its tweaks to the ball level and keeps 0..1 skills in range', () => {
    const champ = LADDER[LADDER.length - 1];
    const s = rungSkill(champ);
    const base = BALL_TYPES[champ.ballIndex].cpu;
    expect(s.reaction).toBeLessThan(base.reaction);
    expect(s.read).toBeLessThanOrEqual(1);
    for (const r of LADDER) for (const v of Object.values(rungSkill(r))) expect(Number.isFinite(v)).toBe(true);
  });

  it('sharp CPUs go for kills; beginners hardly ever do', () => {
    const self = new Player(1, 'C', '#f00');
    const opp = new Player(0, 'H', '#00f');
    self.place(3.2, 5.0);
    opp.place(3.2, 5.8);
    const ball = new Ball(physicsFor(BALL_TYPES[1]));
    ball.set(3.6, 0.8, 5.0);
    const kills = (level: number) => {
      const rng = mulberry32(5);
      let n = 0;
      for (let i = 0; i < 2000; i++) if (/kill/i.test(chooseCpuShot(self, opp, ball, BALL_TYPES[level].cpu, rng))) n++;
      return n;
    };
    expect(kills(0)).toBeLessThan(30);
    expect(kills(3)).toBeGreaterThan(200);
  });

  it('styles change how the CPU plays', () => {
    const self = new Player(1, 'C', '#f00');
    const opp = new Player(0, 'H', '#00f');
    self.place(3.2, 5.0);
    opp.place(3.2, 5.8);
    const ball = new Ball(physicsFor(BALL_TYPES[1]));
    ball.set(3.6, 0.8, 5.0);
    const count = (style: (typeof LADDER)[number]['style'], kind: string) => {
      const rng = mulberry32(5);
      let n = 0;
      for (let i = 0; i < 2000; i++) if (chooseCpuShot(self, opp, ball, BALL_TYPES[1].cpu, rng, style) === kind) n++;
      return n;
    };
    const boaster = LADDER.find((r) => r.name === 'The Boaster')!;
    const lobber = LADDER.find((r) => r.name === 'The Lobber')!;
    expect(count(boaster.style, 'boast')).toBeGreaterThan(count(undefined, 'boast') * 2);
    expect(count(lobber.style, 'lob')).toBeGreaterThan(count(undefined, 'lob') * 2);

    const rng = mulberry32(9);
    let lobServes = 0;
    for (let i = 0; i < 1000; i++) if (chooseCpuServe(rungSkill(lobber), rng, lobber.style) === 'lobServe') lobServes++;
    expect(lobServes).toBeGreaterThan(800);
  });
});
