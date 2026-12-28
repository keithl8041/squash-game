import { describe, expect, it } from 'vitest';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { mulberry32 } from '../src/engine/math';
import { MatchScene } from '../src/scenes/match';
import type { GameMode } from '../src/scenes/scene';
import { WARM_UP, WarmUpMode } from '../src/scenes/warmUpMode';
import { app, stubContext } from './tools/sceneKit';

const DT = 1 / 120;

/** A match that opens with a warm-up. `good`: a tidy player in your place, else you stand still. */
function open(ball: number, good = true, mode: GameMode = '1p', extra = {}) {
  const a = app(mode, { ballIndex: ball, ...extra }, { warmUp: true });
  a.seed = 21 + ball;
  const s = new MatchScene(a);
  const own = s.controllers[0];
  if (good) {
    s.sim.players[0].timed = false;
    s.controllers[0] = new CpuControl(s.sim, 0, { ...BALL_TYPES[3].cpu, aimError: 1, shotSense: 0, disguise: 0 }, mulberry32(4), { shots: { boast: 0, drop: 0, crossDrop: 0, kill: 0, crossKill: 0 } });
  }
  const stage = () => {
    const m = (s as unknown as { mode: unknown }).mode;
    return m instanceof WarmUpMode ? m.stage : 'match';
  };
  const step = () => {
    s.update(DT);
    a.input.endStep();
  };
  return { a, s, own, stage, step };
}

