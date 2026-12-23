import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { LOOSE, TOSS_END, mistiming, perfectWindow, servePressure, strikeTime } from '../src/game/serve';
import { SERVES, intentForServe, type ServeKind } from '../src/game/shots';
import type { SimEvent } from '../src/game/sim';
import { DT, cpuMatch, newSim } from './headless';

const tap = (kind: ServeKind): PlayerIntent => {
  const s = intentForServe(kind);
  return { ...NO_INTENT, mx: s.mx, mz: s.mz, [s.button]: true };
};

/** A human (aim 1) throws, then strikes `off` seconds from the perfect moment; the receiver stands still. */
function serve(kind: ServeKind, off: number, seed: number, typeIndex = 2) {
  const sim = newSim(BALL_TYPES[typeIndex], mulberry32(seed), [1, 1]);
  const events: SimEvent[] = [...sim.step(DT, [tap(kind), NO_INTENT])];
  const at = strikeTime(kind) + off;
  for (let i = 0; i < 600 && sim.state !== 'point'; i++) {
    const now = sim.toss !== null && sim.toss + DT >= at;
    events.push(...sim.step(DT, [now ? tap(kind) : NO_INTENT, NO_INTENT]));
  }
  const strike = events.find((e) => e.type === 'strike');
  const end = events.find((e) => e.type === 'rallyEnd');
  return { strike, call: end?.type === 'rallyEnd' ? end.result.call : 'none' };
}

const faults = (kind: ServeKind, off: number, type = 2, n = 200) =>
  Array.from({ length: n }, (_, i) => serve(kind, off, i + 1, type).call).filter((c) => c !== 'NOT UP' && c !== 'NICK').length / n;

