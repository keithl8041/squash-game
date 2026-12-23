import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES, type CpuSkill } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { HumanLike, newSim, playOut } from './headless';

/**
 * A stand-in for a decent human: full speed, slower reactions, imprecise
 * press timing, misjudges where to stand by ~0.7 m (correcting as the ball
 * comes), never reads the opponent, and presses shots while still holding its
 * running keys.
 */
const HUMAN: CpuSkill = { reaction: 0.3, posError: 0.7, aimError: 1, speed: 1, pressJitter: 0.3, shotSense: 0.5, read: 0, pressLead: 0.55 };

/** Points won by the human-like bot and by the CPU over a few matches. */
function play(ballIndex: number, matches: number) {
  const type = BALL_TYPES[ballIndex];
  let human = 0;
  let cpu = 0;
  for (let seed = 1; seed <= matches; seed++) {
    const rng = mulberry32(seed * 77);
    const sim = newSim(type, rng, [1, type.cpu.aimError]);
    playOut(sim, [new HumanLike(sim, 0, HUMAN, rng), new CpuControl(sim, 1, type.cpu, rng)], (ev) => {
      if (ev.type === 'rallyEnd' && !ev.result.replay) ev.result.winner === 0 ? human++ : cpu++;
    });
  }
  return { human, cpu };
}

describe('difficulty ladder (human-like bot vs CPU)', () => {
  it('blue dot is winnable for a decent player', () => {
    // Enough matches that a few lucky rallies can't settle it.
    const r = play(0, 12);
    expect(r.human).toBeGreaterThan(r.cpu);
  }, 30000);

  it('double yellow is still hard', () => {
    const r = play(3, 12);
    expect(r.cpu).toBeGreaterThan(r.human * 1.5);
  }, 30000);
});
