import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BOXES, BOX_SIZE, LEAGUE, YOU, loadLeague, newLeague, opponentIn, record, saveBoxMatch, table, toPlay, yourBox, type BoxLeague } from '../src/game/boxLeague';
import { lookFor } from '../src/render/looks';
import { GameOverScene } from '../src/scenes/gameOver';
import { MatchScene } from '../src/scenes/match';
import { SetupScene } from '../src/scenes/setup';
import { app, stubContext } from './tools/sceneKit';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

const everyone = (l: BoxLeague) => l.boxes.flat().sort();
/** A whole round, winning or losing every match. */
const playRound = (l: BoxLeague, won: boolean, rng = mulberry32(3)) => {
  let out = { league: l, ended: null as ReturnType<typeof record>['ended'] };
  for (let i = 0; i < BOX_SIZE - 1; i++) out = record(out.league, toPlay(out.league)[0], won, 5, false, rng);
  return out;
};

describe('the box league', () => {
  it('starts you in the bottom box, against the least experienced', () => {
    const l = newLeague();
    expect(yourBox(l)).toBe(BOXES - 1);
    expect(toPlay(l).sort()).toEqual(['JUNIOR', 'LOBBER', 'NEWBIE']);
    expect(everyone(l)).toHaveLength(LEAGUE.length + 1);
  });

  it('everyone plays everyone once, a pair at a time', () => {
    let l = newLeague();
    for (let i = 1; i < BOX_SIZE - 1; i++) {
      l = record(l, toPlay(l)[1] ?? toPlay(l)[0], i % 2 === 0, 3, true, mulberry32(i)).league;
      expect(table(l.boxes[2], l.results).map((r) => r.played)).toEqual([i, i, i, i]);
      const pairs = l.results.map((r) => [r.winner, r.loser].sort().join());
      expect(new Set(pairs).size).toBe(pairs.length);
    }
    // Playing someone twice counts for nothing.
    const met = ['JUNIOR', 'LOBBER', 'NEWBIE'].find((id) => !toPlay(l).includes(id))!;
    expect(record(l, met, true, 9, false, mulberry32(1)).league).toBe(l);
  });

  it('win your box and go up, to the top; lose it all and come down', () => {
    let l = newLeague();
    for (const to of [1, 0, 0]) {
      const r = playRound(l, true, mulberry32(l.round));
      expect(r.ended).toMatchObject({ place: 0, to });
      l = r.league;
      expect(l.results).toEqual([]);
      expect(everyone(l)).toEqual(everyone(newLeague()));
      expect(l.boxes.every((b) => b.length === BOX_SIZE)).toBe(true);
    }
    for (const to of [1, 2, 2]) {
      const r = playRound(l, false);
      expect(r.ended!.to).toBe(to);
      l = r.league;
    }
    expect(l.round).toBe(7);
  });

  it('table: points, then points difference, then who started higher', () => {
    const box = ['A', 'B', 'C', 'D'];
    const r = (winner: string, loser: string, margin: number, close = false) => ({ winner, loser, margin, close });
    expect(table(box, []).map((x) => x.id)).toEqual(box);
    expect(table(box, [r('C', 'A', 2, true), r('B', 'D', 6)]).map((x) => [x.id, x.points])).toEqual([['B', 3], ['C', 3], ['A', 1], ['D', 0]]);
  });

  it('better members usually finish above weaker ones', () => {
    let champion = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const { league } = playRound(newLeague(), true, mulberry32(seed));
      if (league.boxes[0].includes('CHAMPION')) champion++;
      expect(league.boxes[0]).not.toContain(YOU);
    }
    expect(champion).toBeGreaterThan(170);
    expect(champion).toBeLessThanOrEqual(200);
  });

  it('is saved, with what it means for you', () => {
    expect(saveBoxMatch('NEWBIE', true, [[11, 4]], mulberry32(1))).toMatch(/^Box 3: you're (1st|2nd) with 3 points, and 2 to play\.$/);
    expect(loadLeague().results[0]).toEqual({ winner: YOU, loser: 'NEWBIE', margin: 7, close: false });
    saveBoxMatch('JUNIOR', false, [[11, 9], [2, 11], [3, 11]], mulberry32(1));
    // Took a game, so a point for losing.
    expect(loadLeague().results[2]).toMatchObject({ winner: 'JUNIOR', loser: YOU, close: true, margin: 5 });
    saveBoxMatch('LOBBER', true, [[11, 0]], mulberry32(1));
    expect(loadLeague()).toMatchObject({ round: 2, results: [], last: { from: 2 } });
  });

  it('nonsense in storage is a new league', () => {
    for (const bad of ['{', '7', '{"round":2}', JSON.stringify({ ...newLeague(), boxes: [['YOU'], [], []] })]) {
      store.set('backToTheT.boxLeague', bad);
      expect(loadLeague()).toEqual(newLeague());
    }
    // A sound league with odd results keeps everyone's place.
    const l = playRound(newLeague(), true).league;
    store.set('backToTheT.boxLeague', JSON.stringify({ ...l, results: [{ winner: 'NOBODY' }] }));
    expect(loadLeague()).toMatchObject({ round: 2, boxes: l.boxes, results: [] });
  });
});

describe('playing it', () => {
  it('pick an opponent, play them on the box\'s ball, and it counts', () => {
    const a = app('box');
    const setup = new SetupScene(a);
    a.tap('ArrowDown');
    setup.update();
    a.input.endStep();
    const first = opponentIn(loadLeague());
    a.tap('ArrowRight');
    setup.update();
    a.input.endStep();
    setup.render(stubContext());
    expect(a.settings.box).not.toBe(first);
    const s = new MatchScene(a);
    expect(s.sim.players[1].name).toBe(a.settings.box);
    expect(s.sim.ballType.id).toBe('blue');
    // The last point of the match.
    const { match } = s.sim;
    match.scores = [10, 3];
    const picked = a.settings.box!;
    const outcome = match.pointWon(0);
    const mode = (s as unknown as { mode: { onEvent(e: unknown): void; results(): GameOverScene } }).mode;
    mode.onEvent({ type: 'rallyEnd', result: { winner: 0, loser: 1, call: 'NOT UP' }, outcome, at: { x: 3, y: 0, z: 5 } });
    expect(loadLeague().results[0]).toEqual({ winner: YOU, loser: picked, margin: 8, close: false });
    const over = mode.results();
    over.render(stubContext());
    expect(toPlay(loadLeague())).toContain(a.settings.box);
    expect(a.settings.box).not.toBe(picked);
  });

  it('the new members are people in their own right, and the left-hander is one', () => {
    expect(new Set(LEAGUE.map((m) => lookFor(m.short, 1))).size).toBe(LEAGUE.length);
    const l = newLeague();
    l.boxes = [l.boxes[0].map((id) => (id === 'LEFTY' ? 'NEWBIE' : id)), l.boxes[1], l.boxes[2].map((id) => (id === 'NEWBIE' ? 'LEFTY' : id))];
    store.set('backToTheT.boxLeague', JSON.stringify(l));
    expect(new MatchScene(app('box', { box: 'LEFTY' })).sim.players[1].lefty).toBe(true);
  });
});
