import { describe, expect, it } from 'vitest';
import { BREAK_TIME } from '../src/game/between';
import { markerCall, openingCall } from '../src/game/marker';
import { Match, type Scoring } from '../src/game/match';
import type { MatchSim } from '../src/game/sim';
import { restore, snapshot } from '../src/game/snapshot';
import { MatchScene } from '../src/scenes/match';
import { app, stubContext } from './tools/sceneKit';

const NAMES = ['PLAYER 1', 'CPU'] as const;
const DT = 1 / 120;

/** The call after this rally, from this score. */
function call(scoring: Scoring, scores: [number, number], server: number, winner: number, o: { games?: [number, number]; toWin?: number; let?: boolean; names?: readonly [string, string]; reign?: number } = {}): string {
  const m = new Match(o.toWin ?? 1, scoring);
  m.games = o.games ?? [0, 0];
  m.scores = scores;
  m.server = server;
  const outcome = o.let ? { gameWon: false, matchWon: false } : m.pointWon(winner);
  return markerCall(m, { result: { winner, replay: o.let }, outcome, served: server, reign: o.reign }, o.names ?? NAMES);
}

describe('the marker', () => {
  it.each([
    // [score before, server, winner] → call. The server's score first.
    [[0, 0], 0, 0, 'One-love'],
    [[3, 3], 0, 1, 'Hand out, four-three'],
    [[3, 4], 1, 1, 'Five-three'],
    [[2, 3], 0, 0, 'Three all'],
    [[9, 5], 0, 0, 'Ten-five, match ball'],
    [[10, 5], 0, 1, 'Hand out, six-ten, match ball'],
    [[9, 10], 1, 0, 'Hand out, ten all, a player must win by two'],
    [[11, 10], 0, 1, 'Hand out, eleven all'],
    [[10, 5], 0, 0, 'Eleven-five. Match to Player 1'],
  ] as const)('point-a-rally: %j, %i serving, %i wins it', (scores, server, winner, said) => {
    expect(call('par', [...scores], server, winner)).toBe(said);
  });

  it.each([
    [[3, 4], 0, 0, 'Four all'],
    // Nobody scores, but the server's changed.
    [[3, 4], 0, 1, 'Hand out, four-three'],
    [[7, 2], 0, 0, 'Eight-two, match ball'],
    // Only the server can win it.
    [[8, 2], 0, 1, 'Hand out, two-eight'],
    [[7, 8], 0, 0, 'Eight all, set two'],
  ] as const)('English: %j, %i serving, %i wins it', (scores, server, winner, said) => {
    expect(call('english', [...scores], server, winner)).toBe(said);
  });

  it('games, and a longer match', () => {
    expect(call('par', [9, 3], 0, 0, { toWin: 2 })).toBe('Ten-three, game ball');
    expect(call('par', [9, 3], 0, 0, { toWin: 2, games: [1, 0] })).toBe('Ten-three, match ball');
    expect(call('par', [10, 3], 0, 0, { toWin: 3 })).toBe('Eleven-three. Game to Player 1. Player 1 leads, one game to love');
    expect(call('par', [3, 10], 1, 1, { toWin: 3, games: [2, 0] })).toBe('Eleven-three. Game to the C P U. Player 1 leads, two games to one');
    expect(call('par', [3, 10], 1, 1, { toWin: 2, games: [1, 0] })).toBe('Eleven-three. Game to the C P U. One game all');
    expect(call('par', [10, 3], 0, 0, { toWin: 2, games: [1, 1], names: ['YOU', 'OPPONENT'] })).toBe('Eleven-three. Match to you, two games to one');
    expect(openingCall(new Match(3))).toBe('Best of five games. Love all');
    expect(openingCall(new Match(1))).toBe('Love all');
  });

  it('a let: the score again, and nothing new', () => {
    expect(call('par', [3, 4], 1, 0, { let: true })).toBe('Four-three');
    expect(call('par', [10, 10], 1, 0, { let: true })).toBe('Ten all');
  });

  it('King of the Court', () => {
    const names = ['YOU', 'DOT'] as const;
    expect(call('king', [0, 0], 0, 0, { names })).toBe("You're the new King");
    expect(call('king', [0, 0], 1, 1, { names })).toBe('New King: Dot');
    expect(call('king', [0, 2], 0, 1, { names, reign: 3 })).toBe('Dot stays on, three in a row');
    expect(call('king', [0, 0], 1, 0, { names, reign: 1 })).toBe('You stay on');
  });
});

const wide = (said: string[]) => ({ play() {}, say: (s: string) => said.push(s), muted: false });

/** A match, with everything the marker says and the referee calls. */
function listen(options: Parameters<typeof app>[2], mode: Parameters<typeof app>[0] = '1p') {
  const said: string[] = [];
  const calls: string[] = [];
  const a = app(mode, {}, options);
  Object.assign(a.sound, wide(said), { play: (id: string) => id.startsWith('call_') && calls.push(id) });
  const s = new MatchScene(a);
  const step = () => {
    s.update(DT);
    a.input.endStep();
  };
  return { a, s, said, calls, step };
}

