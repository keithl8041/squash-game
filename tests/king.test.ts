import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { KING_LEAST, KING_PEOPLE, KING_SLOTS, inPen, isWaiting, kingFill, kingJoin, kingLeave, kingRally, kingSwap, newKing } from '../src/game/king';
import { LADDER } from '../src/game/ladder';
import { Match } from '../src/game/match';
import { KING_SERVE_BY, MatchSim, type SimEvent } from '../src/game/sim';
import { restore, snapshot } from '../src/game/snapshot';
import { DT } from './headless';

const court = (ball = 0, seed = 1) => new MatchSim(BALL_TYPES[ball], ['', ''], ['', ''], [1, 1], mulberry32(seed), new Match(1, 'king'));

/** CPUs drive whoever's on court; `extra` adds what people are pressing, by place. */
function run(sim: MatchSim, seconds: number, extra: (intents: PlayerIntent[], t: number) => void = () => {}, onStep: (evs: SimEvent[], intents: PlayerIntent[]) => void = () => {}) {
  const ai = mulberry32(77);
  const at: [number, number] = [-1, -1];
  const cpu: (CpuControl | null)[] = [null, null];
  for (let t = 0; t < seconds; t += DT) {
    const intents: PlayerIntent[] = Array.from({ length: KING_SLOTS }, () => NO_INTENT);
    sim.king!.seats.forEach((n, i) => {
      if (at[i] !== n) {
        cpu[i] = new CpuControl(sim, i as 0 | 1, sim.ballType.cpu, ai, LADDER[n].style);
        // (A controller sets its body's pace; people run at their own.)
        if (sim.king!.who[n] === 'human') sim.bodies[n].speedMul = 1;
      }
      at[i] = n;
      intents[n] = cpu[i]!.think(DT);
    });
    extra(intents, t);
    const evs = sim.step(DT, intents);
    for (const e of evs) for (const c of cpu) c!.onEvent(e);
    onStep(evs, intents);
  }
}

describe('King of the Court: the rules', () => {
  it('winner stays on; the loser goes to the back; there is no end to it', () => {
    const k = newKing();
    for (let i = 1; i <= 20; i++) {
      kingRally(k, 0, true);
      expect(k.records[0].reign).toBe(i);
      kingSwap(k);
    }
    expect(k.best).toEqual({ reign: 20, by: 0 });
    const on = k.seats[1];
    kingRally(k, 1, false);
    expect(kingSwap(k)).toMatchObject({ seat: 0, off: 0 });
    expect(k.records[on].reign).toBe(0);
    expect(k.records[0]).toEqual({ reign: 0, best: 20 });
    const m = new Match(1, 'king');
    // Seat 1 is the King and seat 0 serves; whoever loses, their seat serves next.
    for (let i = 1; i <= 50; i++) {
      expect(m.pointWon(1)).toEqual({ gameWon: false, matchWon: false, handOut: false });
      expect([m.server, m.scores]).toEqual([0, [0, i]]);
    }
    expect(m.pointWon(0)).toMatchObject({ handOut: true });
    expect([m.server, m.scores]).toEqual([1, [0, 0]]);
    expect(m.box).toEqual(['R', 'R']);
  });

  it('people replace members, up to a full court; members come back as it empties', () => {
    const k = newKing();
    const people: number[] = [];
    for (let i = 0; i < KING_PEOPLE; i++) {
      const n = kingJoin(k)!;
      expect(n).not.toBeNull();
      people.push(n);
      kingFill(k);
      expect(k.who.filter(Boolean).length).toBeGreaterThanOrEqual(KING_LEAST);
      // Nobody waits behind a member.
      const kinds = k.queue.map((q) => k.who[q]);
      expect(kinds.join()).toBe([...kinds].sort((a, b) => (a === b ? 0 : a === 'human' ? -1 : 1)).join());
    }
    expect(kingJoin(k)).toBeNull();
    for (const n of people) {
      kingLeave(k, n);
      kingFill(k);
      const all = [...k.seats, ...k.queue];
      expect(new Set(all).size).toBe(all.length);
      expect(all.length).toBe(k.who.filter(Boolean).length);
      expect(all.length).toBeGreaterThanOrEqual(KING_LEAST);
    }
    expect(k.who.includes('human')).toBe(false);
  });
});

