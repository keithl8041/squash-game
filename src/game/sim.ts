import type { SeededRng } from '../engine/math';
import { Ball, physicsFor, type BallEvent } from './ball';
import type { BallType } from './ballTypes';
import { NO_INTENT, type PlayerIntent } from './controls';
import { COURT, T_RADIUS, distToT, inServiceBox } from './court';
import { INTERFERENCE, decide, forecast, isBlocked } from './interference';
import type { CpuWorld, RallyState } from './cpu';
import { Match, type PointOutcome } from './match';
import { PLAYER, Player, separatePlayers, type HitResult } from './player';
import { Referee, type RallyResult } from './referee';
import { SERVE_SHUFFLE, SERVE_WALK, TOSS_END, mistiming, serveError, servePressure, strayed, strikeTime, tossHeight } from './serve';
import type { Zone } from './timing';
import { chooseServe, perturb, shotSpec, solveShot, type ServeKind, type ShotKind, type ShotSpec } from './shots';

const POINT_PAUSE = 1.7;
const GAME_PAUSE_EXTRA = 0.8;
const RECOVERED_DIST = 0.6;
/** Serving: step this far (m) past the middle of the box and the ball changes to that side of you. */
const SERVE_SWITCH = 0.12;
/** ...taking about this long (s) to cross in front of you. */
const SERVE_SWITCH_TIME = 0.2;
/** Serving beside a wall, the ball stays this far off it. */
const WALL_ROOM = 0.14;
/** A volley (struck before the bounce) comes off quicker, but with more aim error. */
export const VOLLEY_PACE = 1.08;
export const VOLLEY_ERROR = 1.3;
/** Most a serve's pressure can raise the return's aim error to. */
const RUSHED_MAX = 9;
/** Seconds of rally play for a cold ball to warm up fully. */
export const WARM_UP_TIME = 45;

export type SimEvent =
  | { type: 'strike'; player: number; kind: ShotKind; quality: number; speed: number; x: number; y: number; z: number; volley: boolean; /** Timing control: when it was met. */ zone?: Zone; /** Serves: how mistimed (0 = perfect, negative = early, positive = late). */ miss?: number; /** Serves: when it was struck (s after the throw). */ tossT?: number }
  /** The server threw the ball up, or let it drop (they throw it again). */
  | { type: 'toss'; player: number; dropped: boolean }
  /** Timing control: swung too early or too late, and missed. */
  | { type: 'mistime'; player: number; early: boolean }
  | { type: 'ball'; e: BallEvent }
  | { type: 'rallyEnd'; result: RallyResult; outcome: PointOutcome; at: BallEvent }
  | { type: 'serveReady' };

/**
 * The whole match simulation: no DOM, no rendering, deterministic given the
 * seeded RNG and the per-step intents. Presentation reads its state and
 * reacts to the events returned from `step`.
 */
export class MatchSim {
  readonly ball: Ball;
  readonly players: [Player, Player];
  readonly referee = new Referee();
  readonly match: Match;
  state: RallyState = 'serve';
  stateTimer = 0;
  matchOver = false;
  /** Player who last struck the ball, or -1. */
  lastStriker = -1;
  /** Serving: seconds since the ball was thrown up, or null while it's in the hand. */
  toss: number | null = null;
  /** The serve picked with the throw. */
  tossKind: ServeKind = 'lobServe';
  /** What the serve does to the return's aim error; 1 once it's been returned. */
  pressure = 1;
  /** Where the server stood when they threw it: the ball stays there if they move. */
  thrownFrom: { x: number; z: number } | null = null;
  /** The side the server holds the ball: 1 = right, -1 = left. Follows where they stand in the box, so it sets forehand or backhand. */
  serveSide: 1 | -1 = 1;
  /** Eases to `serveSide`: where the ball actually is between the two. */
  serveLean = 1;
  /** 0 = cold ball .. 1 = warm. Rises with time in rallies. */
  warmth = 0;
  /** How long the striker has been held up by the opponent. */
  private blockT = 0;
  /**
   * Practice (drills): no scoring or serving, and player 2 is an unseen
   * feeder who never moves, blocks or hits. Balls come from `feed`.
   */
  practice = false;
  /** Practice with someone real: player 2 moves and hits, so the two can't stand in the same spot. */
  partner = false;
  /** Events raised between steps (a feed), handed out by the next `step`. */
  private queued: SimEvent[] = [];

