import { COURT } from './court';
import type { Ball } from './ball';
import type { PlayerIntent } from './controls';
import { ACT_TIME, SWAP_AT, type Act, type ActKind } from './reactions';
import type { Referee } from './referee';
import { LATE_SOFT, LEAD, arrivals, depthOf, judge, nearest, timedShot, zoneAt, type Depth, type Timing } from './timing';
import { chooseShot, isServe, type RallyShot, type ShotKind } from './shots';

export const PLAYER = {
  maxSpeed: 5,
  accel: 13,
  decel: 17,
  readyAccelMul: 2.4,
  readyTopSpeedMul: 1.15,
  readyTime: 0.7,
  burstFxTime: 0.35,
  reach: 1.06,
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
  turnRate: 7,
  /** ...and eases into place at this rate (1/s), so it never snaps or twitches. */
  turnEase: 9,
  /** Squaring up to the wall you're about to hit is quicker than that. */
  shotTurnRate: 20,
  /** Furthest the body turns from the front wall while running (rad, ~70°). */
  maxRunTurn: 1.2,
  radius: 0.28,
  /** Second button within this long of the first turns the shot into a dive. */
  diveWindow: 0.1,
  diveSpeed: 7.2,
  /** Sliding along the floor; then lying there until diveTime. */
  diveSlide: 0.35,
  diveTime: 1.05,
  diveReach: 1.85,
  /** Ball must be below this to be dug out by a dive. */
  diveTop: 1.3,
  /** The dive can make contact for this long. */
  diveHitTime: 0.4,
  diveQuality: 0.4,
  /** Extra reach and sweet-spot depth at full assist (blue ball). */
  assistReach: 0.45,
  assistSweet: 0.3,
  /** Full assist slides a committed player toward the ball this fast (m/s). */
  assistSlide: 2.6,
  /** Running faster than this along a direction key means it's movement, not a shot modifier. */
  modifierRunSpeed: 1.8,
  /** Quality of a shot stretched for at the edge of reach as the ball goes past. */
  stretchQuality: 0.5,
  /** A button down this long counts as a hold; a normal press stays a normal press. */
  holdStart: 0.18,
  /** Holding the button keeps the preparation (and the disguise) up to this long. */
  holdMax: 1.0,
  /** Accuracy left after holding past the sweet spot, or changing the shot at release. */
  holdPenalty: 0.9,
  /** Power kill: holding hard for this long is a full charge (s)... */
  chargeFull: 1.0,
  /** ...your feet slow to this share of full pace as it builds, by this long in (s)... */
  chargePace: 0.5,
  chargeSlow: 0.5,
  /** ...it can be held this long in all, and let go this long before the ball's in reach (Direction control). */
  chargeMax: 3,
  releaseEarly: 0.25,
  /** Accuracy left after switching to the other button's shot late. */
  switchPenalty: 0.8,
} as const;

/** A power kill is at least this well struck: you've had all day. */
const POWER_QUALITY = 0.85;

/** Run stride (m from the centre to the front of a step) at a given speed. */
export function strideFor(speed: number): number {
  return 0.12 + 0.24 * Math.min(1, speed / 2.5);
}

export interface HitResult {
  kind: RallyShot;
  /** 0..1 timing/positioning quality; scales aim error. */
  quality: number;
  /** Timing control: when it was met. */
  zone?: Timing['zone'];
  /** A fully charged kill. */
  power?: boolean;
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
  /** Which button committed it (a second button soon after means dive). */
  button?: 'hard' | 'soft';
  /** What the preparation looks like (what the opponent reads); differs from `kind` after a late change. */
  shown?: ShotKind;
  /** The button is still held: the swing waits for its release (disguise). */
  held?: boolean;
  /** Held past the point where the swing would have fired. */
  waited?: boolean;
  /** The shot direction was set deliberately at the press (CPU), so release doesn't re-aim it. */
  aimed?: boolean;
  /** Serves: where the ball was struck (world), so the racket meets it. */
  at?: [number, number, number];
  /** Accuracy multiplier from late changes (1 = none). */
  late?: number;
  /** Timing control: the racket is back ready for a ball on its way; no shot committed yet. */
  auto?: boolean;
  /** Timing control: `t` when the button was pressed. */
  pressT?: number;
  /** Timing control: how the press was timed; null = no ball was due. */
  timing?: Timing | null;
  /** Let go fully charged: a power kill, if it's met cleanly. */
  power?: boolean;
  /** Direction control: let go after charging, it waits for the ball until `t` gets here. */
  until?: number;
}

