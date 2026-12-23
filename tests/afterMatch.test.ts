import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { shaken } from '../src/game/between';
import { NO_INTENT } from '../src/game/controls';
import type { MatchSim, SimEvent } from '../src/game/sim';
import { restore, snapshot } from '../src/game/snapshot';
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
  it.each([0, 1, 2, 3])('ball %i: player 2 fetches the ball and has a knock while player 1 goes to watch', (ball) => {
    for (const spot of SPOTS) {
      const sim = matchWon(newSim(BALL_TYPES[ball], mulberry32(1)), spot);
      let hits = 0;
      let last = [sim.ball.x, sim.ball.y, sim.ball.z];
      let t = 0;
      let after = 0;
      for (; sim.stateTimer > 0 && t < 30; t += DT) {
        const v0 = sim.ball.speed();
        const evs = step(sim);
        if (shaken(sim.between!)) after += DT;
        const now = [sim.ball.x, sim.ball.y, sim.ball.z];
        const moved = Math.hypot(...now.map((v, i) => v - last[i]));
        expect(moved, `at ${t.toFixed(2)}s`).toBeLessThanOrEqual(Math.max(v0, sim.ball.speed(), 14) * DT * 1.05);
        last = now;
        for (const e of evs) {
          if (e.type === 'handle' && e.what === 'knock') {
            expect(e.player).toBe(1);
            expect(shaken(sim.between!)).toBe(true);
            hits++;
          }
          if (hits > 0 && e.type === 'ball') expect([e.e.out, e.e.surface === 'tin']).toEqual([false, false]);
        }
      }
      const where = `ball at ${spot}`;
      expect(hits, where).toBeGreaterThanOrEqual(2);
      expect(after, where).toBeLessThan(8.1);
      // Watching from the back, facing them.
      const [you, them] = sim.players;
      expect(you.z, where).toBeGreaterThan(7.5);
      expect(Math.abs(you.facing - Math.atan2(them.x - you.x, you.z - them.z)), where).toBeLessThan(0.3);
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
