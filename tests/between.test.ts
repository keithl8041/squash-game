import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { NICK_HEIGHT } from '../src/game/ball';
import { BALL_TYPES } from '../src/game/ballTypes';
import { GIVE_UP, whoCanFetch } from '../src/game/between';
import { CpuControl, stepWith, type Controller } from '../src/game/controllers';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { COURT } from '../src/game/court';
import { KEEP_AFTER, RallyRecorder } from '../src/game/replay';
import { TOSS_END, strikeTime } from '../src/game/serve';
import type { MatchSim, SimEvent } from '../src/game/sim';
import { restore, snapshot } from '../src/game/snapshot';
import { DT, newSim } from './headless';

function cpus(ball: number, seed: number) {
  const type = BALL_TYPES[ball];
  const rng = mulberry32(seed);
  const sim = newSim(type, rng);
  return { sim, type, pair: [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)] as [Controller, Controller] };
}

/** A rally just lost by player 0, with the ball and players here. */
function pointOver(ball: [number, number, number, number, number, number], at: [number, number][], seed = 1): MatchSim {
  const sim = newSim(BALL_TYPES[2], mulberry32(seed));
  sim.state = 'rally';
  sim.ball.held = false;
  sim.players.forEach((p, i) => p.place(at[i][0], at[i][1]));
  sim.ball.set(...ball);
  (sim as unknown as { endRally(r: unknown, at: unknown): SimEvent }).endRally(
    { winner: 1, loser: 0, call: 'NOT UP' }, { surface: 'floor', out: false, x: 0, y: 0, z: 0, speed: 0 });
  return sim;
}

/** Steps with these controls until the serve; returns how long it took. */
function toServe(sim: MatchSim, intent: PlayerIntent = NO_INTENT, onStep: () => void = () => {}): number {
  let t = 0;
  for (; sim.state === 'point' && t < 10; t += DT) {
    sim.step(DT, [intent, intent]);
    onStep();
  }
  return t;
}