describe('King of the Court: on court', () => {
  it.each([0, 1, 2, 3])('ball %i: real rallies on three quarters of a court', (ball) => {
    const sim = court(ball, 3 + ball);
    const calls: Record<string, number> = {};
    let shots = 0;
    let rallies = 0;
    const gaps: number[] = [];
    let gap = 0;
    let penned = 0;
    let came = -1;
    let replayed = false;
    let inPlay = 0;
    let last = sim.bodies.map((p) => ({ x: p.x, z: p.z }));
    run(sim, 420, () => {}, (evs) => {
      if (sim.state === 'point') gap += DT;
      // Whoever's waiting is well out of it by the time the ball's in play for a second.
      inPlay = sim.state === 'rally' ? inPlay + DT : 0;
      if (inPlay > 1) for (const n of sim.king!.queue) expect(isWaiting(sim.bodies[n])).toBe(true);
      sim.bodies.forEach((p, i) => sim.king!.who[i] && expect(Math.hypot(p.x - last[i].x, p.z - last[i].z)).toBeLessThan(0.2));
      last = sim.bodies.map((p) => ({ x: p.x, z: p.z }));
      for (const e of evs) {
        if (e.type === 'strike') shots++;
        if (e.type === 'serveReady') {
          // Someone new serves; the King receives.
          const k = sim.king!;
          if (!replayed) expect(k.seats[sim.match.server]).toBe(came);
          expect(k.records[k.seats[sim.match.server]].reign).toBe(0);
          gaps.push(gap);
          gap = 0;
        }
        if (e.type === 'substitute') came = e.on;
        if (e.type !== 'rallyEnd') continue;
        replayed = e.result.replay === true;
        rallies++;
        calls[e.result.call] = (calls[e.result.call] ?? 0) + 1;
        if (e.result.call === 'OUT' && e.at.surface === 'floor') {
          expect(inPen(e.at.x, e.at.z)).toBe(true);
          penned++;
        }
      }
    });
    console.log(`ball ${ball}: ${rallies} rallies, ${(shots / rallies).toFixed(1)} shots each, between them ${(gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(2)}s (longest ${Math.max(...gaps).toFixed(2)}); in the pen ${penned};`, JSON.stringify(calls), 'best reign', sim.king!.best.reign);
    expect(rallies).toBeGreaterThan(20);
    expect(shots / rallies).toBeGreaterThan(2.5);
  });

  it('your keys always move you: called on, coming on, between rallies, as King and while you wait', () => {
    const sim = court(0, 5);
    const me = sim.join()!;
    const seen = new Map<string, { pushed: number; moved: number }>();
    let t0 = 0;
    run(sim, 240, (intents, t) => {
      // Half a second left, half a second right. Rallies are left to the CPU to begin with, to be King now and then.
      const mx = Math.floor(t / 0.5) % 2 ? 1 : -1;
      const k = sim.king!;
      const p = sim.bodies[me];
      const on = k.seats.includes(me);
      const busy = p.dive || (p.act && ['bigFist', 'slump', 'argue', 'armsUp', 'despair'].includes(p.act.kind));
      const seat = k.seats.indexOf(me);
      const shot = on && sim.state === 'serve' && sim.match.server === seat;
      if (shot || (on && sim.state === 'rally' && t < 180)) return;
      intents[me] = { ...NO_INTENT, mx };
      const what = !on ? (k.leaving !== null && k.queue[0] === me ? 'called' : isWaiting(p) ? 'waiting' : '') : `on: ${sim.state}`;
      if (!what || busy) return;
      const s = seen.get(what) ?? { pushed: 0, moved: 0 };
      seen.set(what, s);
      // Long enough into this push to have turned round.
      t0 = (t % 0.5) / 0.5;
      if (t0 < 0.7) return;
      s.pushed++;
      if (p.vx * mx > 0.3 || p.x < 0.4 || p.x > 6 || (what === 'waiting' && (p.x < 4.1 || p.x > 6))) s.moved++;
    });
    console.log('own feet:', [...seen].map(([k, v]) => `${k} ${v.moved}/${v.pushed}`).join(', '));
    for (const what of ['called', 'waiting', 'on: point', 'on: serve', 'on: rally']) {
      const s = seen.get(what);
      expect(s, what).toBeDefined();
      expect(s!.moved / Math.max(1, s!.pushed), what).toBeGreaterThan(0.85);
    }
  });

  it('the waiting quarter: a first bounce there is out; flying through it, or a second bounce there, is not', () => {
    const play = (ball: [number, number, number, number, number, number]) => {
      const sim = court();
      sim.state = 'rally';
      sim.ball.held = false;
      sim.ball.set(...ball);
      Object.assign(sim.referee, { phase: 'live', lastHitter: 1 });
      let through = false;
      for (let i = 0; i < 600; i++) {
        const end = sim.step(DT, []).find((e) => e.type === 'rallyEnd');
        if (end?.type === 'rallyEnd') return { ...end.result, through, at: end.at };
        through ||= sim.referee.floorBounces === 0 && inPen(sim.ball.x, sim.ball.z);
      }
      return null;
    };
    expect(play([5, 1.5, 4, 0, 0, 9])).toMatchObject({ call: 'OUT', loser: 1 });
    // Bounces in front, then again in there.
    expect(play([5, 0.6, 3.5, 0, 0, 5])).toMatchObject({ call: 'NOT UP', loser: 0 });
    // Across the corner in the air, off the back glass, down on the other side.
    expect(play([4.2, 1.2, 5.6, -6, 2, 8])).toMatchObject({ call: 'NOT UP', loser: 0, through: true });
  });

  it("a challenger who won't serve loses the rally, so nobody's kept waiting", () => {
    const sim = court();
    let end: SimEvent | undefined;
    let t = 0;
    for (; t < 30 && !end; t += DT) end = sim.step(DT, []).find((e) => e.type === 'rallyEnd');
    expect(t).toBeLessThan(KING_SERVE_BY + 0.1);
    expect(end).toMatchObject({ result: { call: 'TOO SLOW', loser: 0 } });
  });

  it('restored at any moment, comings and goings included, it carries on exactly the same', () => {
    const sim = court(2, 11);
    sim.join();
    const saves: { at: number; s: string }[] = [];
    const log: PlayerIntent[][] = [];
    run(sim, 60, (intents, t) => {
      intents[3] = { ...intents[3], mx: sim.king!.seats.includes(3) ? intents[3].mx : Math.sin(t), soft: Math.floor(t * 120) % 500 === 0 };
    }, (_evs, intents) => {
      log.push(intents);
      if (log.length % 397 === 0) saves.push({ at: log.length, s: JSON.stringify(snapshot(sim)) });
    });
    const tidy = (m: MatchSim) => {
      const s = snapshot(m);
      // (T control and the like aren't kept for whoever's waiting.)
      for (const p of s.players) for (const f of ['stats', 'slideVx', 'slideVz']) delete p[f];
      return s;
    };
    const end = tidy(sim);
    for (const { at, s } of saves) {
      const copy = court(2, 1);
      restore(copy, JSON.parse(s));
      for (const i of log.slice(at)) copy.step(DT, i);
      expect(tidy(copy)).toEqual(end);
    }
  });
});
