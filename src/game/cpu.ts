import type { Ball, BallEvent } from './ball';
import type { CpuSkill } from './ballTypes';
import type { PlayerIntent } from './controls';
import { COURT, T_POS } from './court';
import { PLAYER, type Player } from './player';
import type { Referee } from './referee';
import { intentForShot, type RallyShot } from './shots';
import { clamp, weightedPick, type Rng } from '../engine/math';

export type RallyState = 'serve' | 'rally' | 'point';

export interface CpuWorld {
  ball: Ball;
  referee: Referee;
  state: RallyState;
  serverId: number;
  opponent: Player;
}

const PREDICT_DT = 1 / 120;
const PREDICT_STEPS = 360;
const HOME = { x: T_POS.x, z: T_POS.z + 0.25 };

/** Where to stand so the ball is comfortably in the sweet spot. */
function standFor(bx: number, bz: number): { x: number; z: number } {
  const x = bx + (bx < COURT.width / 2 ? 0.55 : -0.55);
  return {
    x: clamp(x, PLAYER.radius, COURT.width - PLAYER.radius),
    z: clamp(bz + 0.3, 0.4, COURT.length - PLAYER.radius),
  };
}

/** Forward-simulate a copy of the ball to find the earliest point we can reach in time. */
export function predictStand(ball: Ball, ref: Referee, self: Player, delay: number): { x: number; z: number } {
  const b = ball.copy();
  const events: BallEvent[] = [];
  let front = ref.phase === 'live';
  let bounces = ref.floorBounces;
  const vmax = PLAYER.maxSpeed * self.speedMul;
  let fallback: { x: number; z: number } | null = null;
  for (let i = 1; i <= PREDICT_STEPS; i++) {
    events.length = 0;
    b.step(PREDICT_DT, events);
    for (const e of events) {
      if (e.surface === 'front' || e.surface === 'tin') front = true;
      else if (e.surface === 'floor' && front) bounces++;
    }
    if (bounces >= 2) break;
    if (!front || b.y < 0.12 || b.y > 1.3) continue;
    const s = standFor(b.x, b.z);
    const need = delay + Math.hypot(s.x - self.x, s.z - self.z) / vmax + 0.12;
    fallback = s;
    if (need <= i * PREDICT_DT) return s;
  }
  return fallback ?? HOME;
}

export function chooseCpuShot(self: Player, opp: Player, ball: Ball, skill: CpuSkill, rng: Rng): RallyShot {
  const deep = ball.z > 6.3;
  const front = ball.z < 4;
  const w: Record<RallyShot, number> = deep
    ? { drive: 45, crossDrive: 25, boast: 14, drop: 6, crossDrop: 2, lob: 3, crossLob: 5 }
    : front
      ? { drive: 22, crossDrive: 14, boast: 2, drop: 24, crossDrop: 16, lob: 6, crossLob: 16 }
      : { drive: 30, crossDrive: 22, boast: 10, drop: 20, crossDrop: 10, lob: 3, crossLob: 5 };
  const s = skill.shotSense;
  if (opp.z > 6.5) {
    w.drop *= 1 + 2 * s;
    w.crossDrop *= 1 + 1.5 * s;
    w.boast *= 1 + s;
  } else if (opp.z < 4.5) {
    w.drive *= 1 + s;
    w.crossDrive *= 1 + 1.5 * s;
    w.crossLob *= 1 + 2 * s;
    w.drop *= 1 - 0.7 * s;
    w.crossDrop *= 1 - 0.7 * s;
  }
  if (ball.y < 0.2 || self.speed() > PLAYER.maxSpeed * 0.8) {
    w.lob *= 2;
    w.crossLob *= 2;
  }
  return weightedPick(w, rng);
}

/** Drives a Player with the same PlayerIntent a human produces. */
export class CpuController {
  private react = 0;
  private replan = 0;
  private target = { ...HOME };
  private serveDelay = 1;
  private pressDelay = -1;
  private held: { mx: number; mz: number } | null = null;

  constructor(
    private self: Player,
    private skill: CpuSkill,
    private rng: Rng,
  ) {
    self.speedMul = skill.speed;
  }

  onRallyStart(): void {
    this.react = 0;
    this.replan = 0;
    this.pressDelay = -1;
    this.held = null;
    this.serveDelay = 0.8 + this.rng() * 0.6;
  }

  onStrike(byId: number): void {
    this.held = null;
    this.pressDelay = -1;
    if (byId !== this.self.id) {
      this.react = this.skill.reaction * (0.8 + 0.4 * this.rng());
      this.replan = 0;
    }
  }

  think(dt: number, w: CpuWorld): PlayerIntent {
    const intent: PlayerIntent = { mx: 0, mz: 0, hard: false, soft: false };
    const me = this.self;

    if (w.state === 'serve') {
      if (w.serverId === me.id) {
        this.serveDelay -= dt;
        if (this.serveDelay <= 0) {
          intent.hard = true;
          this.serveDelay = Infinity;
        }
      }
      return intent;
    }

    if (w.state === 'rally' && w.referee.awaiting(me.id)) {
      if (this.react > 0) {
        this.react -= dt;
        return intent;
      }
      this.replan -= dt;
      if (this.replan <= 0) {
        this.target = predictStand(w.ball, w.referee, me, 0);
        this.replan = 0.1;
      }

      const ball = w.ball;
      const d = Math.hypot(ball.x - me.x, ball.z - me.z);
      const canPress = !me.buffer && me.swingT < 0 && w.referee.canHit(me.id) && d < 1.25 && ball.y < 1.6;
      if (canPress && this.pressDelay < 0) this.pressDelay = this.rng() * this.skill.pressJitter;
      if (canPress && this.pressDelay >= 0) {
        this.pressDelay -= dt;
        if (this.pressDelay < 0) {
          const kind = chooseCpuShot(me, w.opponent, ball, this.skill, this.rng);
          const s = intentForShot(kind, ball.x);
          intent[s.button] = true;
          this.held = { mx: s.mx, mz: s.mz };
        }
      }
      if (this.held && (me.buffer || intent.hard || intent.soft)) {
        intent.mx = this.held.mx;
        intent.mz = this.held.mz;
        return intent;
      }
      this.held = null;
      this.steer(intent, this.target.x, this.target.z);
      return intent;
    }

    this.steer(intent, HOME.x, HOME.z);
    return intent;
  }

  private steer(intent: PlayerIntent, tx: number, tz: number): void {
    const dx = tx - this.self.x;
    const dz = tz - this.self.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return;
    const k = Math.min(1, dist / 0.4) / dist;
    intent.mx = dx * k;
    intent.mz = dz * k;
  }
}
