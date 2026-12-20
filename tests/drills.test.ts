import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { CpuController } from '../src/game/cpu';
import { DRILLS, DrillRunner, recordBest, type DrillBests } from '../src/game/drills';
import { MatchSim } from '../src/game/sim';

const DT = 1 / 120;
const drill = (id: string) => DRILLS.find((d) => d.id === id)!;

function run(id: string, player: (sim: MatchSim, runner: DrillRunner) => PlayerIntent, onStrike?: (p: number) => void) {
  const type = BALL_TYPES[1];
  const sim = new MatchSim(type, ['P', 'F'], ['#00f', '#f00'], [1, 1], mulberry32(4));
  const runner = new DrillRunner(drill(id), sim, 7);
  for (let t = 0; t < 120 && !runner.done; t += DT) {
    for (const ev of sim.step(DT, [player(sim, runner), NO_INTENT])) {
      runner.onEvent(ev);
      if (ev.type === 'strike') onStrike?.(ev.player);
    }
    runner.update(DT);
  }
  return { runner, sim };
}

describe('drills', () => {
  it('length drill: a decent player finishes it and scores', () => {
    const rng = mulberry32(1);
    let ctl: CpuController | null = null;
    const { runner } = run(
      'length',
      (sim) => (ctl ??= new CpuController(sim.players[0], BALL_TYPES[1].cpu, rng)).think(DT, sim.world(0)),
      (p) => ctl?.onStrike(p),
    );
    expect(runner.done).toBe(true);
    expect(runner.rep).toBe(10);
    expect(runner.score).toBeGreaterThan(4);
    expect(runner.score).toBeLessThanOrEqual(runner.maxScore);
  });

  it('standing still scores nothing', () => {
    const { runner } = run('drop', () => NO_INTENT);
    expect(runner.done).toBe(true);
    expect(runner.score).toBe(0);
  });

  it('ghosting: run to each target and back to the T, timed', () => {
    const steer = (sim: MatchSim, r: DrillRunner): PlayerIntent => {
      const p = sim.players[0];
      const t = r.wantsT() ? { x: 3.2, z: 5.49 } : r.targets()[0];
      if (!t) return NO_INTENT;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const l = Math.hypot(dx, dz) || 1;
      return { mx: dx / l, mz: dz / l, hard: false, soft: false };
    };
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
    const rng = mulberry32(3);
    let ctl: CpuController | null = null;
    const { runner } = run(
      'length',
      (sim) => (ctl ??= new CpuController(sim.players[0], { ...BALL_TYPES[3].cpu, aimError: 0.2 }, rng)).think(DT, sim.world(0)),
      (p) => ctl?.onStrike(p),
    );
    expect(runner.shotPoints).toBeGreaterThan(0);
    expect(runner.recoverPoints).toBeGreaterThan(0);
    expect(runner.score).toBe(runner.shotPoints + runner.recoverPoints);
  });
});
