import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { PLAYER } from '../src/game/player';
import type { SimEvent } from '../src/game/sim';
import { restore, snapshot } from '../src/game/snapshot';
import { arrivals, nearest, windows } from '../src/game/timing';
import { DT, newSim, playOut } from './headless';

const HARD: PlayerIntent = { ...NO_INTENT, hard: true, hold: { hard: true, soft: false } };
const HOLD: PlayerIntent = { ...NO_INTENT, hold: { hard: true, soft: false } };

/** A lob dropping by a standing player; `at` says what they press each step. */
function lobbed(timed: boolean, ball = 1) {
  const sim = newSim(BALL_TYPES[ball], mulberry32(3), [1, 1]);
  sim.practice = true;
  sim.warmUp();
  const p = sim.players[0];
  p.place(1.6, 6.4);
  p.timed = timed;
  sim.feed({ kind: 'aim', xLand: 1.1, zLand: 5.4, ty: 3.6, err: 0 }, 3.2, 5.5, 0);
  const run = (at: (t: number) => PlayerIntent, seconds = 3.5) => {
    const out: SimEvent[] = [];
    for (let t = 0; t < seconds; t += DT) out.push(...sim.step(DT, [at(t), NO_INTENT]));
    return out;
  };
  const due = () => nearest(arrivals(sim.ball, sim.referee, p));
  const mine = (evs: SimEvent[]) => evs.find((e) => e.type === 'strike' && e.player === 0) as Extract<SimEvent, { type: 'strike' }> | undefined;
  return { sim, p, run, due, mine };
}

/** Presses at `from`, and lets go once charged and the ball is `off` seconds from ideal. */
function charge(c: ReturnType<typeof lobbed>, off = 0, from = 0.05) {
  let [down, gone] = [false, false];
  return (t: number) => {
    if (t < from || gone) return NO_INTENT;
    if (!down) {
      down = true;
      return HARD;
    }
    const n = c.due();
    if (c.p.charged() === 1 && n && n.off >= off && n.off < 0.3) gone = true;
    return gone ? NO_INTENT : HOLD;
  };
}

