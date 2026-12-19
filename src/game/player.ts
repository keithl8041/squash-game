import { COURT } from './court';
import type { Ball } from './ball';
import type { PlayerIntent } from './controls';
import { chooseShot, type RallyShot, type ShotKind } from './shots';

export const PLAYER = {
  maxSpeed: 4.8,
  accel: 17,
  decel: 26,
  readyAccelMul: 2.0,
  readyTopSpeedMul: 1.15,
  readyTime: 0.7,
  /** Split-step: first move off the T starts at this fraction of top speed. */
  burstSpeed: 0.6,
  burstFxTime: 0.35,
  reach: 1.0,
  readyReachBonus: 0.15,
  lungeReachBonus: 0.15,
  sweetMin: 0.3,
  sweetMax: 0.9,
  sweetTop: 1.4,
  /** Highest ball you can play (overhead volley). */
  reachTop: 2.45,
  overheadQuality: 0.75,
  /** Longest a committed shot can be held in preparation before it whiffs. */
  bufferTime: 0.4,
  /** Gameplay swing: movement is slowed for this long after contact. */
  swingTime: 0.26,
  /** Visual swing incl. follow-through and recovery to the base pose. */
  swingVisTime: 0.44,
  /** How fast the body turns toward its running direction (rad/s). */
  turnRate: 9,
  radius: 0.28,
} as const;

export interface HitResult {
  kind: RallyShot;
  /** 0..1 timing/positioning quality; scales aim error. */
  quality: number;
}

export type AnimPhase = 'prep' | 'swing';

/**
 * The visible shot: committed at button press ('prep' = backswing, which is
 * what the opponent reads), then 'swing' from contact (or whiff).
 */
export interface ShotAnim {
  kind: ShotKind;
  /** 1 = forehand (ball to the right of the player), -1 = backhand. */
  side: 1 | -1;
  phase: AnimPhase;
  t: number;
  /** Ball height at contact, so the swing meets the ball. */
  contactY: number;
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
  anim: ShotAnim | null = null;
  /** Body yaw: 0 = facing the front wall, + = turned toward the right wall. */
  facing = 0;
  /** Remaining time of the ready-stance acceleration boost. */
  readyTimer = 0;
  /** Extra reach earned by being on the T when the opponent struck. */
  readyReach = false;
  /** Split-step available: the first move while ready launches at burst speed. */
  burstReady = false;
  /** Time since the split-step burst fired (for effects), or -1. */
  burstT = -1;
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
    this.anim = null;
    this.facing = 0;
    this.readyTimer = 0;
    this.readyReach = false;
    this.burstReady = false;
    this.burstT = -1;
    this.recovering = false;
  }

  /** Was on the T when the opponent struck: faster acceleration, more reach, split-step. */
  grantReady(): void {
    this.readyTimer = PLAYER.readyTime;
    this.readyReach = true;
    this.burstReady = true;
  }

  isSwinging(): boolean {
    return this.anim !== null && this.anim.phase === 'swing' && this.anim.t < PLAYER.swingTime;
  }

  isPreparing(): boolean {
    return this.anim !== null && this.anim.phase === 'prep';
  }

  startSwing(kind: ShotKind, side: 1 | -1, contactY: number): void {
    this.anim = { kind, side, phase: 'swing', t: 0, contactY };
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
    if (this.isSwinging()) top *= 0.45;

    const ready = this.readyTimer > 0;
    if (ready) {
      this.readyTimer -= dt;
      top *= PLAYER.readyTopSpeedMul;
      if (this.burstReady && len > 0.3) {
        const burst = top * PLAYER.burstSpeed;
        if (this.speed() < burst) {
          this.vx = mx * burst;
          this.vz = mz * burst;
        }
        this.burstReady = false;
        this.burstT = 0;
      }
    } else {
      this.burstReady = false;
    }
    if (this.burstT >= 0) {
      this.burstT += dt;
      if (this.burstT > PLAYER.burstFxTime) this.burstT = -1;
    }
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
    if (this.anim) {
      this.anim.t += dt;
      if (this.anim.phase === 'swing' && this.anim.t > PLAYER.swingVisTime) this.anim = null;
    }
    this.turn(dt);
  }

  /** Face the running direction when moving fast; square up to the front wall otherwise. */
  private turn(dt: number): void {
    const sp = this.speed();
    let target = 0;
    if (!this.anim && sp > 1.2) target = Math.max(-1.75, Math.min(1.75, Math.atan2(this.vx, -this.vz)));
    const diff = target - this.facing;
    const step = PLAYER.turnRate * dt;
    this.facing += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
  }

  /**
   * A press commits the shot (button + direction held *now*) and starts the
   * backswing. The swing fires when the ball reaches the sweet spot, or at the
   * edge of reach as preparation runs out; if the ball never arrives it whiffs.
   */
  hitCheck(intent: PlayerIntent, ball: Ball, canHit: boolean): HitResult | null {
    if ((intent.hard || intent.soft) && !this.anim) {
      const kind = chooseShot(intent.hard ? 'hard' : 'soft', intent.mx, intent.mz, this.x);
      this.anim = { kind, side: ball.x >= this.x ? 1 : -1, phase: 'prep', t: 0, contactY: 1 };
    }
    const anim = this.anim;
    if (!anim || anim.phase !== 'prep') return null;

    const dx = ball.x - this.x;
    const dz = ball.z - this.z;
    const d = Math.hypot(dx, dz);
    const inReach = canHit && !ball.held && d <= this.reach() && ball.y > 0.03 && ball.y < PLAYER.reachTop;
    const inBand = inReach && d >= PLAYER.sweetMin && d <= PLAYER.sweetMax;
    const sweet = inBand && ball.y >= 0.12 && ball.y <= PLAYER.sweetTop;
    const overhead = inBand && ball.y > PLAYER.sweetTop;
    const expiring = anim.t >= PLAYER.bufferTime;
    if (d < 2) anim.side = dx >= 0 ? 1 : -1;

    if (sweet || overhead || (inReach && expiring)) {
      const quality = sweet
        ? Math.max(0.6, 1 - Math.max(0, Math.abs(d - 0.62) - 0.15) * 1.2 - Math.max(0, ball.y - 1.0) * 0.6)
        : overhead
          ? PLAYER.overheadQuality
          : 0.35;
      const kind = anim.kind === 'serve' ? 'drive' : anim.kind;
      this.startSwing(kind, anim.side, ball.y);
      this.stats.shots++;
      return { kind, quality };
    }
    if (expiring) this.startSwing(anim.kind, anim.side, 1);
    return null;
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