  constructor(
    readonly ballType: BallType,
    names: [string, string],
    colors: readonly [string, string],
    /** Per-player multiplier on aim error (CPU skill). */
    private aimErrorMul: [number, number],
    readonly rng: SeededRng,
    match: Match = new Match(),
  ) {
    this.match = match;
    this.ball = new Ball(physicsFor(ballType));
    this.applyWarmth();
    this.players = [new Player(0, names[0], colors[0]), new Player(1, names[1], colors[1])];
    for (const p of this.players) p.assist = ballType.assist;
    this.setupServe();
  }

  world(forPlayer: number): CpuWorld {
    return {
      ball: this.ball,
      referee: this.referee,
      state: this.state,
      serverId: this.match.server,
      toss: this.toss,
      opponent: this.players[1 - forPlayer],
      // Between points: where to stand for the next serve (none once the match is over).
      next: this.practice || this.state !== 'point' ? undefined : this.matchOver ? null : this.servePositions()[forPlayer],
    };
  }

  /** Where each player stands for the next serve: the server in their box, the receiver back in the other quarter. */
  servePositions(): [{ x: number; z: number }, { x: number; z: number }] {
    const s = this.match.server;
    const W = COURT.width;
    const right = this.match.box[s] === 'R';
    const server = { x: right ? W - 0.8 : 0.8, z: COURT.shortLineZ + 0.8 };
    const receiver = { x: right ? 1.7 : W - 1.7, z: 7.7 };
    return s === 0 ? [server, receiver] : [receiver, server];
  }