describe('power kill', () => {
  it.each([[0, true], [1, true], [2, true], [3, true], [0, false], [1, false], [2, false], [3, false]])('ball %i, timing %s: held under a lob and let go, it is a power kill', (ball, timed) => {
    const c = lobbed(timed, ball);
    const s = c.mine(c.run(charge(c)));
    expect(s).toMatchObject({ kind: 'kill', power: true });
    expect(s!.quality).toBeGreaterThanOrEqual(0.85);
    expect(c.p.charge).toBeNull();
  });

  it('timing: let go early and it goes across; late, the charge is wasted on a boast', () => {
    const w = windows(BALL_TYPES[1].assist);
    const early = lobbed(true);
    expect(early.mine(early.run(charge(early, -w.on - w.early / 2)))).toMatchObject({ kind: 'crossKill', power: true });
    const late = lobbed(true);
    const s = late.mine(late.run(charge(late, w.on + w.late / 2)));
    expect(s?.kind).toBe('boast');
    expect(s?.power).toBeUndefined();
  });

  it('not held for long enough, it is an ordinary shot', () => {
    for (const timed of [true, false]) {
      const c = lobbed(timed);
      let from = -1;
      const s = c.mine(c.run((t) => {
        const n = c.due();
        // Press with half a second to go, and let go on time.
        if (from < 0 && n && n.off > -0.5) {
          from = t;
          return HARD;
        }
        return from >= 0 && n && n.off < 0 ? HOLD : NO_INTENT;
      }));
      expect(s?.kind).toBe('drive');
      expect(s?.power).toBeUndefined();
    }
  });

  it('timing: a tap long before the ball does what it always did', () => {
    const c = lobbed(true);
    let tapped = false;
    const evs = c.run(() => {
      const n = c.due();
      if (tapped || !n || n.off < -0.6) return NO_INTENT;
      tapped = true;
      return HARD;
    });
    expect(tapped).toBe(true);
    expect(evs.find((e) => e.type === 'mistime')).toMatchObject({ player: 0, early: true });
  });

  it('held for ever, the ball gets past: no power kill, and nothing stays stuck', () => {
    for (const timed of [true, false]) {
      const c = lobbed(timed);
      const s = c.mine(c.run((t) => (t < DT / 2 ? HARD : HOLD), 5));
      expect(s?.power).toBeUndefined();
      expect(c.p.charge).toBeNull();
    }
  });

  it('winding up slows your feet, but a quick press does not', () => {
    const speed = (hold: boolean) => {
      const c = lobbed(true);
      c.p.place(1.6, 3.5);
      c.run((t) => ({ ...(!hold ? NO_INTENT : t < DT / 2 ? HARD : HOLD), mz: 1 }), 0.7);
      return c.p.speed();
    };
    expect(speed(false)).toBeGreaterThan(PLAYER.maxSpeed * 0.9);
    expect(speed(true)).toBeLessThan(PLAYER.maxSpeed * 0.6);
  });

  it('timing: pressing soft while winding up calls it off', () => {
    const c = lobbed(true);
    c.run((t) => (t < DT / 2 ? HARD : HOLD), 0.6);
    expect(c.p.charge).not.toBeNull();
    c.run(() => ({ ...HOLD, soft: true }), DT / 2);
    expect(c.p.charge).toBeNull();
    expect(c.p.dive).toBeNull();
  });

  it('it is harder than an ordinary kill from the same place, and stays lower off the floor', () => {
    const after = (press: (c: ReturnType<typeof lobbed>) => (t: number) => PlayerIntent) => {
      const c = lobbed(true, 0);
      const at = press(c);
      let [hit, top, floors] = [0, 0, 0];
      for (let t = 0; t < 3.5; t += DT) {
        for (const e of c.sim.step(DT, [at(t), NO_INTENT])) {
          if (e.type === 'strike' && e.player === 0) hit = e.speed;
          else if (hit && e.type === 'ball' && e.e.surface === 'floor') floors++;
        }
        if (hit && floors === 1) top = Math.max(top, c.sim.ball.y);
      }
      return { hit, top };
    };
    const power = after((c) => charge(c));
    const kill = after((c) => {
      let done = false;
      return () => {
        const n = c.due();
        if (done || !n || n.off < 0) return NO_INTENT;
        done = true;
        return { ...NO_INTENT, hard: true, mz: -1 };
      };
    });
    expect(kill.hit).toBeGreaterThan(5);
    expect(power.hit).toBeGreaterThan(kill.hit * 1.1);
    expect(power.top).toBeGreaterThan(0);
    expect(power.top).toBeLessThan(kill.top);
  });

  it('restored in the middle of a wind-up, it carries on the same (online play)', () => {
    for (const timed of [true, false]) {
      const c = lobbed(timed);
      c.run((t) => (t < DT / 2 ? HARD : HOLD), 0.7);
      const copy = lobbed(timed);
      restore(copy.sim, snapshot(c.sim));
      expect(copy.p.charge).toBe(c.p.charge);
      // Already holding: let go when it's there.
      const go = (x: typeof c) => {
        let gone = false;
        return x.mine(x.run(() => {
          const n = x.due();
          gone ||= x.p.charged() === 1 && n !== null && n.off >= 0;
          return gone ? NO_INTENT : HOLD;
        }));
      };
      expect(go(c)).toEqual(go(copy));
      expect(snapshot(copy.sim)).toEqual(snapshot(c.sim));
    }
  });

  it('computer players, who hold the button to disguise shots, never charge', () => {
    const type = BALL_TYPES[3];
    const rng = mulberry32(5);
    const sim = newSim(type, rng);
    let powered = 0;
    playOut(sim, [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)], (e) => {
      if (e.type === 'strike' && e.power) powered++;
    });
    expect(powered).toBe(0);
  });
});
