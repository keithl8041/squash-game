import { COURT } from './court';
import type { Ball } from './ball';
import type { PlayerIntent } from './controls';
import { chooseShot, type RallyShot, type ShotButton } from './shots';

export const PLAYER = {
  maxSpeed: 4.8,
  accel: 17,
  decel: 26,
  readyAccelMul: 1.7,
  readyTime: 0.6,
  reach: 1.0,
  readyReachBonus: 0.15,
  lungeReachBonus: 0.15,
  sweetMin: 0.3,
  sweetMax: 0.9,
  bufferTime: 0.35,
  swingTime: 0.26,
  radius: 0.28,
} as const;

export interface HitResult {
  kind: RallyShot;
  /** 0..1 timing/positioning quality; scales aim error. */
  quality: number;
}

export interface PlayerStats {
  onT: number;
  chances: number;
  shots: number;
}

export class Player {
  x = 0;
  z = 0;
  px = 0;
  pz = 0;
  vx = 0;
  vz = 0;
  /** Elapsed swing animation time, or -1 when not swinging. */
  swingT = -1;
  swingSide: 1 | -1 = 1;
  buffer: { button: ShotButton; age: number } | null = null;
  /** Remaining time of the ready-stance acceleration boost. */
  readyTimer = 0;
  /** Extra reach earned by being on the T when the opponent struck. */
  readyReach = false;
  /** Just played a shot and hasn't got back to the T yet. */
  recovering = false;
  runPhase = 0;
  speedMul = 1;
  stats: PlayerStats = { onT: 0, chances: 0, shots: 0 };

  constructor(
    public readonly id: number,
    public name: string,
    public color: string,
  ) {}

  place(x: number, z: number): void {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.vx = this.vz = 0;
    this.swingT = -1;
    this.buffer = null;
    this.readyTimer = 0;
    this.readyReach = false;
    this.recovering = false;
  }

  speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  reach(): number {
    let r = PLAYER.reach;
    if (this.readyReach) r += PLAYER.readyReachBonus;
    if (this.speed() > PLAYER.maxSpeed * this.speedMul * 0.8) r += PLAYER.lungeReachBonus;
    return r;
  }

  move(dt: number, intent: PlayerIntent): void {
    this.px = this.x;
    this.pz = this.z;

    let mx = intent.mx;
    let mz = intent.mz;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    let top = PLAYER.maxSpeed * this.speedMul;
    if (this.swingT >= 0) top *= 0.45;

    const ready = this.readyTimer > 0;
    if (ready) this.readyTimer -= dt;
    const a = (len > 0.01 ? PLAYER.accel : PLAYER.decel) * (ready ? PLAYER.readyAccelMul : 1);
    const dvx = mx * top - this.vx;
    const dvz = mz * top - this.vz;
    const dl = Math.hypot(dvx, dvz);
    const maxDv = a * dt;
    const k = dl > maxDv ? maxDv / dl : 1;
    this.vx += dvx * k;
    this.vz += dvz * k;

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const m = PLAYER.radius;
    if (this.x < m || this.x > COURT.width - m) {
      this.x = Math.min(COURT.width - m, Math.max(m, this.x));
      this.vx = 0;
    }
    if (this.z < 0.4 || this.z > COURT.length - m) {
      this.z = Math.min(COURT.length - m, Math.max(0.4, this.z));
      this.vz = 0;
    }

    this.runPhase += this.speed() * dt * 2.8;
    if (this.swingT >= 0) {
      this.swingT += dt;
      if (this.swingT > PLAYER.swingTime) this.swingT = -1;
    }
  }

  /**
   * Shot presses are buffered; the swing fires when the ball is in the sweet
   * spot (or at the edge of reach as the buffer runs out). Pressing too early
   * whiffs.
   */
  hitCheck(dt: number, intent: PlayerIntent, ball: Ball, canHit: boolean): HitResult | null {
    if (intent.hard || intent.soft) this.buffer = { button: intent.hard ? 'hard' : 'soft', age: 0 };
    if (!this.buffer) return null;
    this.buffer.age += dt;

    const dx = ball.x - this.x;
    const dz = ball.z - this.z;
    const d = Math.hypot(dx, dz);
    const inReach = canHit && !ball.held && d <= this.reach() && ball.y > 0.03 && ball.y < 2.1;
    const sweet = inReach && d >= PLAYER.sweetMin && d <= PLAYER.sweetMax && ball.y >= 0.12 && ball.y <= 1.4;
    const expiring = this.buffer.age >= PLAYER.bufferTime;
    const side: 1 | -1 = dx >= 0 ? 1 : -1;

    if (sweet || (inReach && expiring)) {
      const quality = sweet
        ? Math.max(0.6, 1 - Math.max(0, Math.abs(d - 0.62) - 0.15) * 1.2 - Math.max(0, ball.y - 1.0) * 0.6)
        : 0.35;
      const kind = chooseShot(this.buffer.button, intent.mx, intent.mz, ball.x);
      this.buffer = null;
      this.swingT = 0;
      this.swingSide = side;
      this.stats.shots++;
      return { kind, quality };
    }
    if (expiring) {
      this.buffer = null;
      this.swingT = 0;
      this.swingSide = side;
    }
    return null;
  }

  swing(side: 1 | -1): void {
    this.swingT = 0;
    this.swingSide = side;
  }
}

/** Push overlapping players apart (no lets/strokes in the MVP). */
export function separatePlayers(a: Player, b: Player): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz);
  const min = PLAYER.radius * 2;
  if (d >= min) return;
  const nx = d > 1e-4 ? dx / d : 1;
  const nz = d > 1e-4 ? dz / d : 0;
  const push = (min - d) / 2;
  a.x -= nx * push;
  a.z -= nz * push;
  b.x += nx * push;
  b.z += nz * push;
}
