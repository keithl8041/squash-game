import { describe, expect, it } from 'vitest';
import { strikeTime } from '../src/game/serve';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { decide, forecast, isBlocked } from '../src/game/interference';
import { Player } from '../src/game/player';
import { Referee } from '../src/game/referee';
import { MatchSim } from '../src/game/sim';

const at = (x: number, z: number) => {
  const p = new Player(0, 'P', '#fff');
  p.place(x, z);
  return p;
};
const toward = (mx: number, mz: number): PlayerIntent => ({ mx, mz, hard: false, soft: false });

describe('interference decisions', () => {
  it('no let when the striker could not have got there', () => {
    expect(decide({ x: 1, z: 8, reachable: false }, at(3, 6))).toBe('NO LET');
  });

  it('stroke when the opponent is in the line of the shot to the front wall', () => {
    expect(decide({ x: 1.2, z: 6, reachable: true }, at(1.4, 5.2))).toBe('STROKE');
  });

  it('let when the opponent was in the way but not in the line of the shot', () => {
    expect(decide({ x: 1.2, z: 6, reachable: true }, at(3, 6.5))).toBe('LET');
  });

  it('the referee scores stroke and no let, and replays a let', () => {
    const r = new Referee();
    r.onStrike(0, false);
    expect(r.interference(1, 'STROKE')).toMatchObject({ winner: 1, call: 'STROKE' });
    r.onStrike(0, false);
    expect(r.interference(1, 'NO LET')).toMatchObject({ winner: 0, call: 'NO LET' });
    r.onStrike(0, false);
    expect(r.interference(1, 'LET')).toMatchObject({ call: 'LET', replay: true });
  });
});

describe('blocking', () => {
  const striker = at(3, 7);
  const ball = { x: 3, z: 4 };

  it('touching opponent between the striker and the ball blocks', () => {
    expect(isBlocked(striker, at(3, 6.45), toward(0, -1), ball, 1 / 120)).toBe(true);
  });

  it('opponent behind the striker does not', () => {
    expect(isBlocked(striker, at(3, 7.55), toward(0, -1), ball, 1 / 120)).toBe(false);
  });

  it('not trying to get to the ball does not', () => {
    expect(isBlocked(striker, at(3, 6.45), toward(1, 0), ball, 1 / 120)).toBe(false);
    expect(isBlocked(striker, at(3, 6.45), NO_INTENT, ball, 1 / 120)).toBe(false);
  });

  it('opponent a step away does not', () => {
    expect(isBlocked(striker, at(3, 6.0), toward(0, -1), ball, 1 / 120)).toBe(false);
  });

  it('still getting through toward the ball: play on', () => {
    const moving = at(3, 7);
    moving.pz = 7 + 0.035; // moved 3.5 cm toward the ball this step (4.2 m/s)
    expect(isBlocked(moving, at(3, 6.45), toward(0, -1), ball, 1 / 120)).toBe(false);
  });

  it('close enough to play the ball from here: play on', () => {
    const near = at(3, 5.0);
    expect(isBlocked(near, at(3, 4.45), toward(0, -1), ball, 1 / 120)).toBe(false);
  });

  it('already shaping to hit: play on', () => {
    const prepping = at(3, 7);
    prepping.anim = { kind: 'drive', side: 1, phase: 'prep', t: 0.1, contactY: 1 };
    expect(isBlocked(prepping, at(3, 6.45), toward(0, -1), ball, 1 / 120)).toBe(false);
  });
});

describe('in a match', () => {
  it('running into the opponent on the way to the ball stops play with a call', () => {
    const sim = new MatchSim(BALL_TYPES[0], ['A', 'B'], ['#00f', '#f00'], [1, 1], mulberry32(3));
    const server = sim.match.server;
    const recv = 1 - server;
    const press: [PlayerIntent, PlayerIntent] = [{ ...NO_INTENT }, { ...NO_INTENT }];
    press[server] = { ...NO_INTENT, soft: true };
    // Throw the ball up, then a well-timed lob serve.
    sim.step(1 / 120, press);
    while (sim.toss !== null && sim.toss < strikeTime('lobServe')) sim.step(1 / 120, [NO_INTENT, NO_INTENT]);
    sim.step(1 / 120, press);
    expect(sim.state).toBe('rally');

    // Receiver heads for the ball with the server standing right in the way.
    const r = sim.players[recv];
    const s = sim.players[server];
    const f = forecast(sim.ball, sim.referee, r)!;
    // Too far to play it from here, so being held up costs the shot.
    r.place(f.x, Math.min(9.3, f.z + 2.4));
    const dz = f.z - r.z;
    s.place(r.x, r.z + Math.sign(dz) * 0.57);

    const intents: [PlayerIntent, PlayerIntent] = [NO_INTENT, NO_INTENT];
    intents[recv] = toward(0, Math.sign(dz));
    let call: string | null = null;
    let replay = false;
    for (let i = 0; i < 40 && !call; i++) {
      for (const ev of sim.step(1 / 120, intents)) {
        if (ev.type === 'rallyEnd') {
          call = ev.result.call;
          replay = !!ev.result.replay;
        }
      }
    }
    expect(['LET', 'STROKE', 'NO LET']).toContain(call);
    const total = sim.match.scores[0] + sim.match.scores[1];
    expect(total).toBe(replay ? 0 : 1);
    if (replay) expect(sim.match.server).toBe(server);
  });
});
