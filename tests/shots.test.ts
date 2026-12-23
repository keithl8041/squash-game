import { describe, expect, it } from 'vitest';
import { Ball, physicsFor, type BallEvent } from '../src/game/ball';
import { BALL_TYPES } from '../src/game/ballTypes';
import { COURT } from '../src/game/court';
import { mulberry32 } from '../src/engine/math';
import { RALLY_SHOTS, SERVES, chooseShot, intentForShot, isServe, perturb, shotSpec, solveShot, type ShotKind } from '../src/game/shots';

const XS = [0.4, 1.6, 3.0, 3.4, 4.8, 6.0];
const ZS = [1.5, 3.5, 5.5, 7.0, 9.2];
const YS = [0.3, 0.9];

/** Fly a zero-error shot until its second floor bounce, recording events. */
function fly(kind: ShotKind, x: number, y: number, z: number, typeIndex: number) {
  const type = BALL_TYPES[typeIndex];
  const ball = new Ball(physicsFor(type));
  ball.set(x, y, z);
  const v = solveShot(ball, shotSpec(kind, x, z), ball.phys, type.speed);
  ball.set(x, y, z, v.vx, v.vy, v.vz);
  const events: BallEvent[] = [];
  let floors = 0;
  for (let i = 0; i < 1200 && floors < 2; i++) {
    const evs: BallEvent[] = [];
    ball.step(1 / 120, evs);
    for (const e of evs) {
      events.push(e);
      if (e.surface === 'floor') floors++;
    }
  }
  return { events, speed: Math.hypot(v.vx, v.vy, v.vz) };
}

describe('shot solver', () => {
  for (const kind of RALLY_SHOTS) {
    it(`${kind}: legal from every court position, for every ball`, () => {
      for (let t = 0; t < BALL_TYPES.length; t++) {
        for (const x of XS) for (const z of ZS) for (const y of YS) {
          const where = `${kind} from (${x}, ${y}, ${z}) ball ${BALL_TYPES[t].id}`;
          const { events } = fly(kind, x, y, z, t);
          const firstFront = events.findIndex((e) => e.surface === 'front' || e.surface === 'tin' || e.surface === 'floor');
          expect(firstFront, where).toBeGreaterThanOrEqual(0);
          const hit = events[firstFront];
          expect(hit.surface, where).toBe('front');
          expect(hit.y, where).toBeGreaterThan(COURT.tin);
          expect(hit.y, where).toBeLessThan(COURT.frontOut);
          expect(events.some((e) => e.out), `${where} went out`).toBe(false);
        }
      }
    });
  }

  it('drives land deep, drops land short', () => {
    const firstFloor = (kind: ShotKind) => fly(kind, 1.6, 0.6, 5.5, 2).events.find((e) => e.surface === 'floor')!;
    expect(firstFloor('drive').z).toBeGreaterThan(6.5);
    expect(firstFloor('crossDrive').z).toBeGreaterThan(6.5);
    expect(firstFloor('lob').z).toBeGreaterThan(7.5);
    expect(firstFloor('drop').z).toBeLessThan(2);
    expect(firstFloor('boast').z).toBeLessThan(4);
  });

  it('lands where it was aimed, air resistance and all', () => {
    for (let t = 0; t < BALL_TYPES.length; t++) for (const kind of ['drive', 'crossDrive', 'lob', 'drop'] as const) {
      const spec = shotSpec(kind, 1.6, 6);
      if (spec.kind !== 'aim') throw new Error(kind);
      const { events } = fly(kind, 1.6, 0.8, 6, t);
      const where = `${kind} ball ${BALL_TYPES[t].id}`;
      const land = events.find((e) => e.surface === 'floor')!;
      expect(Math.abs(events[0].y - spec.ty), where).toBeLessThan(0.12);
      expect(Math.abs(land.x - spec.xLand), where).toBeLessThan(0.15);
      expect(Math.abs(land.z - spec.zLand), where).toBeLessThan(0.3);
    }
  });

  it('kills stay short and get to the front wall well before a drop', () => {
    for (let t = 0; t < BALL_TYPES.length; t++) for (const kind of ['kill', 'crossKill'] as const) {
      const k = fly(kind, 1.6, 0.8, 5.5, t);
      expect(k.events.find((e) => e.surface === 'floor')!.z).toBeLessThan(COURT.shortLineZ);
      expect(k.speed).toBeGreaterThan(fly('drop', 1.6, 0.8, 5.5, t).speed * 1.4);
    }
  });

  it('boast hits the near side wall before the front wall', () => {
    const { events } = fly('boast', 1.2, 0.6, 8, 2);
    const iSide = events.findIndex((e) => e.surface === 'left');
    const iFront = events.findIndex((e) => e.surface === 'front');
    expect(iSide).toBeGreaterThanOrEqual(0);
    expect(iSide).toBeLessThan(iFront);
  });

  it('cross-court drive ends up on the far side', () => {
    const land = fly('crossDrive', 1.2, 0.6, 7, 2).events.find((e) => e.surface === 'floor')!;
    expect(land.x).toBeGreaterThan(COURT.width / 2);
  });

  it('respects ball speed: faster balls get there sooner', () => {
    expect(fly('drive', 1.6, 0.6, 7, 3).speed).toBeGreaterThan(fly('drive', 1.6, 0.6, 7, 0).speed);
  });
});

