import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl, stepWith, type Controller } from '../src/game/controllers';
import { predictContact } from '../src/render/contact';
import { rigInputFor } from '../src/render/entityRenderer';
import { skeletonFor, type RigInput } from '../src/render/rig';
import { DT, newSim } from './headless';

const world = (inp: RigInput, v: number[]) => {
  const c = Math.cos(inp.facing);
  const s = Math.sin(inp.facing);
  return [inp.x + c * v[0] - s * v[2], v[1] + (inp.hop ?? 0), inp.z + s * v[0] + c * v[2]];
};

/** A CPU match drawn frame by frame with the stepper on, collecting what the feet do. */
function watchFeet(seconds: number) {
  const type = BALL_TYPES[2];
  const rng = mulberry32(31);
  const sim = newSim(type, rng);
  const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
  let slides = 0;
  let planted = 0;
  let overstretch = 0;
  let maxLeg = 0;
  let steps = 0;
  let runSteps = 0;
  let runTime = 0;
  let hops = 0;
  let dragged = 0;
  let drawnSlides = 0;
  let footFrames = 0;
  const prevDrawn: (number[][] | null)[] = [null, null];
  const prev: ({ L: number[]; R: number[]; liftL: number; liftR: number } | null)[] = [null, null];
  for (let t = 0; t < seconds; t += DT) {
    stepWith(sim, cpus, DT);
    sim.players.forEach((p, i) => {
      const inp = rigInputFor(p, p.anim?.phase === 'prep' && !p.dive ? predictContact(sim.ball, sim.referee, p) : null, p.x, p.z, t);
      if (!inp.feet || p.dive) {
        prev[i] = null;
        return;
      }
      if ((inp.hop ?? 0) > 0.03) hops++;
      const k = skeletonFor(inp);
      // Where the legs actually put the feet, against where the stepper wanted them.
      const drawn = [world(inp, k.footL), world(inp, k.footR)];
      const wanted = [world(inp, inp.feet.L), world(inp, inp.feet.R)];
      drawn.forEach((d, j) => {
        footFrames++;
        if (Math.hypot(d[0] - wanted[j][0], d[2] - wanted[j][2]) > 0.03) dragged++;
        const pd = prevDrawn[i];
        const lift = j === 0 ? inp.feet!.L[1] : inp.feet!.R[1];
        if (pd && lift < 1e-4 && (inp.hop ?? 0) === 0 && Math.hypot(d[0] - pd[j][0], d[2] - pd[j][2]) > 0.003) drawnSlides++;
      });
      prevDrawn[i] = drawn;
      for (const [hip, foot] of [[k.hipL, k.footL], [k.hipR, k.footR]]) {
        const leg = Math.hypot(hip[0] - foot[0], hip[1] - foot[1], hip[2] - foot[2]);
        maxLeg = Math.max(maxLeg, leg);
        if (leg > 0.94 * 0.999 + 1e-3) overstretch++;
      }
      const L = world(inp, inp.feet.L);
      const R = world(inp, inp.feet.R);
      const pv = prev[i];
      if (pv) {
        for (const [now, before, lift, liftBefore] of [[L, pv.L, inp.feet.L[1], pv.liftL], [R, pv.R, inp.feet.R[1], pv.liftR]] as const) {
          if (lift < 1e-4 && liftBefore < 1e-4 && (inp.hop ?? 0) === 0) {
            planted++;
            if (Math.hypot(now[0] - before[0], now[2] - before[2]) > 0.003) slides++;
          }
          if (liftBefore < 1e-4 && lift >= 1e-4) {
            steps++;
            if (Math.hypot(p.vx, p.vz) > 3) runSteps++;
          }
        }
        if (Math.hypot(p.vx, p.vz) > 3) runTime += DT;
      }
      prev[i] = { L, R, liftL: inp.feet.L[1], liftR: inp.feet.R[1] };
    });
  }
  return { slides, planted, overstretch, maxLeg, steps, runSteps, runTime, hops, seconds, dragged, drawnSlides, footFrames };
}

describe('footwork', () => {
  const r = watchFeet(60);

  it('planted feet stay put on the floor (no skating)', () => {
    expect(r.planted).toBeGreaterThan(1000);
    expect(r.slides / r.planted).toBeLessThan(0.01);
  });

  it('legs never stretch past their length', () => {
    expect(r.overstretch).toBe(0);
  });

  it('the drawn feet are where the stepper put them: never dragged along at full stretch', () => {
    console.log('dragged foot-frames', r.dragged, 'of', r.footFrames, '; drawn planted slides', r.drawnSlides);
    expect(r.dragged / r.footFrames).toBeLessThan(0.02);
    expect(r.drawnSlides / r.footFrames).toBeLessThan(0.02);
  });

  it('players step at a running cadence when they run', () => {
    // A sprinter takes about 4–5 steps a second. Squash running is short bursts full of turns
    // and adjustments, and these legs can only reach so far, so quicker: about 6–9.
    const cadence = r.runSteps / r.runTime;
    console.log('running cadence', cadence.toFixed(2), 'steps/s over', r.runTime.toFixed(1), 's; all steps per player-second', (r.steps / (2 * r.seconds)).toFixed(2), '; max leg', r.maxLeg.toFixed(3));
    expect(r.runTime).toBeGreaterThan(5);
    expect(cadence).toBeGreaterThan(3);
    expect(cadence).toBeLessThan(9.5);
  });

  it('split steps happen (a hop as the opponent hits)', () => {
    expect(r.hops).toBeGreaterThan(5);
  });
});
