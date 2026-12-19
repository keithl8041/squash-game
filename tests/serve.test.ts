import { describe, expect, it } from 'vitest';
import { Ball, physicsFor, type BallEvent } from '../src/game/ball';
import { BALL_TYPES } from '../src/game/ballTypes';
import { COURT } from '../src/game/court';
import { Referee } from '../src/game/referee';
import { SERVES, chooseServe, shotSpec, solveShot, type ServeKind } from '../src/game/shots';

const W = COURT.width;

/** Serve from a box (as MatchSim places it) and referee it until the receiver's turn is clear. */
function serveFrom(kind: ServeKind, right: boolean, typeIndex: number) {
  const type = BALL_TYPES[typeIndex];
  const px = right ? W - 0.8 : 0.8;
  const pz = COURT.shortLineZ + 0.8;
  const ball = new Ball(physicsFor(type));
  ball.set(px + (right ? -0.3 : 0.3), 1.0, pz - 0.25);
  const v = solveShot(ball, shotSpec(kind, ball.x, ball.z), ball.phys.gravity, type.speed);
  ball.set(ball.x, ball.y, ball.z, v.vx, v.vy, v.vz);
  const ref = new Referee();
  ref.onStrike(0, true, right);
  const events: BallEvent[] = [];
  let result = null;
  for (let i = 0; i < 1200 && !result; i++) {
    const evs: BallEvent[] = [];
    ball.step(1 / 120, evs);
    for (const e of evs) {
      events.push(e);
      result = result ?? ref.onEvent(e);
    }
  }
  return { events, result, speed: Math.hypot(v.vx, v.vy, v.vz) };
}

describe('serves', () => {
  for (const kind of SERVES) {
    it(`${kind}: good serve from both boxes with every ball`, () => {
      for (let t = 0; t < BALL_TYPES.length; t++) {
        for (const right of [true, false]) {
          const where = `${kind} from ${right ? 'right' : 'left'} box, ${BALL_TYPES[t].id}`;
          const { events, result } = serveFrom(kind, right, t);
          const front = events.find((e) => e.surface === 'front')!;
          expect(front.y, where).toBeGreaterThan(COURT.serviceLine);
          const land = events.find((e) => e.surface === 'floor')!;
          expect(land.z, where).toBeGreaterThan(COURT.shortLineZ);
          expect(land.x < W / 2, where).toBe(right);
          // Only "not up" (receiver didn't play it) may end a good serve.
          expect(result?.call ?? 'none', where).toMatch(/NOT UP|none/);
        }
      }
    });
  }

  it('hard serve is fast and low, lob serve high and slow', () => {
    const hard = serveFrom('hardServe', true, 2);
    const lob = serveFrom('lobServe', true, 2);
    expect(hard.speed).toBeGreaterThan(lob.speed * 1.3);
    const fy = (r: typeof hard) => r.events.find((e) => e.surface === 'front')!.y;
    expect(fy(hard)).toBeLessThan(COURT.serviceLine + 0.4);
    expect(fy(lob)).toBeGreaterThan(3.3);
  });

  it('corner serve hits the far side wall before the floor', () => {
    for (const right of [true, false]) {
      const { events } = serveFrom('cornerServe', right, 2);
      const iSide = events.findIndex((e) => e.surface === (right ? 'left' : 'right'));
      const iFloor = events.findIndex((e) => e.surface === 'floor');
      expect(iSide).toBeGreaterThanOrEqual(0);
      expect(iSide).toBeLessThan(iFloor);
    }
  });

  it('a serve landing in the wrong quarter is a fault', () => {
    const ref = new Referee();
    ref.onStrike(0, true, true);
    ref.onEvent({ surface: 'front', out: false, x: 3, y: 2.5, z: 0, speed: 10 });
    expect(ref.onEvent({ surface: 'floor', out: false, x: 5, y: 0, z: 8, speed: 5 })?.call).toBe('FAULT');
  });

  it('controls: soft = lob, hard = hard, back + either = corner', () => {
    expect(chooseServe('soft', 0)).toBe('lobServe');
    expect(chooseServe('hard', 0)).toBe('hardServe');
    expect(chooseServe('hard', 1)).toBe('cornerServe');
    expect(chooseServe('soft', 1)).toBe('cornerServe');
  });
});