  step(dt: number, intents: [PlayerIntent, PlayerIntent]): SimEvent[] {
    const out: SimEvent[] = this.queued.splice(0);
    const [p0, p1] = this.players;

    if (this.state === 'serve') {
      const server = this.match.server;
      const serveIntent = intents[server];
      const moves: [PlayerIntent, PlayerIntent] = [intents[0], intents[1]];
      const pace = (this.toss === null ? SERVE_WALK : SERVE_SHUFFLE) / (PLAYER.maxSpeed * this.players[server].speedMul);
      const push = Math.min(1, pace) / Math.max(1, Math.hypot(serveIntent.mx, serveIntent.mz));
      moves[server] = { ...NO_INTENT, mx: serveIntent.mx * push, mz: serveIntent.mz * push };
      p0.move(dt, moves[0]);
      p1.move(dt, moves[1]);
      separatePlayers(p0, p1);
      const srv = this.players[server];
      const tapped = serveIntent.hard || serveIntent.soft;
      const kind = chooseServe(serveIntent.hard ? 'hard' : 'soft', serveIntent.mz);
      if (this.toss !== null) this.toss += dt;
      this.chooseServeSide(dt);
      this.holdBall();
      if (this.toss === null) {
        if (tapped) {
          // Throw it up. This tap picks the serve; the next one only times it.
          this.toss = 0;
          this.tossKind = kind;
          this.thrownFrom = { x: srv.x, z: srv.z };
          srv.anim = { kind, shown: kind, side: this.serveSide, phase: 'prep', t: 0, contactY: 1 };
          out.push({ type: 'toss', player: server, dropped: false });
        }
      } else if (tapped && Math.hypot(this.ball.x - srv.x, this.ball.z - srv.z) <= srv.reach()) {
        const legal = inServiceBox(srv.x, srv.z, this.match.box[server] === 'R');
        out.push(this.serve(this.tossKind, this.toss));
        if (!legal) out.push(this.endRally(this.referee.footFault(server), { surface: 'floor', out: false, x: srv.x, y: 0, z: srv.z, speed: 0 }));
      }
      else if (this.toss >= TOSS_END) {
        this.toss = null;
        srv.anim = null;
        this.holdBall();
        out.push({ type: 'toss', player: server, dropped: true });
      }
    } else {
      p0.move(dt, intents[0]);
      p1.move(dt, intents[1]);
      if (!this.practice || this.partner) separatePlayers(p0, p1);
      for (const p of this.players) {
        const live = this.state === 'rally' && this.referee.canHit(p.id);
        p.assistToward(this.ball, live, dt);
        const hit = p.hitCheck(intents[p.id], this.ball, live, this.referee);
        if (hit) out.push(this.strike(p, hit));
        if (p.mistimed) {
          out.push({ type: 'mistime', player: p.id, early: p.mistimed === 'early' });
          p.mistimed = null;
        }
      }
      const blocked = this.practice ? null : this.checkInterference(dt, intents);
      if (blocked) out.push(blocked);
    }

    if (this.state === 'rally' && this.warmth < 1) {
      this.warmth = Math.min(1, this.warmth + dt / WARM_UP_TIME);
      this.applyWarmth();
    }

    const ballEvents: BallEvent[] = [];
    this.ball.step(dt, ballEvents);
    for (const e of ballEvents) {
      out.push({ type: 'ball', e });
      if (this.state !== 'rally') continue;
      const result = this.referee.onEvent(e);
      if (result) out.push(this.endRally(result, e));
    }

    for (const p of this.players) {
      if (p.recovering && distToT(p.x, p.z) < RECOVERED_DIST) p.recovering = false;
    }

    if (this.state === 'point') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0 && !this.matchOver && !this.practice) {
        this.setupServe();
        out.push({ type: 'serveReady' });
      }
    }
    return out;
  }

  /** A cold ball bounces lower; predictions share the ball's physics, so they follow along. */
  private applyWarmth(): void {
    this.ball.phys.floorRestitution = this.ballType.floorRestitution - this.ballType.cold * (1 - this.warmth);
  }

  /** Practice: start with a warm ball. */
  warmUp(): void {
    this.warmth = 1;
    this.applyWarmth();
  }

  /** The player due to hit is held up by the opponent: let, stroke or no let. */
  private checkInterference(dt: number, intents: [PlayerIntent, PlayerIntent]): SimEvent | null {
    if (this.state !== 'rally' || this.lastStriker < 0) {
      this.blockT = 0;
      return null;
    }
    const s = this.players[1 - this.lastStriker];
    const opp = this.players[this.lastStriker];
    const free = !this.referee.awaiting(s.id) || s.isDiving() || s.isSwinging()
      || Math.hypot(opp.x - s.x, opp.z - s.z) > INTERFERENCE.contact;
    const f = free ? null : forecast(this.ball, this.referee, s);
    if (!f || !isBlocked(s, opp, intents[s.id], f, dt)) {
      this.blockT = 0;
      return null;
    }
    this.blockT += dt;
    if (this.blockT < INTERFERENCE.holdTime) return null;
    this.blockT = 0;
    // The call is shown over the two players.
    const at: BallEvent = { surface: 'floor', out: false, x: (s.x + opp.x) / 2, y: 1.2, z: (s.z + opp.z) / 2, speed: 0 };
    return this.endRally(this.referee.interference(s.id, decide(f, opp)), at);
  }

  /** Practice: the feeder plays this shot from (x, z), to the player. Its strike event comes out of the next `step`. */
  feed(spec: ShotSpec, x: number, z: number, errMul = 0.3): void {
    const b = this.ball;
    b.held = false;
    b.set(x, 0.9, z);
    const v = solveShot(b, perturb(spec, errMul, this.rng), b.phys.gravity, this.ballType.speed);
    b.set(b.x, b.y, b.z, v.vx, v.vy, v.vz);
    this.referee.reset();
    this.referee.onStrike(1, false);
    this.lastStriker = 1;
    this.pressure = 1;
    this.state = 'rally';
    this.players[0].recovering = false;
    this.queued.push(this.strikeEvent(1, 'lob', 1));
  }

  /** Practice with no ball (ghosting): park it out of play. */
  noBall(): void {
    this.ball.held = true;
    this.ball.set(-10, 0, -10);
    this.referee.reset();
    this.state = 'point';
    // "Never" (finite, so snapshots survive JSON).
    this.stateTimer = 1e9;
  }

  private setupServe(): void {
    const spots = this.servePositions();
    this.players.forEach((p, i) => p.place(spots[i].x, spots[i].z));
    this.referee.reset();
    this.ball.held = true;
    this.toss = null;
    // To begin with, on the side nearer the middle of the court.
    this.serveSide = this.match.box[this.match.server] === 'R' ? -1 : 1;
    this.serveLean = this.serveSide;
    this.holdBall();
    this.state = 'serve';
    this.lastStriker = -1;
  }

  /** Before the throw, stepping left in the box moves the ball to the server's left, and right to their right. */
  private chooseServeSide(dt: number): void {
    const s = this.match.server;
    const middle = this.match.box[s] === 'R' ? COURT.width - COURT.boxSize / 2 : COURT.boxSize / 2;
    const off = this.players[s].x - middle;
    if (this.toss === null && Math.abs(off) > SERVE_SWITCH) this.serveSide = off > 0 ? 1 : -1;
    const step = (2 * dt) / SERVE_SWITCH_TIME;
    this.serveLean += Math.max(-step, Math.min(step, this.serveSide - this.serveLean));
  }

  /** The ball in the server's hand, or in the air after the throw (drifting out to where the racket meets it). */
  private holdBall(): void {
    if (this.toss === null) this.thrownFrom = null;
    const p = this.thrownFrom ?? this.players[this.match.server];
    const t = this.toss ?? 0;
    const k = Math.min(1, t / strikeTime('hardServe'));
    const want = p.x + this.serveLean * (0.3 + 0.2 * k);
    const x = Math.max(WALL_ROOM, Math.min(COURT.width - WALL_ROOM, want));
    // Tight to a wall, or changing sides, it's held further in front instead.
    const infront = Math.max(0, 0.3 + 0.2 * k - Math.abs(x - p.x));
    this.ball.set(x, tossHeight(t), p.z - 0.25 - 0.2 * k - 0.4 * infront);
  }

  private serve(kind: ServeKind, t: number): SimEvent {
    const p = this.players[this.match.server];
    const b = this.ball;
    const miss = mistiming(kind, t, p.assist);
    const shown = p.anim?.shown;
    this.toss = null;
    b.held = false;
    const at: [number, number, number] = [b.x, b.y, b.z];
    // CPU rally error is tuned high; serves are a set piece, so cap it.
    this.launchAt(strayed(kind, shotSpec(kind, b.x, b.z), miss), serveError(miss) * Math.min(this.aimErrorMul[p.id], 1.5));
    this.referee.onStrike(p.id, true, this.match.box[p.id] === 'R');
    p.startSwing(kind, this.serveSide, b.y, shown);
    p.anim!.at = at;
    p.recovering = true;
    this.lastStriker = p.id;
    this.pressure = servePressure(miss);
    this.state = 'rally';
    return { ...this.strikeEvent(p.id, kind, Math.max(0.3, 1 - 0.6 * Math.abs(miss))), miss, tossT: t } as SimEvent;
  }

  private strike(p: Player, hit: HitResult): SimEvent {
    const opp = this.players[1 - p.id];
    // Taken before it bounced: a volley.
    const volley = this.referee.phase === 'live' && this.referee.floorBounces === 0;
    const err = (0.45 + 1.6 * (1 - hit.quality)) * this.aimErrorMul[p.id] * (volley ? VOLLEY_ERROR : 1);
    // Rushed by a perfect serve: looser, but never so wild that a weak player can't get it back at all.
    const rushed = this.pressure > 1 ? Math.max(err, Math.min(err * this.pressure, RUSHED_MAX)) : err * this.pressure;
    this.pressure = 1;
    this.launch(hit.kind, rushed, volley ? VOLLEY_PACE : 1);
    this.referee.onStrike(p.id, false);

    // Back to the T: was the opponent on the T when we struck?
    opp.stats.chances++;
    if (distToT(opp.x, opp.z) <= T_RADIUS) {
      opp.stats.onT++;
      opp.grantReady();
    }
    p.readyReach = false;
    p.recovering = true;
    opp.recovering = false;
    this.lastStriker = p.id;
    const ev = this.strikeEvent(p.id, hit.kind, hit.quality, volley);
    return hit.zone ? ({ ...ev, zone: hit.zone } as SimEvent) : ev;
  }

  private strikeEvent(player: number, kind: ShotKind, quality: number, volley = false): SimEvent {
    const b = this.ball;
    return { type: 'strike', player, kind, quality, speed: b.speed(), x: b.x, y: b.y, z: b.z, volley };
  }

  private launch(kind: ShotKind, errMul: number, pace = 1): void {
    this.launchAt(shotSpec(kind, this.ball.x, this.ball.z), errMul, pace);
  }

  private launchAt(spec: ShotSpec, errMul: number, pace = 1): void {
    const b = this.ball;
    const v = solveShot(b, perturb(spec, errMul, this.rng), b.phys.gravity, this.ballType.speed * pace);
    b.set(b.x, b.y, b.z, v.vx, v.vy, v.vz);
  }

  private endRally(result: RallyResult, at: BallEvent): SimEvent {
    const outcome = result.replay || this.practice ? { gameWon: false, matchWon: false } : this.match.pointWon(result.winner);
    this.matchOver = outcome.matchWon;
    this.state = 'point';
    this.blockT = 0;
    this.stateTimer = POINT_PAUSE + (outcome.gameWon ? GAME_PAUSE_EXTRA : 0);
    for (const p of this.players) {
      p.recovering = false;
      if (p.isPreparing()) p.anim = null;
    }
    return { type: 'rallyEnd', result, outcome, at };
  }
}
