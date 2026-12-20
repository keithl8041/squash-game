import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl, IdleControl, stepWith, type Controller } from '../src/game/controllers';
import { BINDINGS, NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { T_POS } from '../src/game/court';
import type { MatchSim } from '../src/game/sim';
import { TUTORIAL_SPOT, TutorialRunner, tutorialSeen } from '../src/game/tutorial';
import { DT, newSim } from './headless';

const steer = (sim: MatchSim, t: { x: number; z: number }): PlayerIntent => {
  const p = sim.players[0];
  const dx = t.x - p.x;
  const dz = t.z - p.z;
  const l = Math.hypot(dx, dz);
  return l < 0.05 ? NO_INTENT : { mx: dx / l, mz: dz / l, hard: false, soft: false };
};

/** Follows the instructions: runs to the ring, back to the T, then plays the asked-for button. */
function pupil(sim: MatchSim, tut: TutorialRunner): Controller {
  const cpu = new CpuControl(sim, 0, { ...BALL_TYPES[3].cpu, aimError: 0.3 }, mulberry32(8));
  return {
    kind: 'human',
    label: 'P1',
    think(dt) {
      if (tut.id === 'move') return steer(sim, TUTORIAL_SPOT);
      if (tut.id === 'back' || (tut.id === 'recover' && tut.wantsT())) return steer(sim, T_POS);
      const i = cpu.think(dt);
      if (i.hard || i.soft) {
        const button = tut.id === 'soft' ? 'soft' : 'hard';
        i.hard = button === 'hard';
        i.soft = button === 'soft';
      }
      return i;
    },
    onEvent: (ev) => cpu.onEvent(ev),
  };
}

describe('first-run tutorial', () => {
  it('a player who follows the instructions gets through every step', () => {
    const sim = newSim(BALL_TYPES[1], mulberry32(3), [1, 1]);
    const tut = new TutorialRunner(sim, () => BINDINGS[0]);
    const controllers: [Controller, Controller] = [pupil(sim, tut), new IdleControl()];
    const seen: string[] = [];
    for (let t = 0; t < 180 && !tut.done; t += DT) {
      if (seen.at(-1) !== tut.id) seen.push(tut.id);
      for (const ev of stepWith(sim, controllers, DT)) tut.onEvent(ev);
      tut.update(DT, tut.id === 'end');
      for (const line of tut.lines()) expect(line.length).toBeGreaterThan(0);
    }
    expect(seen).toEqual(['move', 'back', 'hard', 'soft', 'recover', 'end']);
    expect(tut.done).toBe(true);
  });

  it('doing nothing never gets past the first step, and nothing breaks', () => {
    const sim = newSim(BALL_TYPES[1], mulberry32(3), [1, 1]);
    const tut = new TutorialRunner(sim, () => BINDINGS[0]);
    for (let t = 0; t < 20; t += DT) {
      for (const ev of stepWith(sim, [new IdleControl(), new IdleControl()], DT)) tut.onEvent(ev);
      tut.update(DT, true);
    }
    expect(tut.id).toBe('move');
  });

  it('counts as seen when storage is unavailable, so it never nags', () => {
    expect(tutorialSeen()).toBe(true);
  });
});