describe('off the back wall', () => {
  it('even the bounciest ball stays in the back of the court', () => {
    const rng = mulberry32(5);
    const type = BALL_TYPES[0];
    let seen = 0;
    for (const kind of ['drive', 'crossDrive', 'lob'] as const) for (let i = 0; i < 1000; i++) {
      const [x, y, z] = [0.4 + rng() * 5.6, 0.2 + rng() * 1.3, 1.5 + rng() * 7.5];
      const ball = new Ball(physicsFor(type));
      const v = solveShot({ x, y, z }, perturb(shotSpec(kind, x, z), 1.5, rng), ball.phys, type.speed);
      ball.set(x, y, z, v.vx, v.vy, v.vz);
      let floors = 0;
      let back = false;
      for (let s = 0; s < 1200 && floors < 2; s++) {
        const evs: BallEvent[] = [];
        ball.step(1 / 120, evs);
        for (const e of evs) {
          if (e.surface === 'back') back = true;
          if (e.surface === 'floor' && ++floors === 2 && back) {
            seen++;
            expect(e.z, `${kind} from (${x}, ${y}, ${z})`).toBeGreaterThan(4.5);
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(2000);
  });
});

describe('nothing leaves the building', () => {
  it('however badly it is hit, a shot stays under the ceiling and never bounces out of court', () => {
    const rng = mulberry32(5);
    for (const type of BALL_TYPES) for (const kind of [...RALLY_SHOTS, ...SERVES]) for (const mul of [0, 1, 3, 6]) {
      for (let i = 0; i < 150; i++) {
        const [x, y, z] = isServe(kind) ? [1, 1.2, 6.3] : [0.3 + rng() * 5.8, 0.1 + rng() * 2.2, 0.3 + rng() * 9.2];
        const ball = new Ball(physicsFor(type));
        const v = solveShot({ x, y, z }, perturb(shotSpec(kind, x, z), mul, rng), ball.phys, type.speed);
        ball.set(x, y, z, v.vx, v.vy, v.vz);
        const where = `${kind} x${mul} from (${x}, ${y}, ${z}) ball ${type.id}`;
        let floors = 0;
        let over = false;
        for (let s = 0; s < 1200 && !over; s++) {
          const evs: BallEvent[] = [];
          ball.step(1 / 120, evs);
          for (const e of evs) {
            if (e.surface === 'ceiling') expect.fail(`${where} hit the ceiling`);
            if (e.out && floors > 0) expect.fail(`${where} bounced out`);
            if (e.out || e.surface === 'tin' || e.nick || (e.surface === 'floor' && ++floors > 1)) over = true;
          }
        }
        expect(over, where).toBe(true);
      }
    }
  });

  it('a ball that does reach the ceiling is out', () => {
    const ball = new Ball(physicsFor(BALL_TYPES[2]));
    ball.set(3, 6, 5, 0, 8, 0);
    const evs: BallEvent[] = [];
    for (let i = 0; i < 30; i++) ball.step(1 / 120, evs);
    expect(evs[0]).toMatchObject({ surface: 'ceiling', out: true });
    expect(ball.y).toBeLessThan(COURT.ceiling);
  });
});

describe('shot selection', () => {
  it('maps button + direction to shots on the left side', () => {
    expect(chooseShot('hard', 0, 0, 1)).toBe('drive');
    expect(chooseShot('hard', 1, 0, 1)).toBe('crossDrive');
    expect(chooseShot('hard', -1, 0, 1)).toBe('drive');
    expect(chooseShot('hard', 0, 1, 1)).toBe('boast');
    expect(chooseShot('hard', 0, -1, 1)).toBe('kill');
    expect(chooseShot('hard', 1, -1, 1)).toBe('crossKill');
    expect(chooseShot('soft', 0, 0, 1)).toBe('drop');
    expect(chooseShot('soft', 1, 0, 1)).toBe('crossDrop');
    expect(chooseShot('soft', 0, 1, 1)).toBe('lob');
    expect(chooseShot('soft', 1, 1, 1)).toBe('crossLob');
  });

  it('mirrors on the right side', () => {
    expect(chooseShot('hard', -1, 0, 5)).toBe('crossDrive');
    expect(chooseShot('hard', 1, 0, 5)).toBe('drive');
  });

  it('intentForShot round-trips through chooseShot', () => {
    for (const x of [1, 5]) {
      for (const kind of RALLY_SHOTS) {
        const i = intentForShot(kind, x);
        expect(chooseShot(i.button, i.mx, i.mz, x)).toBe(kind);
      }
    }
  });
});