describe('the warm-up', () => {
  it.each([0, 1, 2, 3])('ball %i: they hit to themselves and across, swap sides, and the ball warms', (ball) => {
    const { s, stage, step } = open(ball);
    const { sim } = s;
    const hits: { by: number; last: number; left: boolean; half: number }[] = [];
    let [t, closest, jump] = [0, 9, 0];
    let prev = sim.players.map((p) => [p.x, p.z]);
    const seen = sim.step.bind(sim);
    let last = -1;
    sim.step = (dt, all) => {
      const evs = seen(dt, all);
      for (const e of evs) if (e.type === 'strike') {
        hits.push({ by: e.player, last, left: e.x < 3.2, half: t < WARM_UP / 2 ? 0 : 1 });
        last = e.player;
      } else if (e.type === 'rallyEnd') last = -1;
      return evs;
    };
    const cold = sim.warmth;
    for (; stage() === 'hit' && t < 70; t += DT) {
      step();
      const [p, q] = sim.players;
      closest = Math.min(closest, Math.hypot(p.x - q.x, p.z - q.z));
      sim.players.forEach((b, i) => (jump = Math.max(jump, Math.hypot(b.x - prev[i][0], b.z - prev[i][1]))));
      prev = sim.players.map((b) => [b.x, b.z]);
    }
    expect(t).toBeGreaterThan(WARM_UP - 1);
    expect(t).toBeLessThan(WARM_UP + 8);
    expect(sim.warmth).toBeGreaterThan(cold + 0.4);
    // Each of them has had it back from themselves, and sent it over.
    for (const i of [0, 1]) {
      expect(hits.some((h) => h.by === i && h.last === i)).toBe(true);
      expect(hits.some((h) => h.by === i && h.last === 1 - i)).toBe(true);
    }
    // Player 1 on the left, then on the right.
    const mine = (half: number) => hits.filter((h) => h.by === 0 && h.half === half);
    expect(mine(0).filter((h) => h.left).length).toBeGreaterThan(mine(0).length * 0.8);
    expect(mine(1).filter((h) => !h.left).length).toBeGreaterThan(mine(1).length * 0.6);
    expect(closest).toBeGreaterThan(0.5);
    expect(jump).toBeLessThan(0.12);
  });

  it('standing still, the balls keep coming', () => {
    const { s, stage, step } = open(1, false);
    let [fed, was] = [0, 'point'];
    for (let t = 0; t < 70 && stage() === 'hit'; t += DT) {
      step();
      if (s.sim.state === 'rally' && was !== 'rally') fed++;
      was = s.sim.state;
    }
    expect(fed).toBeGreaterThan(5);
  });

  it.each(['ArrowUp', 'ArrowDown', ''])('then the racquet spin (%s), and whoever wins it serves, from love-all', (key) => {
    const servers = new Set<number>();
    for (let seed = 1; seed < 9; seed++) {
      const { a, s, stage, step } = open(1);
      s.sim.rng.setState(seed * 7919);
      const { sim } = s;
      const mode = (s as unknown as { mode: { t: number } }).mode;
      mode.t = WARM_UP - 1;
      const stages: string[] = [];
      let jump = 0;
      let prev = sim.players.map((p) => [p.x, p.z]);
      for (let t = 0; t < 60 && !(stage() === 'match' && sim.state === 'serve'); t += DT) {
        if (stage() === 'call' && key) a.tap(key);
        step();
        if (stages[stages.length - 1] !== stage()) stages.push(stage());
        sim.players.forEach((b, i) => (jump = Math.max(jump, Math.hypot(b.x - prev[i][0], b.z - prev[i][1]))));
        prev = sim.players.map((b) => [b.x, b.z]);
      }
      expect(stages).toEqual(['hit', 'meet', 'call', 'spin', 'result', 'match']);
      expect(sim.state).toBe('serve');
      expect(sim.practice || sim.partner || sim.open !== null).toBe(false);
      expect(sim.match.scores).toEqual([0, 0]);
      expect(sim.players.map((p) => p.stats.shots)).toEqual([0, 0]);
      // Nobody's whisked to their marks.
      expect(jump).toBeLessThan(0.12);
      servers.add(sim.match.server);
    }
    expect([...servers].sort()).toEqual([0, 1]);
  });

  it('on a gamepad every shot button just hits, Start only pauses, and Back skips', () => {
    const { a, s, stage, step } = open(1, false);
    const press = (...on: number[]) => {
      for (const down of [on, []]) {
        a.input.pollPads([{ buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i) })), axes: [0, 0] }]);
        step();
      }
    };
    const paused = () => (s as unknown as { paused: boolean }).paused;
    for (const shot of [0, 1, 2, 3, 4, 5]) press(shot);
    press(0, 1);
    expect(stage()).toBe('hit');
    press(9);
    expect(paused()).toBe(true);
    press(9);
    expect(paused()).toBe(false);
    expect(stage()).toBe('hit');
    press(8);
    expect(stage()).toBe('match');
  });

  it('ENTER skips to the match from any moment, and it plays on', () => {
    for (let at = 0; at < 14; at += 0.7) {
      const x = open(2);
      for (let t = 0; t < at; t += DT) x.step();
      const warmth = x.s.sim.warmth;
      x.a.tap('Enter');
      x.step();
      expect(x.stage()).toBe('match');
      expect(x.s.sim.warmth).toBeCloseTo(warmth, 2);
      let y = x.s.sim.ball.y;
      let t = 0;
      for (; x.s.sim.state !== 'serve' && t < 7; t += DT) {
        x.step();
        expect(Math.abs(x.s.sim.ball.y - y)).toBeLessThan(0.2);
        y = x.s.sim.ball.y;
      }
      expect(t).toBeLessThan(6.2);
      expect(x.s.sim.matchOver).toBe(false);
    }
  });

  it('the CPU is its own self again for the match', () => {
    const { a, s, step } = open(0, false, 'ladder');
    const { sim } = s;
    expect(sim.players[1].speedMul).toBe(0.95);
    const warm = s.controllers[1];
    a.tap('Enter');
    step();
    expect(s.controllers[1]).not.toBe(warm);
    expect(sim.players[1].speedMul).toBeLessThan(0.95);
    expect(s.controllers[1].kind).toBe('cpu');
  });

  it('two players: works, and draws, all the way through', () => {
    const { a, s, stage, step } = open(1, false, '2p');
    const ctx = stubContext();
    for (let t = 0; t < 80 && stage() !== 'match'; t += DT) {
      step();
      s.render(ctx, 0.5);
    }
    expect(stage()).toBe('match');
    expect(a.scene).toBeNull();
  });

  it('only before matches between players here, and not when it is turned off or for a rematch', () => {
    const isWarm = (mode: GameMode, on: boolean, rematch = false) => {
      const s = new MatchScene(app(mode, {}, { warmUp: on }), null, null, rematch);
      return { warm: (s as unknown as { mode: unknown }).mode instanceof WarmUpMode, warmth: s.sim.warmth };
    };
    for (const m of ['1p', '2p', 'ladder'] as GameMode[]) {
      expect(isWarm(m, true).warm).toBe(true);
      expect(isWarm(m, false)).toEqual({ warm: false, warmth: 0 });
      // The ball's still warm from the last one.
      expect(isWarm(m, true, true)).toEqual({ warm: false, warmth: 1 });
    }
    for (const m of ['drills', 'tutorial'] as GameMode[]) expect(isWarm(m, true).warm).toBe(false);
  });
});
