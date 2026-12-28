import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { shaken } from '../src/game/between';
import { NO_INTENT } from '../src/game/controls';
import type { MatchSim, SimEvent } from '../src/game/sim';
import { restore, snapshot } from '../src/game/snapshot';
import { rigInputFor } from '../src/render/entityRenderer';
import { memberAt } from '../src/render/looks';
import { skeletonFor } from '../src/render/rig';
import { RallyRecorder } from '../src/game/replay';
import { GameOverScene } from '../src/scenes/gameOver';
import { MatchScene } from '../src/scenes/match';
import { DT, newSim } from './headless';
import { app, stubContext } from './tools/sceneKit';

/** The match just won by player 0, with the ball and players here. */
function matchWon(sim: MatchSim, ball: [number, number, number], at: [number, number][] = [[2, 3], [4, 7]]): MatchSim {
  sim.state = 'rally';
  sim.ball.held = false;
  sim.players.forEach((p, i) => p.place(at[i][0], at[i][1]));
  sim.ball.set(...ball, 1, 0, 1);
  const { match } = sim;
  match.scores[0] = 10;
  match.scores[1] = 3;
  match.games[0] = match.gamesToWin - 1;
  match.server = 0;
  (sim as unknown as { endRally(r: unknown, at: unknown): SimEvent }).endRally(
    { winner: 0, loser: 1, call: 'NOT UP' }, { surface: 'floor', out: false, x: 0, y: 0, z: 0, speed: 0 });
  expect(sim.matchOver).toBe(true);
  return sim;
}

const step = (sim: MatchSim) => sim.step(DT, [NO_INTENT, NO_INTENT]);

describe('after the handshake', () => {
  const SPOTS: [number, number, number][] = [[1, 0.02, 1], [5.8, 0.02, 9.2], [3, 0.02, 5], [0.4, 0.02, 9]];
  it.each([0, 1, 2, 3])('ball %i: the loser has a knock in front of the T while the winner celebrates, and it is soon over', (ball) => {
    for (const spot of SPOTS) {
      const sim = matchWon(newSim(BALL_TYPES[ball], mulberry32(1)), spot);
      let hits = 0;
      let last = [sim.ball.x, sim.ball.y, sim.ball.z];
      let t = 0;
      let after = 0;
      const joy = new Set<string>();
      for (; sim.stateTimer > 0 && t < 30; t += DT) {
        const v0 = sim.ball.speed();
        const evs = step(sim);
        if (shaken(sim.between!)) {
          after += DT;
          if (sim.players[0].act) joy.add(sim.players[0].act.kind);
          expect(sim.players[1].act?.kind).not.toBe('armsUp');
        }
        const now = [sim.ball.x, sim.ball.y, sim.ball.z];
        const moved = Math.hypot(...now.map((v, i) => v - last[i]));
        expect(moved, `at ${t.toFixed(2)}s`).toBeLessThanOrEqual(Math.max(v0, sim.ball.speed(), 14) * DT * 1.05);
        last = now;
        for (const e of evs) {
          if (e.type === 'handle' && e.what === 'knock') {
            expect(e.player).toBe(1);
            expect(shaken(sim.between!)).toBe(true);
            hits++;
            const p = sim.players[1];
            expect(Math.hypot(p.x - 3.2, p.z - 4.7)).toBeLessThan(1);
          }
          if (hits > 0 && e.type === 'ball') expect([e.e.out, e.e.surface === 'tin']).toEqual([false, false]);
        }
      }
      const where = `ball at ${spot}`;
      expect(hits, where).toBeGreaterThanOrEqual(1);
      expect(after, where).toBeLessThan(4.6);
      expect([...joy], where).toEqual(expect.arrayContaining(['bigFist', 'armsUp']));
      // Out of the way of it.
      const [you, them] = sim.players;
      expect(Math.hypot(you.x - them.x, you.z - them.z), where).toBeGreaterThan(1.5);
    }
  });

  it('they shake with the right, racquets passed across and back without a jump', () => {
    const sim = matchWon(newSim(BALL_TYPES[2], mulberry32(1)), [3, 0.02, 5]);
    sim.players[1].lefty = true;
    const grip = (i: number) => {
      const inp = rigInputFor(sim.players[i], null);
      return { sk: skeletonFor(inp), left: inp.lefty };
    };
    let shook = 0;
    let last = [grip(0), grip(1)];
    for (let t = 0; sim.stateTimer > 0 && t < 30; t += DT) {
      step(sim);
      const now = [grip(0), grip(1)];
      if (sim.between!.shook > 0 && !shaken(sim.between!)) {
        shook++;
        // The racquet's in the left hand, whoever they are.
        expect(now.map((g) => g.left)).toEqual([true, true]);
      }
      if (now[0].left !== last[0].left) {
        const [a, b] = [last[0].sk.racketHead, now[0].sk.racketHead];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.06);
      }
      last = now;
    }
    expect(shook).toBeGreaterThan(60);
    expect(last.map((g) => g.left)).toEqual([false, true]);
  });

  it('if player 2 wins, it is player 1 who has the knock', () => {
    const sim = newSim(BALL_TYPES[2], mulberry32(1));
    sim.players.forEach((p, i) => p.place(i ? 4 : 2, 6));
    Object.assign(sim.match, { server: 1, scores: [3, 10], games: [0, sim.match.gamesToWin - 1] });
    sim.state = 'rally';
    sim.ball.held = false;
    sim.ball.set(3, 0.02, 5, 0, 0, 0);
    (sim as unknown as { endRally(r: unknown, at: unknown): SimEvent }).endRally(
      { winner: 1, loser: 0, call: 'NOT UP' }, { surface: 'floor', out: false, x: 0, y: 0, z: 0, speed: 0 });
    const by: number[] = [];
    for (let t = 0; sim.stateTimer > 0 && t < 30; t += DT) for (const e of step(sim)) if (e.type === 'handle' && e.what === 'knock') by.push(e.player);
    expect(by.length).toBeGreaterThan(0);
    expect(new Set(by)).toEqual(new Set([0]));
  });

  it('nobody is left standing about when it ends', () => {
    for (const spot of SPOTS) {
      const sim = matchWon(newSim(BALL_TYPES[2], mulberry32(1)), spot);
      let t = 0;
      for (; sim.stateTimer > 0 && t < 30; t += DT) step(sim);
      expect(t).toBeLessThan(10);
    }
  });

  it('restored at any moment, it carries on the same (online play)', () => {
    const sim = matchWon(newSim(BALL_TYPES[2], mulberry32(1)), [3, 0.02, 5]);
    const phases = new Set<string>();
    for (let i = 0; sim.stateTimer > 0.6; i++) {
      if (i % 40 === 0) {
        phases.add(sim.between!.phase);
        const s = snapshot(sim);
        expect(JSON.parse(JSON.stringify(s))).toEqual(s);
        const [a, b] = [1, 2].map((seed) => {
          const copy = newSim(BALL_TYPES[2], mulberry32(seed));
          restore(copy, s);
          for (let k = 0; k < 60; k++) step(copy);
          return snapshot(copy);
        });
        expect(a).toEqual(b);
      }
      step(sim);
    }
    expect([...phases].sort()).toEqual(['carry', 'knock', 'loose']);
  });

  it('Enter skips it, but not the handshake', () => {
    const a = app('1p');
    a.seed = 1;
    const scene = new MatchScene(a);
    matchWon(scene.sim, [3, 0.02, 5]);
    const frame = () => {
      scene.update(DT);
      a.input.endStep();
      scene.render(stubContext(), 0.5);
    };
    while (!shaken(scene.sim.between!)) {
      a.tap('Enter');
      frame();
      expect(a.scene).toBeNull();
    }
    for (let i = 0; i < 60; i++) frame();
    expect(a.scene).toBeNull();
    a.tap('Enter');
    frame();
    expect(a.scene).toBeInstanceOf(GameOverScene);
  });
});