describe('between points', () => {
  it.each([0, 1, 2, 3])('ball %i: nothing jumps, from the first serve to the handshake', (ball) => {
    const gaps: number[] = [];
    // Enough matches that one or two long fetches don't decide the 95% mark.
    for (let seed = 1; seed <= 8; seed++) {
      const { sim, pair } = cpus(ball, seed * 31);
      let gap = 0;
      let last = { b: [sim.ball.x, sim.ball.y, sim.ball.z], p: sim.players.map((p) => [p.x, p.z]) };
      for (let t = 0; t < 1500 && !(sim.matchOver && sim.stateTimer <= 0); t += DT) {
        const v0 = sim.ball.held ? 0 : sim.ball.speed();
        const was = sim.state;
        if (was === 'point') gap += DT;
        const evs = stepWith(sim, pair, DT);
        const now = { b: [sim.ball.x, sim.ball.y, sim.ball.z], p: sim.players.map((p) => [p.x, p.z]) };
        const moved = Math.hypot(...now.b.map((v, i) => v - last.b[i]));
        // In hand it's slower than this; a long throw to someone on the move is a bit quicker.
        const v = Math.max(v0, sim.ball.held ? 0 : sim.ball.speed(), was === 'point' && sim.between?.phase === 'throw' ? 16 : 14);
        // A nick drops the ball from the side wall into the join in one step.
        const nick = evs.some((e) => e.type === 'ball' && e.e.nick);
        const most = v * DT * 1.05 + (nick ? NICK_HEIGHT : 0);
        if (moved > most) expect(moved, `ball at ${t.toFixed(2)}s, ${was} -> ${sim.state}`).toBeLessThanOrEqual(most);
        now.p.forEach((q, i) => {
          const d = Math.hypot(q[0] - last.p[i][0], q[1] - last.p[i][1]);
          if (d > 0.13) expect(d, `player ${i} at ${t.toFixed(2)}s, ${was} -> ${sim.state}`).toBeLessThanOrEqual(0.13);
        });
        last = now;
        if (evs.some((e) => e.type === 'serveReady')) {
          gaps.push(gap);
          gap = 0;
        }
      }
      expect(sim.matchOver).toBe(true);
      expect(sim.between!.shook).toBeGreaterThan(0.5);
    }
    gaps.sort((a, b) => a - b);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const p95 = gaps[Math.floor(gaps.length * 0.95)];
    console.log(`${BALL_TYPES[ball].id}: ${gaps.length} gaps, mean ${mean.toFixed(2)}s, 95% ${p95.toFixed(2)}s, longest ${gaps[gaps.length - 1].toFixed(2)}s`);
    expect(mean).toBeLessThan(3.5);
    expect(p95).toBeLessThan(4.2);
    expect(gaps[gaps.length - 1]).toBeLessThan(GIVE_UP - 0.3);
  });

  const CORNERS: [number, number][] = [[0.2, 0.3], [COURT.width - 0.2, 0.3], [0.2, COURT.length - 0.2], [COURT.width - 0.2, COURT.length - 0.2]];
  it.each(CORNERS)('a dead ball at (%f, %f) is fetched and brought to the server', (x, z) => {
    for (const at of [[[1, 8], [5, 8]], [[3, 2], [3.4, 2.6]], [[5.8, 9], [0.6, 9]]] as [number, number][][]) {
      const sim = pointOver([x, 0.02, z, 0, 0, 0], at);
      // Someone still on the floor from a dive.
      sim.players[1].dive = { t: 0.2, dx: 0, dz: -1 };
      const t = toServe(sim);
      expect(t).toBeLessThan(GIVE_UP - 0.5);
      const server = sim.players[sim.match.server];
      expect(Math.hypot(sim.ball.x - server.x, sim.ball.z - server.z)).toBeLessThan(0.6);
    }
  });

  it('whoever can get there first fetches it, and throws it over if they are not serving', () => {
    // Player 1 (the winner) serves next; the ball is by player 0.
    const near = pointOver([1.2, 0.02, 1.5, 0, 0, 0], [[1.6, 2.4], [5, 8]]);
    const can = whoCanFetch(near.ball, near.players);
    expect(can[0].t).toBeLessThan(can[1].t);
    const seen: string[] = [];
    while (near.state === 'point') for (const e of near.step(DT, [NO_INTENT, NO_INTENT])) if (e.type === 'handle') seen.push(`${e.what} ${e.player}`);
    expect(seen).toEqual(['pickup 0', 'throw 0', 'catch 1']);
    // By the server: they just carry it.
    const own = pointOver([5, 0.02, 7, 0, 0, 0], [[1.6, 2.4], [5, 8]]);
    seen.length = 0;
    while (own.state === 'point') for (const e of own.step(DT, [NO_INTENT, NO_INTENT])) if (e.type === 'handle') seen.push(`${e.what} ${e.player}`);
    expect(seen).toEqual(['pickup 1']);
  });

  it('controls do nothing until the serve, then work again', () => {
    const go = () => pointOver([1.2, 0.02, 1.5, 0, 0, 0], [[1.6, 2.4], [5, 8]]);
    const [idle, mashing] = [go(), go()];
    toServe(idle);
    toServe(mashing, { mx: 1, mz: -1, hard: true, soft: true, hold: { hard: true, soft: true } });
    expect(mashing.players.map((p) => [p.x, p.z])).toEqual(idle.players.map((p) => [p.x, p.z]));
    const x = mashing.players[0].x;
    for (let i = 0; i < 60; i++) mashing.step(DT, [{ ...NO_INTENT, mx: 1 }, NO_INTENT]);
    expect(mashing.players[0].x).toBeGreaterThan(x + 0.5);
  });

  it('restored at any moment, it carries on exactly the same (online play)', () => {
    const moments = new Set<string>();
    const sim = pointOver([1.2, 0.02, 1.5, 0, 0, 0], [[1.6, 2.4], [5, 8]]);
    for (let i = 0; i < 700; i++) {
      if (i % 12 === 0) {
        const s = snapshot(sim);
        expect(JSON.parse(JSON.stringify(s))).toEqual(s);
        moments.add(sim.between?.phase ?? (sim.bounce !== null ? 'bounce' : 'hold'));
        const [a, b] = [1, 2].map((seed) => {
          const copy = newSim(BALL_TYPES[2], mulberry32(seed));
          // Something for the snapshot to overwrite.
          if (seed === 2) for (let k = 0; k < 200; k++) copy.step(DT, [NO_INTENT, NO_INTENT]);
          restore(copy, s);
          for (let k = 0; k < 90; k++) copy.step(DT, [NO_INTENT, NO_INTENT]);
          return snapshot(copy);
        });
        expect(a).toEqual(b);
      }
      sim.step(DT, [NO_INTENT, NO_INTENT]);
    }
    expect([...moments].sort()).toEqual(['bounce', 'carry', 'hold', 'loose', 'throw']);
  });

  it('replays stop soon after the point, before the ball is fetched', () => {
    const { sim, pair } = cpus(2, 5);
    const rec = new RallyRecorder();
    let ended = -1;
    for (let t = 0; t < 60; t += DT) {
      const evs = stepWith(sim, pair, DT);
      rec.record(sim, evs);
      if (evs.some((e) => e.type === 'rallyEnd')) ended = 0;
      else if (evs.some((e) => e.type === 'serveReady')) ended = -1;
      else if (ended >= 0) ended += DT;
      if (ended > KEEP_AFTER + 0.2) {
        const { frames } = rec.tail(4)!;
        const k = frames.findIndex((f) => f.events.some((e) => e.type === 'rallyEnd'));
        expect(k).toBeGreaterThan(0);
        expect((frames.length - k) / 60).toBeLessThan(KEEP_AFTER + 0.1);
        return;
      }
    }
    throw new Error('no point ended');
  });
});