/** One point from the end of the first game of a best of 3, about to be won by player 1. */
function gameWon() {
  const x = listen({ gamesToWin: 2 });
  const { sim } = x.s;
  x.step();
  sim.match.scores = [10, 3];
  win(sim, 0);
  return { ...x, sim };
}

function win(sim: MatchSim, winner: number): void {
  const end = (sim as unknown as { endRally(r: object, at: object): never }).endRally.bind(sim);
  const ev = end({ winner, loser: 1 - winner, call: 'NOT UP' }, { surface: 'floor', out: false, x: 3, y: 0, z: 5, speed: 0 });
  sim.ball.held = false;
  sim.ball.set(3, 0.5, 5);
  (sim as unknown as { queued: unknown[] }).queued.push(ev);
}

describe('hearing it', () => {
  it('love all at the start, then the score a moment after each call', () => {
    const x = listen({});
    x.step();
    expect(x.said).toEqual(['Love all']);
    win(x.s.sim, 1);
    x.step();
    expect(x.calls).toEqual(['call_not_up']);
    expect(x.said).toHaveLength(1);
    for (let t = 0; t < 1.2; t += DT) x.step();
    expect(x.said.slice(1)).toEqual([expect.stringMatching(/one-love$/i)]);
  });

  it('settings: calls only, or no voices', () => {
    for (const [marker, calls] of [['calls', 1], ['off', 0]] as const) {
      const x = listen({ marker });
      x.step();
      win(x.s.sim, 0);
      for (let t = 0; t < 1.5; t += DT) x.step();
      expect(x.said).toEqual([]);
      expect(x.calls).toHaveLength(calls);
    }
  });
});

describe('the break between games', () => {
  it('a drink and a towel at the back, then on with it, with nobody jumping', () => {
    const { sim, step, s, said } = gameWon();
    expect(sim.breakLeft).toBeCloseTo(BREAK_TIME, 1);
    const did: Set<string>[] = [new Set(), new Set()];
    const ctx = stubContext();
    let prev = sim.players.map((p) => [p.x, p.z]);
    let [t, jump] = [0, 0];
    for (; sim.state !== 'serve' && t < 20; t += DT) {
      step();
      if (Math.round(t / DT) % 20 === 0) s.render(ctx, 0.5);
      sim.players.forEach((p, i) => {
        if (p.act) did[i].add(p.act.kind);
        jump = Math.max(jump, Math.hypot(p.x - prev[i][0], p.z - prev[i][1]));
      });
      prev = sim.players.map((p) => [p.x, p.z]);
      if (sim.breakLeft > 0) expect(sim.ball.held).toBe(false);
    }
    for (const d of did) expect([...d]).toEqual(expect.arrayContaining(['drink', 'towel']));
    expect(t).toBeGreaterThan(BREAK_TIME);
    expect(t).toBeLessThan(BREAK_TIME + 5);
    expect(jump).toBeLessThan(0.1);
    expect(sim.match.games).toEqual([1, 0]);
    step();
    expect(said.at(-1)).toBe('Love all');
  });

  it('ENTER ends it at any moment, and they walk straight to their marks', () => {
    for (let at = 0.1; at < BREAK_TIME; at += 0.6) {
      const { a, sim, step } = gameWon();
      for (let t = 0; t < at; t += DT) step();
      a.tap('Enter');
      step();
      expect(sim.breakLeft).toBe(0);
      let t = 0;
      for (; sim.state !== 'serve' && t < 9; t += DT) {
        step();
        for (const p of sim.players) expect(['drink', 'towel']).not.toContain(p.act?.kind);
      }
      expect(t).toBeLessThan(6.2);
    }
  });

  it('only between games: not after a point, nor at the end of the match', () => {
    const x = listen({ gamesToWin: 2 });
    win(x.s.sim, 0);
    expect(x.s.sim.breakLeft).toBe(0);
    const y = listen({ gamesToWin: 1 });
    y.s.sim.match.scores = [10, 3];
    win(y.s.sim, 0);
    expect(y.s.sim.matchOver).toBe(true);
    expect(y.s.sim.breakLeft).toBe(0);
  });

  it('a snapshot taken part way through carries on the same', () => {
    const one = gameWon();
    const two = gameWon();
    for (let t = 0; t < 4; t += DT) one.step();
    restore(two.sim, snapshot(one.sim));
    const idle = { mx: 0, mz: 0, hard: false, soft: false } as never;
    for (let t = 0; t < 9; t += DT) for (const s of [one.sim, two.sim]) s.step(DT, [idle, idle]);
    expect(snapshot(two.sim)).toEqual(snapshot(one.sim));
  });
});
