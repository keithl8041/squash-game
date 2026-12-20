// Shared headless match runner for tests (not a test file itself).
import { mulberry32, type Rng, type SeededRng } from '../src/engine/math';
import { BALL_TYPES, type BallType, type CpuSkill } from '../src/game/ballTypes';
import { CpuControl, stepWith, type Controller } from '../src/game/controllers';
import { MatchSim, type SimEvent } from '../src/game/sim';

export const DT = 1 / 120;

/** A match sim on a ball level; aim error multipliers default to that level's CPU for both. */
export function newSim(type: BallType, rng: SeededRng, aim: [number, number] = [type.cpu.aimError, type.cpu.aimError]): MatchSim {
  return new MatchSim(type, ['A', 'B'], ['#00f', '#f00'], aim, rng);
}

/** Steps the sim with these controllers until the match is over (or time runs out). */
export function playOut(
  sim: MatchSim,
  controllers: readonly [Controller, Controller],
  onEvent: (ev: SimEvent) => void = () => {},
  maxSeconds = 1500,
): { finished: boolean; seconds: number } {
  let t = 0;
  while (!(sim.matchOver && sim.stateTimer <= 0) && t < maxSeconds) {
    for (const ev of stepWith(sim, controllers, DT)) onEvent(ev);
    t += DT;
  }
  return { finished: sim.matchOver, seconds: t };
}

/** Two CPUs of one ball level play a full match. */
export function cpuMatch(ballIndex: number, seed: number, onEvent?: (ev: SimEvent) => void) {
  const type = BALL_TYPES[ballIndex];
  const rng = mulberry32(seed);
  const sim = newSim(type, rng);
  const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
  return { sim, ...playOut(sim, cpus, onEvent) };
}

/**
 * A CPU playing like a human at a keyboard: it presses shots while still
 * holding its running keys, and never sets a deliberate shot direction.
 */
export class HumanLike implements Controller {
  readonly kind = 'cpu';
  readonly label = 'H';
  private cpu: CpuControl;
  private lastMove = { mx: 0, mz: 0 };

  constructor(sim: MatchSim, player: 0 | 1, skill: CpuSkill, rng: Rng) {
    this.cpu = new CpuControl(sim, player, skill, rng);
  }

  think(dt: number, sim: MatchSim) {
    const h = this.cpu.think(dt);
    if ((h.hard || h.soft) && sim.state === 'rally') {
      delete h.shotDir;
      h.mx = this.lastMove.mx;
      h.mz = this.lastMove.mz;
    } else this.lastMove = { mx: h.mx, mz: h.mz };
    return h;
  }

  onEvent(ev: SimEvent): void {
    this.cpu.onEvent(ev);
  }
}