export interface DiveState {
  t: number;
  /** Unit direction of the dive. */
  dx: number;
  dz: number;
}

export interface PlayerStats {
  onT: number;
  chances: number;
  shots: number;
}

/** A look someone's picked: a place in each list of choices (`render/outfit.ts`). */
export interface Outfit {
  skin: number;
  style: number;
  hair: number;
  build: number;
  beard: number;
  glasses: number;
  band: number;
  skirt: number;
  racquet: number;
  face: number;
}

export class Player {
  x = 0;
  z = 0;
  px = 0;
  pz = 0;
  vx = 0;
  vz = 0;
  anim: ShotAnim | null = null;
  dive: DiveState | null = null;
  /** Body yaw: 0 = facing the front wall, + = turned toward the right wall. */
  facing = 0;
  /** Remaining time of the ready-stance acceleration boost. */
  readyTimer = 0;
  /** Extra reach earned by being on the T when the opponent struck. */
  readyReach = false;
  /** Split-step available: the first move while ready pushes off hard. */
  burstReady = false;
  /** Time since the split-step burst fired (for effects), or -1. */
  burstT = -1;
  /** Just played a shot and hasn't got back to the T yet. */
  recovering = false;
  runPhase = 0;
  speedMul = 1;
  /** 0..1 forgiveness from the ball level: reach, sweet spot, slide to the ball. */
  assist = 0;
  /** Velocity of the last assist slide, so the run animation includes it. */
  slideVx = 0;
  slideVz = 0;
  stats: PlayerStats = { onT: 0, chances: 0, shots: 0 };
  /** Plays left-handed. Looks only: the sim is the same either way. */
  lefty = false;
  /** Timing control (humans who chose it): when you swing picks the shot. See `timing.ts`. */
  timed = false;
  /** Holding hard while the ball comes: how long for (s), or null. A full charge is a power kill. */
  charge: number | null = null;
  /** Timing control: how the press that began it was timed, in case it was only a tap. */
  private chargeTap: Timing | null = null;
  /** Timing control: holding forward (a kill) or back (a lob), for the guide. */
  depth: Depth = null;
  /** Timing control: just swung at nothing, too early or too late. The sim reports it and clears it. */
  mistimed: 'early' | 'late' | null = null;
  /** Reacting to a point, or handling the ball between points (drawn over whatever the legs are doing). */
  act: Act | null = null;
  /** Racquet in the wrong hand for now, to shake with the right (a left-hander has no need: see `rigInputFor`). */
  swapped = false;
  /** The free hand is on this (world): the ball, or the opponent's hand. `handHold` (0..1) eases it there and away. */
  handAt: [number, number, number] | null = null;
  handHold = 0;
  /** Where the free hand last was, while it lets go. */
  handWas: [number, number, number] | null = null;
  /** Bouncing the ball: where the strings are waiting for it (world). */
  stringsAt: [number, number, number] | null = null;
  /** Between points: free to turn right round, toward `faceAt` (yaw) if there's something to look at. */
  relaxed = false;
  faceAt: number | null = null;
  /** Who they are to look at, wherever they play from (`id` is the seat, which can change in King of the Court). */
  who: number;
  /** Their racquet, if one's been dealt; otherwise it goes by name. */
  racquet: number | undefined = undefined;
  /** What they've chosen to look like, if they have. */
  outfit: Outfit | undefined = undefined;
  /** Which club member they are, for their habits; otherwise it goes by `who`. */
  manner: number | undefined = undefined;

