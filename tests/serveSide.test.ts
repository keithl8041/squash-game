import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { COURT } from '../src/game/court';
import type { MatchSim, SimEvent } from '../src/game/sim';
import { strikeTime } from '../src/game/serve';
import { SERVES, intentForServe } from '../src/game/shots';
import { DT, newSim } from './headless';

function serving(box: 'L' | 'R', seed = 1): MatchSim {
  const sim = newSim(BALL_TYPES[1], mulberry32(seed), [1, 1]);
  sim.match.box[sim.match.server] = box;
  (sim as unknown as { setupServe(): void }).setupServe();
  return sim;
}
const run = (sim: MatchSim, seconds: number, mine: Partial<PlayerIntent> = {}): SimEvent[] => {
  const out: SimEvent[] = [];
  for (let t = 0; t < seconds; t += DT) {
    const me = { ...NO_INTENT, ...mine };
    out.push(...sim.step(DT, sim.match.server === 0 ? [me, NO_INTENT] : [NO_INTENT, me]));
  }
  return out;
};
const tap = (sim: MatchSim, i: Partial<PlayerIntent>) => run(sim, DT / 2, i);
const side = (sim: MatchSim) => Math.sign(sim.ball.x - sim.players[sim.match.server].x);

describe('serve stance follows where you stand in the box', () => {
  it.each(['L', 'R'] as const)('%s box: step left for the left side, right for the right', (box) => {
    const sim = serving(box);
    expect(side(sim)).toBe(box === 'L' ? 1 : -1);
    const step = (mx: number) => { run(sim, 0.35, { mx }); run(sim, 0.4); };
    step(-1);
    expect(side(sim)).toBe(-1);
    step(1); step(1);
    expect(side(sim)).toBe(1);
    step(-1); step(-1);
    expect(side(sim)).toBe(-1);
  });

  it('the swing is on the side the ball was thrown, even if you shuffle across', () => {
    const sim = serving('L');
    run(sim, 0.35, { mx: -1 });
    run(sim, 0.3);
    tap(sim, { soft: true });
    const p = sim.players[sim.match.server];
    expect(p.anim?.side).toBe(-1);
    run(sim, strikeTime('lobServe') - DT, { mx: 0.4 });
    tap(sim, { soft: true });
    expect(p.anim).toMatchObject({ phase: 'swing', side: -1 });
  });

  it('the ball crosses smoothly and never goes into the wall', () => {
    const sim = serving('L');
    let last = sim.ball.x;
    for (let i = 0; i < 240; i++) {
      run(sim, DT / 2, { mx: i < 120 ? -1 : 1 });
      expect(Math.abs(sim.ball.x - last)).toBeLessThan(0.08);
      expect(sim.ball.x).toBeGreaterThan(0.1);
      last = sim.ball.x;
    }
  });

  it('well-timed serves stay good from either side, even against the wall', () => {
    for (const box of ['L', 'R'] as const) for (const mx of [-1, 1]) for (const kind of SERVES) {
      let faults = 0;
      for (let seed = 1; seed <= 25; seed++) {
        const sim = serving(box, seed);
        const p = sim.players[sim.match.server];
        // As far that way as the box allows.
        const x0 = box === 'L' ? 0 : COURT.width - COURT.boxSize;
        p.place(mx < 0 ? x0 + 0.3 : x0 + COURT.boxSize - 0.3, p.z);
        run(sim, 0.3);
        const i = intentForServe(kind);
        const press = { hard: i.button === 'hard', soft: i.button === 'soft', mz: i.mz };
        tap(sim, press);
        run(sim, strikeTime(kind) - DT);
        tap(sim, { hard: true });
        // The receiver leaves it: a good serve isn't called until its second bounce.
        const end = run(sim, 4).find((e) => e.type === 'rallyEnd');
        if (end?.type === 'rallyEnd' && end.result.winner !== sim.match.server && end.result.call !== 'NOT UP') faults++;
      }
      expect(faults, `${box} ${mx} ${kind}`).toBeLessThanOrEqual(4);
    }
  });
});