describe('serving: throw, then strike', () => {
  it('the first tap picks the serve and throws; the second, on either button, hits it', () => {
    const sim = newSim(BALL_TYPES[2], mulberry32(1));
    expect(sim.step(DT, [tap('lobServe'), NO_INTENT]).map((e) => e.type)).toEqual(['toss']);
    expect(sim.state).toBe('serve');
    while (sim.toss! < strikeTime('lobServe')) sim.step(DT, [NO_INTENT, NO_INTENT]);
    const hit = sim.step(DT, [tap('hardServe'), NO_INTENT]).find((e) => e.type === 'strike');
    expect(hit).toMatchObject({ kind: 'lobServe', miss: 0, quality: 1 });
    expect(sim.state).toBe('rally');
  });

  it('left alone, the ball drops and can be thrown again, with no fault', () => {
    const sim = newSim(BALL_TYPES[2], mulberry32(1));
    sim.step(DT, [tap('lobServe'), NO_INTENT]);
    const seen: SimEvent[] = [];
    for (let i = 0; i < 200; i++) seen.push(...sim.step(DT, [NO_INTENT, NO_INTENT]));
    expect(seen).toEqual([{ type: 'toss', player: 0, dropped: true }]);
    expect(sim.state).toBe('serve');
    expect(sim.ball.y).toBe(1);
    expect(sim.step(DT, [tap('lobServe'), NO_INTENT]).map((e) => e.type)).toEqual(['toss']);
  });

  it('every serve has its own moment, with room to miss it either way', () => {
    const [lob, hard, corner] = SERVES.map(strikeTime);
    expect(corner - hard).toBeGreaterThan(0.08);
    expect(lob - corner).toBeGreaterThan(0.08);
    for (const kind of SERVES) for (const t of BALL_TYPES) {
      expect(mistiming(kind, strikeTime(kind) + perfectWindow(t.assist) * 0.9, t.assist)).toBe(0);
      expect(mistiming(kind, TOSS_END - 0.01, t.assist)).toBeGreaterThan(LOOSE);
      expect(mistiming(kind, 0.3, t.assist)).toBeLessThan(-1);
    }
  });

  it('the server can move about, and hits from outside the box are foot faults', () => {
    const run = (mx: number, mz: number, walk: number) => {
      const sim = newSim(BALL_TYPES[2], mulberry32(5), [1, 1]);
      const from = { x: sim.players[0].x, z: sim.players[0].z };
      const go = { ...NO_INTENT, mx, mz };
      for (let i = 0; i < walk / DT; i++) sim.step(DT, [go, NO_INTENT]);
      const moved = Math.hypot(sim.players[0].x - from.x, sim.players[0].z - from.z);
      sim.step(DT, [tap('lobServe'), NO_INTENT]);
      while (sim.toss! + DT < strikeTime('lobServe')) sim.step(DT, [NO_INTENT, NO_INTENT]);
      const end = sim.step(DT, [tap('lobServe'), NO_INTENT]).find((e) => e.type === 'rallyEnd');
      return { moved, call: end?.type === 'rallyEnd' ? end.result : null, sim };
    };
    const inside = run(-1, 0, 0.2);
    expect(inside.moved).toBeGreaterThan(0.25);
    expect(inside.call).toBeNull();
    for (const [mx, mz] of [[-1, 0], [0, -1], [0, 1]]) {
      const out = run(mx, mz, 0.8);
      expect(out.call).toMatchObject({ call: 'FOOT FAULT', winner: 1 });
      expect(out.sim.match.scores).toEqual([0, 1]);
    }
  });

  it('holding back for a corner serve while the ball is up doesn\'t walk you out of the box', () => {
    const sim = newSim(BALL_TYPES[2], mulberry32(5), [1, 1]);
    const back = { ...NO_INTENT, mz: 1 };
    sim.step(DT, [tap('cornerServe'), NO_INTENT]);
    while (sim.toss! + DT < strikeTime('cornerServe')) sim.step(DT, [back, NO_INTENT]);
    const events = sim.step(DT, [tap('cornerServe'), NO_INTENT]);
    expect(events.map((e) => e.type)).toEqual(['strike']);
    expect(events[0]).toMatchObject({ kind: 'cornerServe', miss: 0 });
  });

  it('perfect timing puts the return under pressure; bad timing takes it off', () => {
    expect(servePressure(0)).toBeGreaterThan(2);
    expect(servePressure(0.2)).toBeLessThan(1.5);
    expect(servePressure(-1)).toBeLessThan(1);
    const sim = newSim(BALL_TYPES[2], mulberry32(1));
    sim.step(DT, [tap('lobServe'), NO_INTENT]);
    while (sim.toss! + DT < strikeTime('lobServe')) sim.step(DT, [NO_INTENT, NO_INTENT]);
    sim.step(DT, [tap('lobServe'), NO_INTENT]);
    expect(sim.pressure).toBe(servePressure(0));
  });

  it('good timing is safe; bad timing goes astray', () => {
    const report: string[] = [];
    for (const kind of SERVES) for (const type of [0, 2, 3]) {
      // As far off as the meter's amber goes: it promises the serve is in.
      let loose = 0;
      while (mistiming(kind, strikeTime(kind) + loose + DT, BALL_TYPES[type].assist) <= LOOSE) loose += DT;
      const row = [-0.35, -loose, 0, loose, 0.25].map((off) => faults(kind, off, type));
      report.push(`${kind} ${BALL_TYPES[type].id}: ${row.map((f) => `${Math.round(f * 100)}%`).join(' ')}`);
      expect(row[2], `${kind} on time`).toBeLessThan(0.04);
      expect(Math.max(row[0], row[4]), `${kind} badly timed`).toBeGreaterThan(0.35);
      expect(Math.max(row[1], row[3]), `${kind} a bit off`).toBeLessThan(0.08);
    }
    console.log(`faults at -350 ms, edge of amber, 0, edge of amber, +250 ms\n${report.join('\n')}`);
  });

  it('CPUs time their serves, mostly', () => {
    const report: string[] = [];
    BALL_TYPES.forEach((type, b) => {
      let serves = 0;
      let bad = 0;
      let perfect = 0;
      for (let seed = 1; seed <= 18; seed++) cpuMatch(b, seed, (ev) => {
        if (ev.type === 'strike' && ev.miss !== undefined) {
          serves++;
          if (ev.miss === 0) perfect++;
        } else if (ev.type === 'rallyEnd' && ev.result.call === 'FAULT') bad++;
      });
      report.push(`${type.id}: ${serves} serves, ${Math.round((perfect / serves) * 100)}% perfect, ${Math.round((bad / serves) * 100)}% faults`);
      expect(bad / serves, type.id).toBeLessThan(0.12);
      expect(perfect / serves, type.id).toBeGreaterThan(0.6);
    });
    console.log(report.join('\n'));
  });
});
