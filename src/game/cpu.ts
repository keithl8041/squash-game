import type { Ball, BallEvent } from './ball';
import type { CpuSkill } from './ballTypes';
import type { PlayerIntent } from './controls';
import { COURT, T_POS } from './court';
import { forecast } from './interference';
import type { CpuStyle } from './ladder';
import { PLAYER, type Player, type ShotAnim } from './player';
import type { Referee } from './referee';
import { bouncesFor } from './habits';
import { BOUNCE_AFTER, TOSS_END, nthBounce, strikeTime } from './serve';
import { intentForServe, intentForShot, shotSpec, type RallyShot, type ServeKind, type ShotKind } from './shots';
import { clamp, gaussian, lerp, weightedPick, type Rng } from '../engine/math';

export type RallyState = 'serve' | 'rally' | 'point';

export interface CpuWorld {
  ball: Ball;
  referee: Referee;
  state: RallyState;
  serverId: number;
  /** Seconds since the server threw the ball up, or null while it's in their hand (0 while it's being gathered to throw). */
  toss: number | null;
  opponent: Player;
  /** King of the Court, where a ball in the waiting quarter is out: would this shot from here go in there? */
  intoPen?: (kind: RallyShot) => boolean;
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
export function predictStand(ball: Ball, ref: Referee, self: Player, delay: number): { x: number; z: number; t: number } {
  const b = ball.copy();
  const events: BallEvent[] = [];
  let front = ref.phase === 'live';
  let bounces = ref.floorBounces;
  const vmax = PLAYER.maxSpeed * self.speedMul;
  let fallback: { x: number; z: number; t: number } | null = null;
  /** The first ball we could reach flat out. */
  let rushed: { x: number; z: number; t: number } | null = null;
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
    const t = i * PREDICT_DT;
    const run = Math.hypot(s.x - self.x, s.z - self.z) / vmax;
    fallback = { ...s, t };
    if (delay + run + 0.12 <= t) rushed ??= fallback;
    // Better a ball we can get to in our stride.
    if (delay + run / STRIDE_PACE + 0.12 <= t) return fallback;
  }
  return rushed ?? fallback ?? { ...HOME, t: 0 };
}

