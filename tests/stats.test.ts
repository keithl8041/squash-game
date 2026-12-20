import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuController } from '../src/game/cpu';
import { MatchSim } from '../src/game/sim';
import { RALLY_SHOTS } from '../src/game/shots';
import { MatchStats } from '../src/game/stats';

function playMatch(seed: number) {
  const type = BALL_TYPES[1];
  const rng = mulberry32(seed);
  const sim = new MatchSim(type, ['A', 'B'], ['#00f', '#f00'], [type.cpu.aimError, type.cpu.aimError], rng);
  const ctl = sim.players.map((p) => new CpuController(p, type.cpu, rng));
  const stats = new MatchStats();
  let points = 0;
  ctl.forEach((c) => c.onRallyStart());
  for (let t = 0; !(sim.matchOver && sim.stateTimer <= 0) && t < 1500; t += 1 / 120) {
    for (const ev of sim.step(1 / 120, [ctl[0].think(1 / 120, sim.world(0)), ctl[1].think(1 / 120, sim.world(1))])) {
      stats.onEvent(ev);
      if (ev.type === 'strike') ctl.forEach((c) => c.onStrike(ev.player));
      else if (ev.type === 'serveReady') ctl.forEach((c) => c.onRallyStart());
      else if (ev.type === 'rallyEnd' && !ev.result.replay) points++;
    }
  }
  return { sim, stats, points };
}

describe('match stats', () => {
  const { sim, stats, points } = playMatch(11);

  it('counts every scored rally', () => {
    expect(stats.rallies).toBe(points);
    expect(stats.rallies).toBe(sim.match.scores[0] + sim.match.scores[1]);
  });

  it('winners and errors explain at most one rally each', () => {
    const decided = stats.players[0].winners + stats.players[1].winners + stats.players[0].errors + stats.players[1].errors;
    expect(decided).toBeLessThanOrEqual(stats.rallies);
    expect(decided).toBeGreaterThan(stats.rallies * 0.8);
  });

  it('tallies shots by kind, matching the shots each player struck', () => {
    for (const i of [0, 1]) {
      const played = RALLY_SHOTS.reduce((n, k) => n + stats.players[i].byShot[k].played, 0);
      expect(played).toBe(sim.players[i].stats.shots);
      expect(stats.players[i].landings.length).toBeLessThanOrEqual(played + stats.rallies);
      for (const l of stats.players[i].landings) expect(l.z).toBeGreaterThan(0);
    }
  });

  it('reports rally length', () => {
    expect(stats.avgRally()).toBeGreaterThan(1);
    expect(stats.longest).toBeGreaterThanOrEqual(Math.ceil(stats.avgRally()));
  });
});
