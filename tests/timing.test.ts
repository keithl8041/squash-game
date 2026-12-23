import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { NO_INTENT } from '../src/game/controls';
import { MatchSim, type SimEvent } from '../src/game/sim';
import { arrivals, depthOf, nearest, timedShot, windows, zoneAt } from '../src/game/timing';
import { restore, snapshot } from '../src/game/snapshot';
import { MatchScene } from '../src/scenes/match';
import { DT, newSim, playOut } from './headless';
import { app, runScene } from './tools/sceneKit';
import { TimingBot, type Aim } from './tools/timingBot';

/** Feed a ball past a standing player and swing `off` seconds from the ideal; every event that follows. */
function swing(off: number, press: { hard?: boolean; soft?: boolean; mz?: number }, ball = 1, vz = 0): SimEvent[] {
  const sim = new MatchSim(BALL_TYPES[ball], ['A', 'B'], ['#00f', '#f00'], [1, 1], mulberry32(3));
  sim.practice = true;
  sim.warmUp();
  const p = sim.players[0];
  p.place(1.6, 6.2);
  p.timed = true;
  sim.feed({ kind: 'aim', xLand: 0.9, zLand: 5, ty: 2, err: 0 }, 3.2, 5.5, 0);
  const out: SimEvent[] = [];
  let pressed = false;
  for (let i = 0; i < 360; i++) {
    const n: ReturnType<typeof nearest> = pressed ? null : nearest(arrivals(sim.ball, sim.referee, p));
    const go: boolean = n !== null && n.off >= off;
    pressed ||= go;
    // Already running this fast as the swing starts.
    if (go) p.vz = vz;
    out.push(...sim.step(DT, [go ? { ...NO_INTENT, ...press } : NO_INTENT, NO_INTENT]));
  }
  expect(pressed).toBe(true);
  return out;
}
const shot = (evs: SimEvent[]) => evs.find((e) => e.type === 'strike' && e.player === 0) as Extract<SimEvent, { type: 'strike' }> | undefined;