describe('a rematch', () => {
  it('is against the same person: looks, habits and hand; a new match is not', () => {
    for (let seed = 1; seed < 25; seed++) {
      const a = app('1p');
      const about = (rematch: boolean, s: number) => {
        a.seed = s;
        const { players } = new MatchScene(a, null, null, rematch).sim;
        return { member: memberAt(1), manner: players[1].manner, lefty: players[1].lefty, racquet: players[1].racquet };
      };
      const first = about(false, seed);
      expect(about(true, seed + 100)).toEqual(first);
      expect(about(true, seed + 200)).toEqual(first);
      expect(about(false, seed).member).not.toBe(first.member);
    }
  });
});

describe('going into a replay and back', () => {
  function replaying(sub: string, onDone?: () => void) {
    const a = app('1p');
    const scene = new MatchScene(a);
    const rec = new RallyRecorder();
    for (let i = 0; i < 240; i++) rec.record(scene.sim, []);
    scene.replay(rec.tail(1)!, 1, 'A TITLE', sub, onDone);
    const frame = (n = 1) => {
      for (let i = 0; i < n; i++) {
        scene.update(DT);
        a.input.endStep();
      }
      const seen: string[] = [];
      const ctx = stubContext();
      ctx.fillText = (t: string) => void seen.push(t);
      scene.render(ctx, 0.5);
      return seen;
    };
    return { a, frame };
  }

  it('the title comes over the match before the replay shows, and the match comes back after', () => {
    const { frame } = replaying('');
    const start = frame(10);
    expect(start).toContain('A TITLE');
    expect(start).not.toContain('R');
    expect(frame(60)).toEqual(expect.arrayContaining(['R', 'A TITLE']));
    // Played out, wiped back, and it's the match again.
    const end = frame(240);
    expect(end).not.toContain('R');
    expect(end).not.toContain('A TITLE');
  });

  it('a skip goes straight on to whatever is next', () => {
    let done = 0;
    const { a, frame } = replaying('12 shots', () => done++);
    expect(frame(100)).toContain('12 shots');
    a.tap('Enter');
    frame();
    expect(done).toBe(1);
    expect(frame(5)).not.toContain('R');
    expect(done).toBe(1);
  });
});