export function chooseCpuShot(self: Player, opp: Player, ball: Ball, skill: CpuSkill, rng: Rng, style: CpuStyle = {}, intoPen?: (kind: RallyShot) => boolean): RallyShot {
  const deep = ball.z > 6.3;
  const front = ball.z < 4;
  const w: Record<RallyShot, number> = deep
    ? { drive: 45, crossDrive: 25, kill: 2, crossKill: 1, boast: 14, drop: 6, crossDrop: 2, lob: 3, crossLob: 5 }
    : front
      ? { drive: 22, crossDrive: 14, kill: 8, crossKill: 5, boast: 2, drop: 24, crossDrop: 16, lob: 6, crossLob: 16 }
      : { drive: 30, crossDrive: 22, kill: 16, crossKill: 8, boast: 10, drop: 20, crossDrop: 10, lob: 3, crossLob: 5 };
  const s = skill.shotSense;
  // Kills are for sharp players, on a ball that sits up.
  const kill = s * s * (ball.y < 0.5 ? 0.2 : 1);
  w.kill *= kill;
  w.crossKill *= kill;
  if (opp.z > 6.5) {
    w.drop *= 1 + 2 * s;
    w.crossDrop *= 1 + 1.5 * s;
    w.boast *= 1 + s;
    w.kill *= 1 + s;
    w.crossKill *= 1 + s;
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
  for (const [k, m] of Object.entries(style.shots ?? {}) as [RallyShot, number][]) w[k] *= m;
  if (intoPen) {
    const safe = (Object.keys(w) as RallyShot[]).filter((k) => !intoPen(k));
    if (safe.length) for (const k of Object.keys(w) as RallyShot[]) if (!safe.includes(k)) w[k] = 0;
  }
  return weightedPick(w, rng);
}

/** Easy CPUs mostly lob-serve; sharper ones mix in hard and corner serves. */
export function chooseCpuServe(skill: CpuSkill, rng: Rng, style: CpuStyle = {}): ServeKind {
  const w: Record<ServeKind, number> = { lobServe: 1, hardServe: 0.2 + skill.read * 0.8, cornerServe: 0.15 + skill.read * 0.85 };
  for (const [k, m] of Object.entries(style.serves ?? {}) as [ServeKind, number][]) w[k] *= m;
  return weightedPick(w, rng);
}

/** Serve timing error (s, s.d.): the best there is, and what each unit of aim error adds. */
const SERVE_SLIP = [0.014, 0.014] as const;

/** Pace, as a share of top speed: the run a CPU likes to plan on, its slowest, and going back to the T. */
const STRIDE_PACE = 0.88;
const MIN_PACE = 0.45;
const RECOVER_PACE = 0.88;
/** It aims to be there this long before the ball (s). */
const ARRIVE_EARLY = 0.3;
/** A new guess at where to stand must differ by this much to be worth changing course for (m). */
const REPLAN_AT = 0.22;

/** Lead time: the CPU commits its shot this long before the ball arrives, so it telegraphs. */
const PRESS_LEAD = 0.28;

/** Where a shot of this kind is headed, as a spot to drift toward before it's struck. */
function anticipate(kind: ShotKind, opp: Player): { x: number; z: number } {
  const spec = shotSpec(kind, opp.x, opp.z);
  if (spec.kind === 'boast') return { x: lerp(HOME.x, spec.tx, 0.5), z: lerp(HOME.z, 1.8, 0.45) };
  if (spec.kind === 'side') return { x: spec.wall === 'left' ? 1.2 : COURT.width - 1.2, z: 7.6 };
  const deep = spec.zLand > COURT.shortLineZ;
  return {
    x: clamp(lerp(HOME.x, spec.xLand, 0.4), PLAYER.radius, COURT.width - PLAYER.radius),
    z: lerp(HOME.z, spec.zLand + (deep ? 0.6 : 0.9), 0.45),
  };
}

/** Seconds until the ball passes closest to us, and how close it gets (ground plane). */
function approach(ball: Ball, me: Player): { t: number; dist: number } {
  const rx = ball.x - me.x;
  const rz = ball.z - me.z;
  const v2 = ball.vx * ball.vx + ball.vz * ball.vz;
  const t = v2 > 1e-6 ? -(rx * ball.vx + rz * ball.vz) / v2 : 0;
  if (t <= 0) return { t: 0, dist: Math.hypot(rx, rz) };
  return { t, dist: Math.hypot(rx + ball.vx * t, rz + ball.vz * t) };
}

/** Drives a Player with the same PlayerIntent a human produces. */
export class CpuController {
  private react = 0;
  private replan = 0;
  /** Where they wait for the next one: the T, or their own side in a warm-up. */
  home = HOME;
  private target = { ...HOME };
  /** Time left until the ball gets to the target (s). */
  private due = 0;
  /** Stepping out of the opponent's way. */
  private clearing = false;
  private serveDelay = 1;
  /** The serve we've thrown the ball up for, and when we'll hit it (s after the throw). */
  private serving: { kind: ServeKind; at: number } | null = null;
  private pressDelay = -1;
  private diveTried = false;
  /** This shot's misjudgement of where to stand. */
  private bias = { x: 0, z: 0 };
  /** The opponent preparation we've already tried to read, and where it told us to go. */
  private readOf: ShotAnim | null = null;
  private readTarget: { x: number; z: number } | null = null;
  /** A disguised drop in progress: the real shot's direction, played by switching buttons late. */
  private fake: { dir: { mx: number; mz: number } } | null = null;
  /** Where the opponent will play the ball (refreshed now and then), to keep out of their way. */
  private oppBall: { x: number; z: number } | null = null;
  private oppBallT = 0;

  constructor(
    private self: Player,
    private skill: CpuSkill,
    private rng: Rng,
    private style: CpuStyle = {},
  ) {
    self.speedMul = skill.speed;
  }

  onRallyStart(): void {
    this.react = 0;
    this.replan = 0;
    this.pressDelay = -1;
    this.diveTried = false;
    this.readOf = null;
    this.readTarget = null;
    this.oppBall = null;
    this.fake = null;
    this.serving = null;
    // Bounce it about as often as they usually do, then serve.
    this.serveDelay = BOUNCE_AFTER + nthBounce(bouncesFor(this.self, this.rng())) + 0.2;
  }

  /** `back`: it's coming back to whoever hit it (warming up). */
  onStrike(byId: number, back = false): void {
    this.pressDelay = -1;
    this.fake = null;
    this.oppBallT = 0;
    this.diveTried = false;
    if ((byId !== this.self.id) !== back) {
      // Reading the backswing means we're already moving: react faster.
      const readMul = this.readTarget ? 0.45 : 1;
      this.react = this.skill.reaction * readMul * (0.8 + 0.4 * this.rng());
      const e = this.skill.posError ?? 0;
      this.bias = { x: gaussian(this.rng) * e, z: gaussian(this.rng) * e * 1.6 };
      this.replan = 0;
    }
    this.readTarget = null;
  }

  think(dt: number, w: CpuWorld): PlayerIntent {
    const intent: PlayerIntent = { mx: 0, mz: 0, hard: false, soft: false };
    const me = this.self;

    if (w.state === 'serve') {
      if (w.serverId === me.id) {
        this.serveDelay -= dt;
        if (this.serveDelay > 0) return intent;
        const tap = (kind: ServeKind) => {
          const s = intentForServe(kind);
          intent[s.button] = true;
          intent.mx = s.mx;
          intent.mz = s.mz;
        };
        if (w.toss === null) {
          // Throw it up, with a serve in mind; weaker players' timing is looser.
          const kind = chooseCpuServe(this.skill, this.rng, this.style);
          const slip = SERVE_SLIP[0] + SERVE_SLIP[1] * this.skill.aimError;
          this.serving = { kind, at: Math.min(TOSS_END - 0.03, strikeTime(kind) + gaussian(this.rng) * slip) };
          tap(kind);
        } else if (this.serving && w.toss >= this.serving.at) {
          tap(this.serving.kind);
          this.serving = null;
        }
      }
      return intent;
    }

    // Between points the sim walks everyone about (between.ts).
    if (w.state === 'point') return intent;

    if (w.state === 'rally' && w.referee.awaiting(me.id)) {
      if (this.react > 0) {
        this.react -= dt;
        this.steer(intent, this.target.x, this.target.z);
        return intent;
      }
      this.replan -= dt;
      this.due -= dt;
      if (this.replan <= 0) {
        const stand = predictStand(w.ball, w.referee, me, 0);
        const k = clamp(Math.hypot(w.ball.x - me.x, w.ball.z - me.z) / 3, 0, 1);
        const x = clamp(stand.x + this.bias.x * k, PLAYER.radius, COURT.width - PLAYER.radius);
        const z = clamp(stand.z + this.bias.z * k, 0.4, COURT.length - PLAYER.radius);
        // Stick with the plan unless it's really changed: no twitching after every new guess.
        if (this.target === this.home || Math.hypot(x - this.target.x, z - this.target.z) > REPLAN_AT) this.target = { x, z };
        this.due = stand.t;
        this.replan = 0.1;
      }

      const ball = w.ball;
      const a = approach(ball, me);
      // Ball about to slip past out of reach: sometimes throw in a dive.
      const diveable = !me.anim && !me.dive && w.referee.canHit(me.id) && ball.y < 1.0 && a.t > 0.05 && a.t <= 0.3 && a.dist > me.reach() && a.dist < PLAYER.diveReach - 0.15;
      if (diveable && !this.diveTried) {
        this.diveTried = true;
        if (this.rng() < this.skill.read * 0.6) {
          intent.hard = intent.soft = true;
          this.steer(intent, ball.x + ball.vx * a.t, ball.z + ball.vz * a.t);
          return intent;
        }
      }
      if (this.fake) {
        if (me.anim?.phase !== 'prep') this.fake = null;
        else {
          // Hold the drive preparation, then switch to the drop as the ball arrives.
          if (a.dist <= PLAYER.sweetMax && a.t <= 0.04) {
            intent.soft = true;
            intent.shotDir = this.fake.dir;
            intent.hold = { hard: true, soft: true };
            this.fake = null;
          } else intent.hold = { hard: true, soft: false };
          this.steer(intent, this.target.x, this.target.z);
          return intent;
        }
      }
      const arriving = a.dist < PLAYER.sweetMax && a.t <= (this.skill.pressLead ?? PRESS_LEAD);
      const canPress = !me.anim && w.referee.canHit(me.id) && ball.y < PLAYER.reachTop && arriving;
      if (canPress && this.pressDelay < 0) this.pressDelay = this.rng() * this.skill.pressJitter;
      if (canPress && this.pressDelay >= 0) {
        this.pressDelay -= dt;
        if (this.pressDelay < 0) {
          const kind = chooseCpuShot(me, w.opponent, ball, this.skill, this.rng, this.style, w.intoPen);
          const s = intentForShot(kind, me.x);
          if ((kind === 'drop' || kind === 'crossDrop') && this.rng() < (this.skill.disguise ?? 0)) {
            // Disguise: show the matching drive, then switch to the drop late.
            const show = intentForShot(kind === 'drop' ? 'drive' : 'crossDrive', me.x);
            intent.hard = true;
            intent.shotDir = { mx: show.mx, mz: show.mz };
            intent.hold = { hard: true, soft: false };
            this.fake = { dir: { mx: s.mx, mz: s.mz } };
          } else {
            intent[s.button] = true;
            intent.shotDir = { mx: s.mx, mz: s.mz };
          }
          this.steer(intent, this.target.x, this.target.z);
          return intent;
        }
      }
      // Run to arrive in good time, not flat out to stand and wait.
      const far = Math.hypot(this.target.x - me.x, this.target.z - me.z);
      const pace = far / Math.max(0.05, this.due - ARRIVE_EARLY) / (PLAYER.maxSpeed * me.speedMul);
      this.steer(intent, this.target.x, this.target.z, clamp(pace, MIN_PACE, 1));
      return intent;
    }

    // Opponent to play: read their backswing (skill permitting), else hold the T.
    const opp = w.opponent;
    // (Timing control: the backswing looks the same for every shot, so there's nothing to read.)
    if (w.state === 'rally' && !opp.timed && opp.anim?.phase === 'prep' && opp.anim !== this.readOf) {
      this.readOf = opp.anim;
      // Read what the preparation shows; a disguised shot fools us.
      this.readTarget = this.rng() < this.skill.read ? anticipate(opp.anim.shown ?? opp.anim.kind, opp) : null;
    }
    let goal = this.readTarget ?? this.home;
    if (w.state === 'rally' && w.referee.awaiting(opp.id)) goal = this.clear(dt, w, goal);
    this.target = goal;
    // Reading a shot or getting out of the way is urgent; gliding back to the T isn't.
    this.steer(intent, goal.x, goal.z, goal === this.home ? RECOVER_PACE : 1);
    return intent;
  }

  /**
   * Clearing: after hitting, keep out of the opponent's way to the ball and
   * out of the line of their shot to the front wall, then go to the T.
   */
  private clear(dt: number, w: CpuWorld, goal: { x: number; z: number }): { x: number; z: number } {
    const me = this.self;
    const opp = w.opponent;
    this.oppBallT -= dt;
    if (this.oppBallT <= 0) {
      this.oppBall = forecast(w.ball, w.referee, opp);
      this.oppBallT = 0.15;
    }
    const b = this.oppBall;
    if (!b) return goal;
    // Once clearing, clear properly: a little further, so it doesn't stop and start.
    const room = PLAYER.radius * 2 + (this.clearing ? 0.65 : 0.45);
    // Their path: opponent -> ball. Their shot: ball -> front wall (straight ahead).
    const path = segDist(me.x, me.z, opp.x, opp.z, b.x, b.z);
    const lane = me.z < b.z ? Math.abs(me.x - b.x) : Infinity;
    this.clearing = path < room || lane < room;
    if (!this.clearing) return goal;
    // Step out sideways, away from the ball's line, toward the goal's side if possible.
    const away = me.x === b.x ? (goal.x >= me.x ? 1 : -1) : Math.sign(me.x - b.x);
    const x = clamp(b.x + away * (room + 0.3), PLAYER.radius, COURT.width - PLAYER.radius);
    const fallback = clamp(b.x - away * (room + 0.3), PLAYER.radius, COURT.width - PLAYER.radius);
    const cx = Math.abs(x - b.x) >= room ? x : fallback;
    return { x: cx, z: clamp(lerp(me.z, goal.z, 0.5), 0.4, COURT.length - PLAYER.radius) };
  }

  private steer(intent: PlayerIntent, tx: number, tz: number, pace = 1): void {
    const dx = tx - this.self.x;
    const dz = tz - this.self.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return;
    const k = Math.min(pace, dist / 0.7) / dist;
    intent.mx = dx * k;
    intent.mz = dz * k;
  }
}

/** Distance from point p to the segment a-b. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-6 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
