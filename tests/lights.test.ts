import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { COIN, LEFT_ON_IT, LightMeter } from '../src/game/lightMeter';
import { snapshot } from '../src/game/snapshot';
import { COIN_KEY, type CourtLights } from '../src/scenes/courtLights';
import { MatchScene } from '../src/scenes/match';
import type { GameMode } from '../src/scenes/scene';
import { app, stubContext } from './tools/sceneKit';

const DT = 1 / 120;
const lightsOf = (s: MatchScene) => (s as unknown as { lights: CourtLights | null }).lights;

function play(options: Parameters<typeof app>[2] = {}, mode: GameMode = '1p') {
  const a = app(mode, {}, options);
  a.seed = 5;
  const s = new MatchScene(a);
  // Both sides play for themselves.
  if (mode === '1p') {
    s.sim.players[0].timed = false;
    s.controllers[0] = new CpuControl(s.sim, 0, BALL_TYPES[1].cpu, mulberry32(9));
  }
  const step = () => {
    s.update(DT);
    a.input.endStep();
  };
  return { a, s, step, meter: lightsOf(s)?.meter as LightMeter };
}

describe('the light meter', () => {
  it('runs down, warns, goes out, and a coin brings the lights back', () => {
    const m = new LightMeter();
    const seen: string[] = [];
    let steepest = 0;
    const run = (s: number) => {
      for (let t = 0; t < s; t += DT) {
        const was = m.dark;
        const e = m.step(DT, true);
        if (e) seen.push(e);
        steepest = Math.max(steepest, Math.abs(m.dark - was));
      }
    };
    run(LEFT_ON_IT - 30);
    expect(m.dark).toBe(0);
    run(29);
    expect(m.dark).toBeGreaterThan(0.1);
    run(3);
    expect(seen).toEqual(['low', 'out']);
    expect(m.out).toBe(true);
    expect(m.dark).toBeCloseTo(0.58);
    m.feed();
    run(2);
    expect(m.dark).toBe(0);
    expect(m.left).toBeGreaterThan(COIN - 5);
    // Fades, not flashes.
    expect(steepest).toBeLessThan(0.02);
  });

  it('only holds so much, and stops with the match', () => {
    const m = new LightMeter();
    expect(m.feed()).toBe(true);
    expect(m.feed()).toBe(false);
    expect(m.coins).toBe(1);
    const { left } = m;
    m.step(5, false);
    expect(m.left).toBe(left);
  });
});

describe('the lights in a match', () => {
  it('a rally is played out in the dark, then its loser pays', () => {
    const { s, step, meter } = play();
    const ctx = stubContext();
    const { sim } = s;
    for (let t = 0; t < 60 && sim.state !== 'rally'; t += DT) step();
    expect(sim.state).toBe('rally');
    meter.left = 0.05;
    const floats: string[] = [];
    const float = s.effects.float.bind(s.effects);
    s.effects.float = (...a) => (floats.push(a[3]), float(...a));
    let loser = -1;
    const real = sim.step.bind(sim);
    sim.step = (dt, all) => {
      const evs = real(dt, all);
      for (const e of evs) if (e.type === 'rallyEnd' && !e.result.replay) loser = e.result.loser;
      return evs;
    };
    for (let t = 0; t < 60 && meter.coins === 0; t += DT) {
      step();
      if (sim.state === 'rally') expect(meter.coins).toBe(0);
    }
    s.render(ctx, 1);
    expect(meter.coins).toBe(1);
    expect(floats).toContain('LIGHTS!');
    expect(floats).toContain(`${sim.players[loser].name} PAYS FOR THE LIGHTS`);
  });

  it('L puts one in early', () => {
    const { a, step, meter } = play();
    a.tap(COIN_KEY);
    step();
    expect(meter.coins).toBe(1);
    expect(meter.left).toBeGreaterThan(LEFT_ON_IT + COIN - 1);
  });

  it('makes no difference to the squash', () => {
    const on = play({ lights: 'on' });
    const dark = play();
    dark.meter.left = 3;
    // (The same opponent, with the same habits.)
    for (const x of [on, dark]) x.s.sim.players[1].manner = 0;
    for (let t = 0; t < 40; t += DT) for (const x of [on, dark]) x.step();
    expect(dark.meter.coins).toBeGreaterThan(0);
    expect(snapshot(dark.s.sim)).toEqual(snapshot(on.s.sim));
  });

  it('only in matches here, and not if they are set to stay on', () => {
    for (const m of ['1p', '2p', 'ladder'] as GameMode[]) {
      expect(play({}, m).meter).toBeDefined();
      expect(play({ lights: 'on' }, m).meter).toBeUndefined();
    }
    for (const m of ['drills', 'tutorial'] as GameMode[]) expect(play({}, m).meter).toBeUndefined();
  });
});