describe('bouncing the ball before the serve', () => {
  const tap = { ...NO_INTENT, soft: true };
  const idle = (sim: MatchSim) => sim.step(DT, [NO_INTENT, NO_INTENT]);

  it('it bounces between the floor and the strings until they serve', () => {
    const sim = newSim(BALL_TYPES[2], mulberry32(1));
    const seen: string[] = [];
    for (let i = 0; i < 120 * 3; i++) {
      for (const e of idle(sim)) if (e.type === 'handle') seen.push(e.what);
      expect(sim.ball.y).toBeGreaterThan(0.01);
    }
    expect(seen.slice(0, 4)).toEqual(['bounce', 'tap', 'bounce', 'tap']);
  });

  it('a tap at any point in the bounce gives a clean throw, timed as ever', () => {
    for (let wait = 0; wait < 120 * 2.4; wait += 7) {
      const sim = newSim(BALL_TYPES[2], mulberry32(1));
      for (let i = 0; i < wait; i++) idle(sim);
      let y = sim.ball.y;
      const steady = () => {
        expect(Math.abs(sim.ball.y - y)).toBeLessThan(0.1);
        y = sim.ball.y;
      };
      let tossed = sim.step(DT, [tap, NO_INTENT]).some((e) => e.type === 'toss');
      steady();
      for (let i = 0; !tossed && i < 40; i++) {
        tossed = idle(sim).some((e) => e.type === 'toss');
        steady();
      }
      expect(tossed, `tapped after ${wait} steps`).toBe(true);
      while (sim.toss! < strikeTime('lobServe')) {
        idle(sim);
        steady();
      }
      expect(sim.step(DT, [tap, NO_INTENT]).find((e) => e.type === 'strike')).toMatchObject({ kind: 'lobServe', miss: 0 });
    }
  });

  it('a ball left to drop goes back to the hand without jumping', () => {
    const sim = newSim(BALL_TYPES[2], mulberry32(1));
    sim.step(DT, [tap, NO_INTENT]);
    let y = sim.ball.y;
    for (let t = 0; t < TOSS_END + 0.5; t += DT) {
      idle(sim);
      expect(Math.abs(sim.ball.y - y)).toBeLessThan(0.1);
      y = sim.ball.y;
    }
    expect(y).toBe(1);
  });
});
