import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl, type Controller } from '../src/game/controllers';
import type { PlayerIntent } from '../src/game/controls';
import { restore, snapshot } from '../src/game/snapshot';
import type { MatchSim } from '../src/game/sim';
import { DT, newSim } from './headless';

/** Plays a CPU match for a while, recording each step's intents. */
function playFor(seconds: number) {
  const type = BALL_TYPES[2];
  const sim = newSim(type, mulberry32(42));
  const ai = mulberry32(7);
  const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, ai), new CpuControl(sim, 1, type.cpu, ai)];
  const intents: [PlayerIntent, PlayerIntent][] = [];
  for (let t = 0; t < seconds; t += DT) {
    const step: [PlayerIntent, PlayerIntent] = [cpus[0].think(DT, sim), cpus[1].think(DT, sim)];
    intents.push(step);
    for (const ev of sim.step(DT, step)) for (const c of cpus) c.onEvent(ev);
  }
  return { sim, intents, type };
}

const replayInputs = (sim: MatchSim, intents: [PlayerIntent, PlayerIntent][]) => {
  for (const i of intents) sim.step(DT, i);
};

describe('match snapshots', () => {
  it('a snapshot survives JSON (it goes over the network)', () => {
    const { sim } = playFor(20);
    const s = snapshot(sim);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it('restoring onto a fresh sim reproduces the state exactly', () => {
    const { sim, type } = playFor(25);
    const fresh = newSim(type, mulberry32(999));
    restore(fresh, snapshot(sim));
    expect(snapshot(fresh)).toEqual(snapshot(sim));
  });

  it('from a restored snapshot, the same inputs give the same match: deterministic', () => {
    const { sim, type } = playFor(15);
    const mid = snapshot(sim);
    // Carry on with recorded inputs from a second run, on both the original and a restored copy.
    const more = playFor(10).intents;
    const copy = newSim(type, mulberry32(1));
    restore(copy, mid);
    replayInputs(sim, more);
    replayInputs(copy, more);
    expect(snapshot(copy)).toEqual(snapshot(sim));
    expect(sim.match.scores[0] + sim.match.scores[1]).toBeGreaterThan(0);
  });
});