describe('timing shot control', () => {
  it.each([0, 1, 2, 3])('ball %i: early goes cross, on time straight, late is a boast', (ball) => {
    const w = windows(BALL_TYPES[ball].assist);
    expect(shot(swing(-w.on - w.early / 2, { hard: true }, ball))?.kind).toBe('crossDrive');
    expect(shot(swing(0, { hard: true }, ball))?.kind).toBe('drive');
    expect(shot(swing(w.on + w.late / 2, { hard: true }, ball))?.kind).toBe('boast');
  });

  it('soft: drops, or lobs holding back; late is loose, not a boast', () => {
    const w = windows(BALL_TYPES[1].assist);
    const [early, late] = [-w.on - w.early / 2, w.on + w.late / 2];
    expect(shot(swing(early, { soft: true }))?.kind).toBe('crossDrop');
    expect(shot(swing(0, { soft: true }))?.kind).toBe('drop');
    expect(shot(swing(late, { soft: true }))?.kind).toBe('drop');
    expect(shot(swing(late, { soft: true }))!.quality).toBeLessThan(0.65);
    expect(timedShot('soft', 'back', 'on')).toBe('lob');
    expect(timedShot('soft', 'back', 'early')).toBe('crossLob');
    expect(timedShot('soft', 'forward', 'on')).toBe('drop');
  });

  it('forward + hard: a kill, across if early, still a boast if late', () => {
    const w = windows(BALL_TYPES[1].assist);
    expect(shot(swing(0, { hard: true, mz: -1 }))?.kind).toBe('kill');
    expect(shot(swing(-w.on - w.early / 2, { hard: true, mz: -1 }))?.kind).toBe('crossKill');
    expect(shot(swing(w.on + w.late / 2, { hard: true, mz: -1 }))?.kind).toBe('boast');
    expect(timedShot('hard', 'back', 'on')).toBe('drive');
  });

  it('forward and back count even at a run that way, but not a slight tilt of the stick', () => {
    expect(shot(swing(0, { hard: true, mz: -1 }, 1, -5))?.kind).toBe('kill');
    // Slower than the ball, so it still comes past.
    expect(shot(swing(0, { soft: true, mz: 1 }, 1, 3.5))?.kind).toBe('lob');
    expect(shot(swing(0, { hard: true, mz: -0.4 }))?.kind).toBe('drive');
    expect([-1, -0.4, 0, 0.4, 1].map(depthOf)).toEqual(['forward', null, null, null, 'back']);
  });

  it('is truest in the middle of the window', () => {
    const w = windows(BALL_TYPES[1].assist);
    expect(shot(swing(0, { hard: true }))!.quality).toBeGreaterThan(shot(swing(w.on * 0.8, { hard: true }))!.quality);
  });

  it('far too early misses, and says so', () => {
    const evs = swing(-0.5, { hard: true });
    expect(shot(evs)).toBeUndefined();
    expect(evs.find((e) => e.type === 'mistime')).toMatchObject({ player: 0, early: true });
  });

  it('easier balls have wider windows', () => {
    expect(windows(1).on).toBeGreaterThan(windows(0).on);
    expect([-1, -0.15, 0, 0.15, 1].map((o) => zoneAt(o, 0))).toEqual(['tooEarly', 'early', 'on', 'late', 'tooLate']);
  });

  it('both buttons still dive', () => {
    const sim = newSim(BALL_TYPES[1], mulberry32(1));
    sim.practice = true;
    const p = sim.players[0];
    p.timed = true;
    p.place(4.5, 5);
    sim.feed({ kind: 'aim', xLand: 1, zLand: 5, ty: 1.5, err: 0 }, 3, 5);
    sim.step(DT, [{ ...NO_INTENT, hard: true }, NO_INTENT]);
    for (let i = 0; i < 6; i++) sim.step(DT, [NO_INTENT, NO_INTENT]);
    sim.step(DT, [{ ...NO_INTENT, soft: true }, NO_INTENT]);
    expect(p.isDiving()).toBe(true);
  });

  it('with a human wobble, most swings play the shot they were aimed at', () => {
    let hits = 0;
    let right = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const type = BALL_TYPES[2];
      const rng = mulberry32(seed);
      const sim = newSim(type, rng, [1, type.cpu.aimError]);
      const cycle: Aim[] = ['on', 'early', 'on', 'late'];
      let i = 0;
      const bot = new TimingBot(sim, 0, type.cpu, rng, 0.05, () => cycle[i++ % 4]);
      playOut(sim, [bot, new CpuControl(sim, 1, type.cpu, rng)], (ev) => {
        if (ev.type !== 'strike' || ev.player !== 0 || !ev.zone) return;
        hits++;
        if (ev.zone === bot.aimed) right++;
      });
    }
    expect(hits).toBeGreaterThan(40);
    expect(right / hits).toBeGreaterThan(0.75);
  });

  it('survives a snapshot', () => {
    const type = BALL_TYPES[1];
    const sim = newSim(type, mulberry32(5));
    sim.players[0].timed = true;
    const copy = newSim(type, mulberry32(9));
    restore(copy, snapshot(sim));
    expect(copy.players[0].timed).toBe(true);
  });

  it('is only for the humans who chose it', () => {
    // Timing is the default.
    const on = new MatchScene(app('1p'));
    expect(on.sim.players.map((p) => p.timed)).toEqual([true, false]);
    expect(new MatchScene(app('2p', {}, { shotControl: 'timing' })).sim.players.map((p) => p.timed)).toEqual([true, true]);
    expect(new MatchScene(app('1p', {}, { shotControl: 'direction' })).sim.players.map((p) => p.timed)).toEqual([false, false]);
  });

  it.each([0, 1, 2, 3])('the match screen runs and draws with it (ball %i)', (ballIndex) => {
    runScene(app('1p', { ballIndex }, { shotControl: 'timing' }), 15);
  });
});
