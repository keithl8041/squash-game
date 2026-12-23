import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl, stepWith, type Controller } from '../src/game/controllers';
import { rigInputFor } from '../src/render/entityRenderer';
import { DT, newSim } from './headless';

describe('movement is smooth, not frantic', () => {
  it('long strides, gentle changes of speed, and no jumps', () => {
    const type = BALL_TYPES[2];
    let steps = 0;
    let running = 0;
    let hard = 0;
    let frames = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const rng = mulberry32(seed);
      const sim = newSim(type, rng);
      const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
      const was = sim.players.map(() => ({ vx: 0, vz: 0, up: [false, false], rally: false }));
      for (let t = 0; t < 100 && !sim.matchOver; t += DT) {
        stepWith(sim, cpus, DT);
        sim.players.forEach((p, i) => {
          const w = was[i];
          const { feet } = rigInputFor(p, null, p.x, p.z, t);
          const rally = sim.state === 'rally' && !p.dive;
          if (rally && w.rally) {
            frames++;
            const speed = p.speed();
            if (speed > 3) running += DT;
            const accel = Math.hypot(p.vx - w.vx, p.vz - w.vz) / DT;
            if (accel > 15) hard++;
            // Nothing but a wall stops anyone dead.
            if (p.x > 0.3 && p.x < 6.1 && p.z > 0.45 && p.z < 9.4) expect(accel).toBeLessThan(45);
            if (feet) [feet.L, feet.R].forEach((f, k) => {
              if (f[1] > 1e-3 && !w.up[k] && speed > 3) steps++;
            });
          }
          if (feet) w.up = [feet.L[1] > 1e-3, feet.R[1] > 1e-3];
          Object.assign(w, { vx: p.vx, vz: p.vz, rally });
        });
      }
    }
    // It was 8 or more steps a second, and hard acceleration half the time.
    expect(steps / running).toBeLessThan(5.5);
    expect(steps / running).toBeGreaterThan(3);
    expect(hard / frames).toBeLessThan(0.15);
  });
});
