import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl, stepWith, type Controller } from '../src/game/controllers';
import { RallyRecorder, ReplayPlayer } from '../src/game/replay';
import { DT, newSim } from './headless';

/** A CPU match recorded the way the versus mode does it: each step's events, then a snapshot. */
function recordedMatch(seed: number) {
  const type = BALL_TYPES[1];
  const rng = mulberry32(seed);
  const sim = newSim(type, rng);
  const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
  const rec = new RallyRecorder();
  let shots = 0;
  let longest = 0;
  for (let t = 0; !(sim.matchOver && sim.stateTimer <= 0) && t < 1500; t += DT) {
    const events = stepWith(sim, cpus, DT);
    for (const ev of events) {
      if (ev.type === 'strike') shots++;
      else if (ev.type === 'serveReady') {
        longest = Math.max(longest, shots);
        shots = 0;
      }
    }
    rec.record(sim, events);
  }
  longest = Math.max(longest, shots);
  rec.finish();
  return { rec, longest };
}

describe('instant replays', () => {
  const { rec, longest } = recordedMatch(21);
  const best = rec.best!;

  it('keeps the longest rally of the match', () => {
    expect(best.shots).toBe(longest);
    expect(best.frames.length).toBeGreaterThan(60);
  });

  it('frames are snapshots: later play does not change them', () => {
    const f = best.frames[10];
    const copy = { x: f.players[0].x, bx: f.ball.x };
    expect(f.players[0]).not.toBe(best.frames[11].players[0]);
    expect({ x: f.players[0].x, bx: f.ball.x }).toEqual(copy);
  });

  it('each frame interpolates from the one before', () => {
    for (let i = 1; i < 30; i++) {
      expect(best.frames[i].players[1].px).toBe(best.frames[i - 1].players[1].x);
      expect(best.frames[i].ball.pz).toBe(best.frames[i - 1].ball.z);
    }
  });

  it('plays back at the given speed, with every shot sound once', () => {
    const player = new ReplayPlayer(best, 0.5, 'REPLAY');
    let strikes = 0;
    let t = 0;
    while (!player.done && t < 600) {
      for (const ev of player.update(DT)) if (ev.type === 'strike') strikes++;
      t += DT;
    }
    expect(player.done).toBe(true);
    expect(strikes).toBe(best.shots);
    // Frames are 60 a second of match time; at half speed that's twice as long.
    expect(t).toBeCloseTo(((best.frames.length - 1) / 60) * 2, 0);
    expect(player.alpha()).toBe(1);
  });
});
