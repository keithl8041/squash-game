import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl, IdleControl, stepWith, type Controller } from '../src/game/controllers';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { DRILLS, DrillRunner, recordBest, type DrillBests } from '../src/game/drills';
import type { CpuSkill } from '../src/game/ballTypes';
import type { MatchSim } from '../src/game/sim';
import { DT, newSim } from './headless';

const drill = (id: string) => DRILLS.find((d) => d.id === id)!;

/** Runs a drill to the end with this controller as the player. */
function run(id: string, player: (sim: MatchSim, runner: DrillRunner) => Controller) {
  const sim = newSim(BALL_TYPES[1], mulberry32(4), [1, 1]);
  const runner = new DrillRunner(drill(id), sim, 7);
  const controllers: [Controller, Controller] = [player(sim, runner), new IdleControl()];
  for (let t = 0; t < 120 && !runner.done; t += DT) {
    for (const ev of stepWith(sim, controllers, DT)) runner.onEvent(ev);
    runner.update(DT);
  }
  return { runner, sim };
}

const cpu = (skill: CpuSkill, seed: number) => (sim: MatchSim) => new CpuControl(sim, 0, skill, mulberry32(seed));
/** A controller from a plain function. */
const fn = (think: (sim: MatchSim) => PlayerIntent): Controller => ({ kind: 'human', label: 'P1', think: (_dt, sim) => think(sim), onEvent() {} });

describe('drills', () => {
  it('length drill: a decent player finishes it and scores', () => {
    const { runner } = run('length', cpu(BALL_TYPES[1].cpu, 1));
    expect(runner.done).toBe(true);
    expect(runner.rep).toBe(10);
    expect(runner.score).toBeGreaterThan(4);
    expect(runner.score).toBeLessThanOrEqual(runner.maxScore);
  });

  it('standing still scores nothing', () => {
    const { runner } = run('drop', () => fn(() => NO_INTENT));
    expect(runner.done).toBe(true);
    expect(runner.score).toBe(0);
  });

  it('ghosting: run to each target and back to the T, timed', () => {
    const steer = (sim: MatchSim, r: DrillRunner): Controller => fn(() => {
      const p = sim.players[0];
      const t = r.wantsT() ? { x: 3.2, z: 5.49 } : r.targets()[0];
      if (!t) return NO_INTENT;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const l = Math.hypot(dx, dz) || 1;
      return { mx: dx / l, mz: dz / l, hard: false, soft: false };
    });
    const { runner } = run('ghost', steer);
    expect(runner.done).toBe(true);
    expect(runner.rep).toBe(12);
    expect(runner.score).toBeGreaterThan(10);
    expect(runner.score).toBeLessThan(60);
  });

  it('keeps the best: highest points, fastest time', () => {
    const b: DrillBests = {};
    expect(recordBest(b, drill('length'), 12)).toBe(true);
    expect(recordBest(b, drill('length'), 9)).toBe(false);
    expect(b.length).toBe(12);
    expect(recordBest(b, drill('ghost'), 30)).toBe(true);
    expect(recordBest(b, drill('ghost'), 26)).toBe(true);
    expect(b.ghost).toBe(26);
  });
});

describe('drill scoring', () => {
  it('a quick recovery does not cut off the shot: both points count', () => {
    // A bot that plays a good drive, then sprints straight back to the T.
    const { runner } = run('length', cpu({ ...BALL_TYPES[3].cpu, aimError: 0.2 }, 3));
    expect(runner.shotPoints).toBeGreaterThan(0);
    expect(runner.recoverPoints).toBeGreaterThan(0);
    expect(runner.score).toBe(runner.shotPoints + runner.recoverPoints);
  });
});
