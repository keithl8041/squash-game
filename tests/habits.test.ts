import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { NO_INTENT } from '../src/game/controls';
import { MANNERS, habitsOf } from '../src/game/habits';
import { LADDER } from '../src/game/ladder';
import type { ActKind } from '../src/game/reactions';
import type { MatchSim } from '../src/game/sim';
import { restore, snapshot } from '../src/game/snapshot';
import { evalPose } from '../src/render/rig';
import { DT, newSim } from './headless';

const HABITS: ActKind[] = ['glance', 'glanceR', 'check', 'tapShoe', 'loosen', 'toes', 'twirl', 'tug', 'brow', 'lace'];
const fidgeting = (sim: MatchSim, i: number) => HABITS.includes(sim.players[i].act?.kind as ActKind);
const idle = (sim: MatchSim) => sim.step(DT, [NO_INTENT, NO_INTENT]);
const tap = { ...NO_INTENT, soft: true };

/** Waits until player `i` is in the middle of a habit. */
function untilHabit(i: number): MatchSim {
  const sim = newSim(BALL_TYPES[2], mulberry32(1));
  for (let k = 0; k < 120 * 60; k++) {
    idle(sim);
    if (sim.toss === null && fidgeting(sim, i) && sim.players[i].act!.t > 0.2) return sim;
  }
  throw new Error('no habit');
}

describe('habits before the serve', () => {
  it('both players have them, only their own favourites (and the odd shoelace)', () => {
    const sim = newSim(BALL_TYPES[2], mulberry32(1));
    const seen = [new Set<string>(), new Set<string>()];
    for (let k = 0; k < 120 * 120; k++) {
      idle(sim);
      seen.forEach((s, i) => fidgeting(sim, i) && s.add(sim.players[i].act!.kind.replace('glanceR', 'glance')));
    }
    const [srv, rcv] = [sim.match.server, 1 - sim.match.server];
    const own = [habitsOf(sim.players[srv]).serving, habitsOf(sim.players[rcv]).receiving];
    expect([...seen[srv]].sort()).toEqual([...own[0]].sort());
    expect([...seen[rcv]].filter((k) => k !== 'lace').sort()).toEqual([...own[1]].sort());
  });

  it('kept waiting, the server catches the ball and starts again, without it jumping', () => {
    const sim = newSim(BALL_TYPES[2], mulberry32(1));
    let [y, catches, was] = [sim.ball.y, 0, sim.bounce];
    for (let k = 0; k < 120 * 30; k++) {
      idle(sim);
      expect(Math.abs(sim.ball.y - y)).toBeLessThan(0.1);
      if (was !== null && sim.bounce === null) catches++;
      [y, was] = [sim.ball.y, sim.bounce];
    }
    expect(catches).toBeGreaterThan(3);
  });

  it('a tap mid-habit throws the ball at once and ends everyone\'s habits', () => {
    for (const i of [0, 1]) {
      const sim = untilHabit(i);
      const inHand = sim.bounce === null;
      const s = sim.match.server;
      const step = (own: typeof tap) => sim.step(DT, s === 0 ? [own, NO_INTENT] : [NO_INTENT, own]);
      let thrown = step(tap).some((e) => e.type === 'toss');
      if (inHand && i === s) expect(thrown).toBe(true);
      // Otherwise the ball has to come back to the hand first, as ever.
      for (let k = 0; !thrown && k < 0.2 / DT; k++) thrown = step(NO_INTENT).some((e) => e.type === 'toss');
      expect(thrown).toBe(true);
      expect([0, 1].some((n) => fidgeting(sim, n))).toBe(false);
    }
  });

  it('moving ends your own', () => {
    for (const i of [0, 1]) {
      const sim = untilHabit(i);
      const go = { ...NO_INTENT, mx: 1 };
      sim.step(DT, i === 0 ? [go, NO_INTENT] : [NO_INTENT, go]);
      expect(fidgeting(sim, i)).toBe(false);
      expect(sim.players[i].vx).toBeGreaterThan(0);
    }
  });

  it('restored in the middle of one, it carries on the same', () => {
    const sim = untilHabit(1);
    const copy = newSim(BALL_TYPES[2], mulberry32(9));
    restore(copy, snapshot(sim));
    for (let k = 0; k < 120 * 12; k++) {
      idle(sim);
      idle(copy);
    }
    expect(snapshot(copy)).toEqual(snapshot(sim));
  });

  // (A left-hander's pose is mirrored when it's drawn.)
  it('a glance back goes to the side the receiver is on, for left-handers too', () => {
    for (const lefty of [false, true]) {
      const look = (kind: ActKind) => evalPose({ x: 0, z: 0, facing: 0, speed: 0, runPhase: 0, anim: null, lefty, act: { kind, t: 0.45, prev: null } }).look![0] * (lefty ? -1 : 1);
      expect(look('glance')).toBeLessThan(-0.5);
      expect(look('glanceR')).toBeGreaterThan(0.5);
    }
    const seen = new Set<string>();
    for (const box of ['R', 'L'] as const) {
      const sim = newSim(BALL_TYPES[2], mulberry32(1));
      const s = sim.match.server;
      sim.match.box[s] = box;
      (sim as unknown as { setupServe(): void }).setupServe();
      for (let k = 0; k < 120 * 60; k++) {
        idle(sim);
        const act = sim.players[s].act?.kind;
        if (act === 'glance' || act === 'glanceR') seen.add(`${box} ${act}`);
      }
    }
    expect([...seen].sort()).toEqual(['L glanceR', 'R glance']);
  });

  it('every ladder player has some of their own', () => {
    for (const r of LADDER) expect(MANNERS).not.toContain(habitsOf({ name: r.short, who: 1, manner: undefined }));
  });
});
