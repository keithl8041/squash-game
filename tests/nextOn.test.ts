import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { NextBooking } from '../src/render/nextBooking';
import { MatchScene } from '../src/scenes/match';
import { AGAIN, AT_LAST, FIRST_KNOCK, GET_UP, KNOCK_AGAIN, LINES, type NextOn } from '../src/scenes/nextOn';
import type { GameMode } from '../src/scenes/scene';
import { app } from './tools/sceneKit';

const DT = 1 / 120;

function play(rematch = false, mode: GameMode = '1p') {
  const a = app(mode, {}, { gamesToWin: 3, lights: 'on' });
  a.seed = 3;
  const knocks: { t: number; state: string }[] = [];
  const said: { t: number; line: string }[] = [];
  const s = new MatchScene(a, null, null, rematch);
  s.sim.players[0].timed = false;
  s.controllers[0] = new CpuControl(s.sim, 0, BALL_TYPES[1].cpu, mulberry32(9));
  const x = { a, s, knocks, said, t: 0, next: (s as unknown as { nextOn: NextOn | null }).nextOn, step: () => {
    x.t += DT;
    s.update(DT);
    a.input.endStep();
    // (Straight on after a game.)
    s.sim.endBreak();
  } };
  a.sound.play = (id) => void (id === 'knock_glass' && knocks.push({ t: x.t, state: s.sim.state }));
  const float = s.effects.float.bind(s.effects);
  s.effects.float = (...f) => {
    if (f[3].startsWith('"')) said.push({ t: x.t, line: f[3].slice(1, -1) });
    float(...f);
  };
  return x;
}

describe('the next booking', () => {
  it('they walk to the glass without jumping, and only knock once there', () => {
    const b = new NextBooking();
    b.knock();
    expect(b.knocking).toBeNull();
    b.getUp();
    let prev = b.people.map((p) => ({ ...p }));
    for (let t = 0; t < 5; t += DT) {
      b.update(DT);
      b.people.forEach((p, i) => expect(Math.hypot(p.x - prev[i].x, p.z - prev[i].z)).toBeLessThan(0.02));
      prev = b.people.map((p) => ({ ...p }));
    }
    expect(b.there).toBe(true);
    // Outside the court.
    for (const p of b.people) expect(p.x).toBeGreaterThan(6.8);
    b.knock();
    expect(b.knocking).toBe(0);
    for (let t = 0; t < 1.2; t += DT) b.update(DT);
    expect(b.knocking).toBeNull();
  });

  it('knock between points only, not before time, and get more pointed', () => {
    const x = play();
    while (x.t < GET_UP - 1) x.step();
    expect(x.said).toEqual([]);
    while (x.t < FIRST_KNOCK + 4 * KNOCK_AGAIN && !x.s.sim.matchOver) x.step();
    expect(x.knocks.length).toBeGreaterThanOrEqual(2);
    expect(x.knocks[0].t).toBeGreaterThan(FIRST_KNOCK - 0.1);
    for (const k of x.knocks) expect(k.state).toBe('point');
    for (let i = 1; i < x.knocks.length; i++) expect(x.knocks[i].t - x.knocks[i - 1].t).toBeGreaterThan(KNOCK_AGAIN - 0.1);
    expect(x.said.slice(0, 2).map((s) => s.line)).toEqual(LINES.slice(0, 2));
  });

  it('a rematch does not go down well, and they are glad when it is over', () => {
    const x = play(true);
    while (x.said.length === 0 && x.t < 60) x.step();
    expect(x.said[0].line).toBe(AGAIN);
    x.s.sim.matchOver = true;
    for (let i = 0; i < 400; i++) x.next!.update(DT);
    expect(x.said.at(-1)!.line).toBe(AT_LAST);
  });

  it('only for matches here', () => {
    for (const m of ['1p', '2p', 'ladder'] as GameMode[]) expect(play(false, m).next).not.toBeNull();
    for (const m of ['drills', 'tutorial'] as GameMode[]) expect(play(false, m).next).toBeNull();
  });
});
