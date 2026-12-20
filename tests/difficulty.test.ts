import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES, type CpuSkill } from '../src/game/ballTypes';
import { CpuController } from '../src/game/cpu';
import type { PlayerIntent } from '../src/game/controls';
import { MatchSim } from '../src/game/sim';

const DT = 1 / 120;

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
    const sim = new MatchSim(type, ['H', 'C'], ['#00f', '#f00'], [1, type.cpu.aimError], rng);
    const ctl = [new CpuController(sim.players[0], HUMAN, rng), new CpuController(sim.players[1], type.cpu, rng)];
    ctl.forEach((c) => c.onRallyStart());
    let lastMove = { mx: 0, mz: 0 };
    for (let t = 0; !(sim.matchOver && sim.stateTimer <= 0) && t < 1500; t += DT) {
      const h: PlayerIntent = ctl[0].think(DT, sim.world(0));
      if ((h.hard || h.soft) && sim.state === 'rally') {
        delete h.shotDir;
        h.mx = lastMove.mx;
        h.mz = lastMove.mz;
      } else lastMove = { mx: h.mx, mz: h.mz };
      for (const ev of sim.step(DT, [h, ctl[1].think(DT, sim.world(1))])) {
        if (ev.type === 'strike') ctl.forEach((c) => c.onStrike(ev.player));
        else if (ev.type === 'serveReady') ctl.forEach((c) => c.onRallyStart());
        else if (ev.type === 'rallyEnd' && !ev.result.replay) ev.result.winner === 0 ? human++ : cpu++;
      }
    }
  }
  return { human, cpu };
}

describe('difficulty ladder (human-like bot vs CPU)', () => {
  it('blue dot is winnable for a decent player', () => {
    const r = play(0, 3);
    expect(r.human).toBeGreaterThan(r.cpu);
  }, 30000);

  it('double yellow is still hard', () => {
    const r = play(3, 3);
    expect(r.cpu).toBeGreaterThan(r.human * 1.5);
  }, 30000);
});