  constructor(
    /** Their seat in the sim: 0 or 1. */
    public id: number,
    public name: string,
    public color: string,
  ) {
    this.who = id;
  }

  place(x: number, z: number): void {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.vx = this.vz = 0;
    this.facing = 0;
    this.act = null;
    this.handAt = this.handWas = this.stringsAt = null;
    this.handHold = 0;
    this.newRally();
  }

  /** Forget the last rally, staying where they are. */
  newRally(): void {
    this.relaxed = this.swapped = false;
    this.faceAt = null;
    this.charge = null;
    this.anim = null;
    this.mistimed = null;
    this.depth = null;
    this.dive = null;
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

  startAct(kind: ActKind): void {
    this.act = { kind, t: 0, prev: this.act ? { kind: this.act.kind, t: this.act.t } : null };
  }

  /** Let go of whatever the hands were doing. */
  endAct(): void {
    if (this.act && this.act.kind !== 'none') this.startAct('none');
  }

  private advanceAct(dt: number): void {
    if (this.act) {
      const was = this.act.t;
      this.act.t += dt;
      if (this.act.kind === 'swap' && was < SWAP_AT && this.act.t >= SWAP_AT) this.swapped = !this.swapped;
      if (this.act.prev) this.act.prev.t += dt;
      if (this.act.t >= ACT_TIME[this.act.kind]) this.act = null;
    }
    if (this.handAt) this.handWas = this.handAt;
    this.handHold = Math.max(0, Math.min(1, this.handHold + (this.handAt ? dt : -dt) / 0.12));
    if (this.handHold === 0) this.handWas = null;
  }

  isSwinging(): boolean {
    return this.anim !== null && this.anim.phase === 'swing' && this.anim.t < PLAYER.swingTime;
  }

  isDiving(): boolean {
    return this.dive !== null;
  }

  isPreparing(): boolean {
    return this.anim !== null && this.anim.phase === 'prep';
  }

  /** `shown`: the preparation the swing starts from, if a disguise changed the shot. */
  startSwing(kind: ShotKind, side: 1 | -1, contactY: number, shown?: ShotKind): void {
    this.anim = { kind, side, phase: 'swing', t: 0, contactY, shown };
  }

  /** How charged a power kill is: 0..1, 1 = ready. */
  charged(): number {
    return this.charge === null ? 0 : Math.max(0, Math.min(1, (this.charge - PLAYER.holdStart) / (PLAYER.chargeFull - PLAYER.holdStart)));
  }

  speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  reach(): number {
    let r = PLAYER.reach + PLAYER.assistReach * this.assist;
    if (this.readyReach) r += PLAYER.readyReachBonus;
    if (this.speed() > PLAYER.maxSpeed * this.speedMul * 0.8) r += PLAYER.lungeReachBonus;
    return r;
  }

  move(dt: number, intent: PlayerIntent): void {
    this.px = this.x;
    this.pz = this.z;
    this.advanceAct(dt);
    if (this.dive) {
      this.stepDive(dt);
      return;
    }

    let mx = intent.mx;
    let mz = intent.mz;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    let top = PLAYER.maxSpeed * this.speedMul;
    if (this.isSwinging()) top *= 0.45;
    if (this.charge !== null) {
      this.charge += dt;
      // Winding up plants your feet.
      const k = Math.max(0, Math.min(1, (this.charge - PLAYER.holdStart) / (PLAYER.chargeSlow - PLAYER.holdStart)));
      top *= 1 - (1 - PLAYER.chargePace) * k;
    }

    const ready = this.readyTimer > 0;
    if (ready) {
      this.readyTimer -= dt;
      top *= PLAYER.readyTopSpeedMul;
      if (this.burstReady && len > 0.3) {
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

    this.integrate(dt);
    // One phase unit per step; matching it to the stride keeps planted feet still.
    const sp = Math.hypot(this.vx + this.slideVx, this.vz + this.slideVz);
    this.slideVx = this.slideVz = 0;
    this.runPhase += (sp * dt) / (2 * strideFor(sp));
    this.advanceAnim(dt);
    this.turn(dt);
  }

  protected integrate(dt: number): void {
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
  }

  private advanceAnim(dt: number): void {
    if (!this.anim) return;
    this.anim.t += dt;
    if (this.anim.phase === 'swing' && this.anim.t > PLAYER.swingVisTime) this.anim = null;
  }

  /**
   * Squash players keep the front wall in view: running back they turn
   * side-on and look over the shoulder rather than turning their back to it.
   * With a shot committed they square up to the wall the ball is going to.
   */
  private turn(dt: number): void {
    const sp = this.speed();
    if (this.relaxed && !this.anim) {
      const want = this.faceAt ?? (sp > 0.6 ? Math.atan2(this.vx, -this.vz) : this.facing);
      const gap = Math.atan2(Math.sin(want - this.facing), Math.cos(want - this.facing));
      const f = this.facing + Math.sign(gap) * Math.min(PLAYER.turnRate * dt, Math.abs(gap) * Math.min(1, PLAYER.turnEase * dt));
      this.facing = Math.atan2(Math.sin(f), Math.cos(f));
      return;
    }
    let target = 0;
    let rate: number = PLAYER.turnRate;
    let ease: number = PLAYER.turnEase;
    if (this.anim) {
      target = activeWallYaw(this.anim);
      rate = PLAYER.shotTurnRate;
      ease = PLAYER.shotTurnRate;
    } else if (sp > 0.8) {
      let f = Math.atan2(this.vx, -this.vz);
      // Straight back: keep turning the way we already are, don't flip.
      if (Math.abs(f) > 2.6 && Math.abs(this.facing) > 0.1) f = Math.sign(this.facing) * Math.abs(f);
      target = Math.max(-PLAYER.maxRunTurn, Math.min(PLAYER.maxRunTurn, f)) * Math.min(1, (sp - 0.8) / 1.6);
    }
    const diff = target - this.facing;
    this.facing += Math.sign(diff) * Math.min(rate * dt, Math.abs(diff) * Math.min(1, ease * dt));
  }

  /** Both buttons: throw yourself at a ball that's out of reach. */
  startDive(intent: PlayerIntent, ball: Ball): void {
    let dx = intent.mx;
    let dz = intent.mz;
    if (Math.hypot(dx, dz) < 0.3) {
      dx = ball.x - this.x;
      dz = ball.z - this.z;
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    this.charge = null;
    this.dive = { t: 0, dx, dz };
    // Forehand if the ball is on the right of the dive direction.
    const side = (ball.x - this.x) * -dz + (ball.z - this.z) * dx >= 0 ? 1 : -1;
    this.anim = { kind: 'lob', side, phase: 'prep', t: 0, contactY: 0.5 };
    this.facing = Math.atan2(dx, -dz);
    this.vx = dx * PLAYER.diveSpeed * this.speedMul;
    this.vz = dz * PLAYER.diveSpeed * this.speedMul;
    this.readyTimer = 0;
    this.burstReady = false;
  }

  private stepDive(dt: number): void {
    const d = this.dive!;
    d.t += dt;
    const k = Math.max(0, 1 - d.t / PLAYER.diveSlide);
    const v = PLAYER.diveSpeed * this.speedMul * k * k;
    this.vx = d.dx * v;
    this.vz = d.dz * v;
    this.integrate(dt);
    this.advanceAnim(dt);
    if (d.t >= PLAYER.diveTime) {
      this.dive = null;
      this.vx = this.vz = 0;
    }
  }

  /**
   * A press commits the shot (button + direction held *now*) and starts the
   * backswing. The swing fires when the ball reaches the sweet spot, or at the
   * edge of reach as preparation runs out; if the ball never arrives it whiffs.
   *
   * Disguise: keep the button held and the swing waits for its release, so
   * the opponent sees the same preparation for longer. Release re-aims the
   * shot by the direction held then; pressing the other button switches to
   * its shot. The preparation shown doesn't change, and late changes cost a
   * little accuracy.
   */
  hitCheck(intent: PlayerIntent, ball: Ball, canHit: boolean, referee?: Referee): HitResult | null {
    if (this.timed && referee) return this.timedHitCheck(intent, ball, canHit, referee);
    let fireNow = false;
    if (!this.dive && (intent.hard || intent.soft)) {
      const a = this.anim;
      const both = intent.hard && intent.soft;
      const prep = a?.phase === 'prep' && a.button !== undefined ? a : null;
      const other = prep?.button === 'hard' ? 'soft' : 'hard';
      const second = prep !== null && prep.t <= PLAYER.diveWindow && intent[other];
      if ((both && !this.isSwinging()) || second) this.startDive(intent, ball);
      else if (!a) {
        const button = intent.hard ? 'hard' : 'soft';
        const dir = intent.shotDir ?? this.shotModifier(intent);
        const kind = chooseShot(button, dir.mx, dir.mz, this.x);
        this.anim = {
          kind, shown: kind, side: ball.x >= this.x ? 1 : -1, phase: 'prep', t: 0, contactY: 1, button,
          held: !!intent.hold?.[button], aimed: !!intent.shotDir, late: 1,
        };
        if (button === 'hard' && intent.hold?.hard && !intent.shotDir && referee?.awaiting(this.id)) this.charge = 0;
      } else if (prep && intent[other] && prep.held && intent.hold?.[prep.button!] && !isServe(prep.kind)) {
        // Holding one button, press the other: a late switch to its shot, played as soon as the ball is in reach.
        const dir = intent.shotDir ?? this.shotModifier(intent);
        prep.kind = chooseShot(other, dir.mx, dir.mz, this.x);
        prep.button = other;
        prep.held = false;
        this.charge = null;
        prep.late = Math.min(prep.late ?? 1, PLAYER.switchPenalty);
        fireNow = true;
      }
    }
    const anim = this.anim;
    if (!anim || anim.phase !== 'prep') {
      this.charge = null;
      return null;
    }
    if (this.dive) return this.diveHitCheck(anim, ball, canHit);

    const down = !!(anim.held && anim.button && intent.hold?.[anim.button]);
    const holding = down && anim.t >= PLAYER.holdStart;
    if (anim.held && !down) {
      // Released: re-aim by the direction held now, and swing if we were waiting.
      anim.held = false;
      if (!anim.aimed && anim.button && !isServe(anim.kind)) {
        const dir = this.shotModifier(intent);
        const kind = chooseShot(anim.button, dir.mx, dir.mz, this.x);
        if (kind !== anim.kind) {
          anim.kind = kind;
          anim.late = Math.min(anim.late ?? 1, PLAYER.holdPenalty);
        }
      }
      if (anim.waited) {
        anim.late = Math.min(anim.late ?? 1, PLAYER.holdPenalty);
        fireNow = true;
      }
      if (this.charge !== null) {
        if (this.charged() === 1 && anim.kind !== 'boast') {
          anim.kind = anim.kind === 'crossDrive' || anim.kind === 'crossKill' ? 'crossKill' : 'kill';
          anim.power = true;
          anim.late = 1;
        }
        anim.until = Math.max(PLAYER.bufferTime, anim.t + PLAYER.releaseEarly);
        this.charge = null;
      }
    }

    const dx = ball.x - this.x;
    const dz = ball.z - this.z;
    const d = Math.hypot(dx, dz);
    const inReach = canHit && !ball.held && d <= this.reach() && ball.y > 0.03 && ball.y < PLAYER.reachTop;
    const sweetMax = PLAYER.sweetMax + PLAYER.assistSweet * this.assist;
    const inBand = inReach && d >= PLAYER.sweetMin && d <= sweetMax;
    // Ball in reach but about to go past: stretch for it now rather than miss.
    const leaving = inReach && !inBand && dx * ball.vx + dz * ball.vz > 0;
    const sweet = inBand && ball.y >= 0.12 && ball.y <= PLAYER.sweetTop;
    const overhead = inBand && ball.y > PLAYER.sweetTop;
    const expiring = anim.t >= (!holding ? (anim.until ?? PLAYER.bufferTime) : this.charge !== null ? PLAYER.chargeMax : PLAYER.holdMax);
    if (d < 2) anim.side = dx >= 0 ? 1 : -1;
    // Holding: let the ball come; only a ball about to get past forces the swing.
    if (holding && (sweet || overhead)) anim.waited = true;
    const fire = holding ? leaving || (inReach && expiring) : sweet || overhead || leaving || (inReach && (expiring || fireNow));

    if (fire) {
      const quality = sweet
        ? Math.max(0.6, 1 - Math.max(0, Math.abs(d - 0.62) - 0.15 - PLAYER.assistSweet * this.assist) * 1.2 - Math.max(0, ball.y - 1.0) * 0.6)
        : overhead
          ? PLAYER.overheadQuality
          : leaving
            ? PLAYER.stretchQuality
            : fireNow
              ? 0.75
              : 0.35;
      const kind = isServe(anim.kind) ? 'drive' : anim.kind;
      this.charge = null;
      this.startSwing(kind, anim.side, ball.y, anim.shown);
      this.stats.shots++;
      // Stretching for it, there's no weight behind it.
      if (anim.power && (sweet || overhead)) return { kind, quality: Math.max(quality, POWER_QUALITY), power: true };
      return { kind, quality: quality * (anim.late ?? 1) };
    }
    if (expiring) {
      this.charge = null;
      this.startSwing(anim.kind, anim.side, 1, anim.shown);
    }
    return null;
  }

  /**
   * Timing control. The racket goes back by itself as the ball comes; the
   * press is the swing, and when it comes picks the shot (`timing.ts`).
   * Forward and back count even when running that way: chasing a ball to the
   * back is just when you want a lob.
   */
  private timedHitCheck(intent: PlayerIntent, ball: Ball, canHit: boolean, referee: Referee): HitResult | null {
    this.depth = depthOf(intent.mz);
    if (this.dive) return this.anim?.phase === 'prep' ? this.diveHitCheck(this.anim, ball, canHit) : null;
    const side = ball.x >= this.x ? 1 : -1;
    const pressed = this.anim?.phase === 'prep' && !this.anim.auto ? this.anim : null;
    if (this.charge !== null && !intent.soft) return this.windUp(intent, ball, canHit, referee, side);
    const tapped = intent.hard || intent.soft;
    if (tapped) {
      const second = this.charge !== null ? this.charge <= PLAYER.diveWindow
        : pressed && pressed.t - pressed.pressT! <= PLAYER.diveWindow && intent[pressed.button === 'hard' ? 'soft' : 'hard'];
      if ((intent.hard && intent.soft && !this.isSwinging()) || second) {
        this.startDive(intent, ball);
        return this.diveHitCheck(this.anim!, ball, canHit);
      }
      // Changed your mind: a soft shot after all.
      this.charge = null;
    }
    if (!pressed && (!this.anim || this.anim.auto)) {
      const coming = arrivals(ball, referee, this, 0.3);
      if (tapped) {
        const button = intent.hard ? 'hard' : 'soft';
        const timing = judge(coming.filter((a) => a.d <= this.reach() + 0.05), this.assist);
        const kind = timedShot(button, this.depth, timing?.zone ?? 'on');
        const t = this.anim?.t ?? 0;
        if (button === 'hard' && intent.hold?.hard && (!timing || timing.zone === 'tooEarly') && referee.awaiting(this.id)) {
          // Not due yet, and still held: wind up for a big one. (If it's only a tap, it's judged as one.)
          this.charge = 0;
          this.chargeTap = timing;
          return this.windUp(intent, ball, canHit, referee, side);
        }
        this.anim = { kind, shown: this.anim?.shown ?? kind, side, phase: 'prep', t, contactY: 1, button, pressT: t, timing };
      } else {
        const due = coming.some((a) => a.t < 0.45 && a.t > -0.2);
        if (due && !this.anim) this.anim = { kind: 'drive', shown: 'drive', side, phase: 'prep', t: 0, contactY: 1, auto: true };
        else if (due) this.anim!.side = side;
        // Gone past, or no longer reachable: the racket comes back down.
        else if (this.anim) this.lowerRacket();
        return null;
      }
    }
    return this.timedSwing(ball, canHit, side);
  }

  /** Timing control, winding up: hard is held with the ball on its way. Letting go is the swing, timed like any other. */
  private windUp(intent: PlayerIntent, ball: Ball, canHit: boolean, referee: Referee, side: 1 | -1): HitResult | null {
    if (!referee.awaiting(this.id)) {
      this.charge = null;
      return null;
    }
    this.anim ??= { kind: 'drive', shown: 'drive', side, phase: 'prep', t: 0, contactY: 1, auto: true };
    const coming = arrivals(ball, referee, this, 0.05);
    if (intent.hold?.hard) {
      this.anim.side = side;
      const n = nearest(coming);
      if (n && zoneAt(n.off, this.assist) === 'tooLate' && !coming.some((a) => a.t > 0)) {
        // Held on too long: it's gone.
        this.charge = null;
        this.mistimed = 'late';
        this.startSwing('kill', side, 1, this.anim.shown);
      }
      return null;
    }
    const tap = this.charge! < PLAYER.holdStart;
    const full = this.charged() === 1;
    this.charge = null;
    const timing = tap ? this.chargeTap : judge(coming, this.assist);
    const zone = timing?.zone ?? 'on';
    const power = full && (zone === 'early' || zone === 'on');
    const { t, shown } = this.anim;
    this.anim = { kind: timedShot('hard', power ? 'forward' : this.depth, zone), shown, side, phase: 'prep', t, contactY: 1, button: 'hard', pressT: t, timing, power };
    return this.timedSwing(ball, canHit, side);
  }

  /** Timing control: the swing is on its way; the hit comes a moment after the press. */
  private timedSwing(ball: Ball, canHit: boolean, side: 1 | -1): HitResult | null {
    const anim = this.anim;
    if (!anim || anim.phase !== 'prep' || anim.pressT === undefined) return null;
    const since = anim.t - anim.pressT;
    const { timing } = anim;
    if (!timing) {
      // Nothing to hit: no swing (but there's time to make it a dive).
      if (since > PLAYER.diveWindow) this.anim = { ...anim, auto: true, pressT: undefined };
      return null;
    }
    const miss = timing.zone === 'tooEarly' || timing.zone === 'tooLate';
    if (!miss && since >= LEAD) {
      const d = Math.hypot(ball.x - this.x, ball.z - this.z);
      // Late: reaching back for a ball that's already past.
      const r = this.reach() + (timing.zone === 'late' ? 0.6 : 0.2);
      if (canHit && !ball.held && d <= r && ball.y > 0.03 && ball.y < PLAYER.reachTop) {
        const kind = anim.kind as RallyShot;
        this.startSwing(kind, side, ball.y, anim.shown);
        this.stats.shots++;
        const loose = timing.zone === 'late' && anim.button === 'soft' ? LATE_SOFT : 1;
        if (anim.power) return { kind, quality: Math.max(timing.quality, POWER_QUALITY), zone: timing.zone, power: true };
        return { kind, quality: timing.quality * loose, zone: timing.zone };
      }
    }
    if (since > (miss ? PLAYER.diveWindow : 0.6)) {
      this.mistimed = timing.zone === 'late' || timing.zone === 'tooLate' ? 'late' : 'early';
      this.startSwing(anim.kind, anim.side, 1, anim.shown);
    }
    return null;
  }

  /** Timing control: ease the waiting racket back down (its pose follows `t`). */
  private lowerRacket(): void {
    const a = this.anim!;
    a.t = Math.min(a.t, 0.15) - 1 / 40;
    if (a.t <= 0) this.anim = null;
  }

  /**
   * Direction keys double as running keys, so a key only modifies the shot
   * if you aren't running hard that way (holding "back" to chase a deep ball
   * shouldn't turn every drive into a boast).
   */
  private shotModifier(intent: PlayerIntent): { mx: number; mz: number } {
    const run = PLAYER.modifierRunSpeed;
    return {
      mx: intent.mx * this.vx > run * Math.abs(intent.mx) ? 0 : intent.mx,
      mz: intent.mz * this.vz > run * Math.abs(intent.mz) ? 0 : intent.mz,
    };
  }

  /**
   * Assist: with a shot committed, slide toward where the ball will pass so it
   * goes by at a comfortable distance. Scaled by the ball level's assist.
   */
  assistToward(ball: Ball, canHit: boolean, dt: number): void {
    if (this.assist <= 0 || !canHit || this.dive || this.anim?.phase !== 'prep') return;
    const rx = ball.x - this.x;
    const rz = ball.z - this.z;
    const v2 = ball.vx * ball.vx + ball.vz * ball.vz;
    if (v2 < 0.25 || Math.hypot(rx, rz) > 3.5) return;
    const t = -(rx * ball.vx + rz * ball.vz) / v2;
    if (t <= 0 || t > 0.6) return;
    // Closest point of the ball's path, and the spot 0.6 m to our side of it.
    const px = ball.x + ball.vx * t;
    const pz = ball.z + ball.vz * t;
    let nx = this.x - px;
    let nz = this.z - pz;
    const nl = Math.hypot(nx, nz);
    if (nl < 1e-3) return;
    nx /= nl;
    nz /= nl;
    const gx = px + nx * 0.6 - this.x;
    const gz = pz + nz * 0.6 - this.z;
    const gl = Math.hypot(gx, gz);
    // Eased in and out, so it reads as a last adjusting step.
    const step = Math.min(gl * Math.min(1, 7 * dt), PLAYER.assistSlide * this.assist * Math.min(1, this.anim.t / 0.1) * dt);
    if (gl < 1e-3) return;
    const ox = this.x;
    const oz = this.z;
    this.x = Math.min(COURT.width - PLAYER.radius, Math.max(PLAYER.radius, this.x + (gx / gl) * step));
    this.z = Math.min(COURT.length - PLAYER.radius, Math.max(0.4, this.z + (gz / gl) * step));
    this.slideVx = (this.x - ox) / dt;
    this.slideVz = (this.z - oz) / dt;
  }

  /** A dive digs the ball out as a lob: long reach, low balls only, loose. */
  private diveHitCheck(anim: ShotAnim, ball: Ball, canHit: boolean): HitResult | null {
    const d = Math.hypot(ball.x - this.x, ball.z - this.z);
    if (canHit && !ball.held && d <= PLAYER.diveReach && ball.y > 0.03 && ball.y < PLAYER.diveTop) {
      this.startSwing('lob', anim.side, ball.y);
      this.stats.shots++;
      return { kind: 'lob', quality: PLAYER.diveQuality };
    }
    if (this.dive!.t >= PLAYER.diveHitTime) this.startSwing('lob', anim.side, 0.5);
    return null;
  }
}

/** Body yaw that squares the player up to the wall their shot is aimed at. */
export function activeWallYaw(anim: ShotAnim): number {
  // A boast is played into the near side wall; everything else at the front wall.
  // During preparation, turn for the shot that's shown (a disguised boast stays square).
  const kind = anim.phase === 'prep' ? (anim.shown ?? anim.kind) : anim.kind;
  return kind === 'boast' ? anim.side * 0.45 : 0;
}

/** Push overlapping players apart (obstruction itself is judged in interference.ts). */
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
