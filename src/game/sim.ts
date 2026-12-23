import type { SeededRng } from '../engine/math';
import { GIVE_UP, KNOCK_TIME, allReady, handOf, handleBall, newBetween, shaken, steerBetween, type Between, type Handling, type Spot, type V3 } from './between';
import { Ball, physicsFor, type BallEvent } from './ball';
import type { BallType } from './ballTypes';
import { NO_INTENT, type PlayerIntent } from './controls';
import { COURT, T_RADIUS, distToT, inServiceBox } from './court';
import { INTERFERENCE, decide, forecast, isBlocked } from './interference';
import type { CpuWorld, RallyState } from './cpu';
import { Match, type PointOutcome } from './match';
import { PLAYER, Player, separatePlayers, type HitResult } from './player';
import { mix, reactions } from './reactions';
import { Referee, type RallyResult } from './referee';
import { BOUNCE_AFTER, GATHER, SERVE_SHUFFLE, SERVE_WALK, TOSS_END, bounceAt, bounceTouch, mistiming, serveError, servePressure, strayed, strikeTime, tossHeight } from './serve';
import type { Zone } from './timing';
import { chooseServe, perturb, shotSpec, solveShot, type ServeKind, type ShotKind, type ShotSpec } from './shots';

/** Practice: from one ball ending to the next being due (s). */
const POINT_PAUSE = 1.7;
/** After the last point: long enough to celebrate and shake hands. */
const MATCH_PAUSE = 3.5;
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
  /** The ball handled outside a rally: bounced before a serve (floor, then strings), picked up, thrown over, caught. */
  | { type: 'handle'; what: 'bounce' | 'tap' | Handling; player: number }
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
  /** Seconds waiting to serve with the ball in the hand, then bouncing it (null = not bouncing). */
  private serveT = 0;
  bounce: number | null = null;
  /** The ball on its way back into the server's hand, and the serve to throw it up for once it's there. */
  private gather: { t: number; from: V3; kind: ServeKind | null } | null = null;
  /** After a point: fetching the ball and getting ready for the next. */
  between: Between | null = null;
  /** Shots in this rally, the serve included. */
  private rallyShots = 0;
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
      toss: this.toss ?? (this.gather ? 0 : null),
      opponent: this.players[1 - forPlayer],
    };
  }

  /** Seconds since the point ended (0 during a rally or serve). */
  get sincePoint(): number {
    return this.state === 'point' && this.between ? this.between.t : 0;
  }

  /** Practice with a partner: they have the ball and everyone's in place, so they can start another. */
  get partnerReady(): boolean {
    return this.partner && this.state === 'point' && this.between !== null && this.between.ready;
  }

  /** Where everyone goes between points: to serve and receive, or side by side in a knock-about. */
  private marks(): [Spot, Spot] {
    if (!this.partner) return this.servePositions();
    const z = COURT.shortLineZ + 0.9;
    return [{ x: COURT.width / 2 - 1.2, z }, { x: COURT.width / 2 + 1.2, z }];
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
      const pace = (this.toss === null && !this.gather ? SERVE_WALK : SERVE_SHUFFLE) / (PLAYER.maxSpeed * this.players[server].speedMul);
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
      this.waitToServe(dt, srv, out);
      this.holdBall();
      if (this.toss === null) {
        // Throw it up. This tap picks the serve; the next one only times it.
        if (this.gather) {
          if (tapped) this.gather.kind = kind;
        } else if (tapped && this.bounce !== null) this.gatherBall(kind);
        else if (tapped) out.push(this.throwUp(kind));
      } else if (tapped && Math.hypot(this.ball.x - srv.x, this.ball.z - srv.z) <= srv.reach()) {
        const legal = inServiceBox(srv.x, srv.z, this.match.box[server] === 'R');
        out.push(this.serve(this.tossKind, this.toss));
        if (!legal) out.push(this.endRally(this.referee.footFault(server), { surface: 'floor', out: false, x: srv.x, y: 0, z: srv.z, speed: 0 }));
      }
      else if (this.toss >= TOSS_END) {
        this.toss = null;
        srv.anim = null;
        this.gatherBall(null);
        this.holdBall();
        out.push({ type: 'toss', player: server, dropped: true });
      }
    } else if (this.state === 'point' && this.between) {
      this.betweenPoints(dt, intents, out);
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
      const b = this.between;
      if (b && this.matchOver) {
        // Don't cut off the handshake, or the knock after it.
        if (!shaken(b) && b.t < GIVE_UP + 1) this.stateTimer = Math.max(this.stateTimer, KNOCK_TIME);
      } else if (b && !this.practice) {
        if (b.ready || b.t > GIVE_UP) {
          if (b.ready) this.beginServe([this.ball.x, this.ball.y, this.ball.z]);
          else this.setupServe();
          out.push({ type: 'serveReady' });
        }
      }
    }
    return out;
  }

  /** After a point: the players see to themselves (their controls do nothing) until the ball's with whoever starts the next. */
  private betweenPoints(dt: number, intents: [PlayerIntent, PlayerIntent], out: SimEvent[]): void {
    const b = this.between!;
    const [p0, p1] = this.players;
    if (this.partnerReady) {
      // A knock-about: you can move again while your partner gets ready to feed.
      p0.relaxed = p1.relaxed = false;
      p0.move(dt, intents[0]);
      p1.move(dt, NO_INTENT);
    } else {
      const moves = steerBetween(b, this.ball, this.players, this.marks(), this.matchOver, dt);
      p0.move(dt, moves[0]);
      p1.move(dt, moves[1]);
    }
    separatePlayers(p0, p1);
    const did = handleBall(b, this.ball, this.players, this.matchOver, dt);
    if (did) out.push({ type: 'handle', ...did });
    b.ready ||= !this.matchOver && allReady(b, this.players, this.marks());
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
    // Straight from the partner's hand, if they have it.
    if (this.between && b.held) b.set(b.x, b.y, b.z);
    else b.set(x, 0.9, z);
    b.held = false;
    this.between = null;
    for (const p of this.players) {
      p.relaxed = false;
      p.handAt = null;
    }
    const v = solveShot(b, perturb(spec, errMul, this.rng), b.phys, this.ballType.speed);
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
    this.between = null;
    this.state = 'point';
    // "Never" (finite, so snapshots survive JSON).
    this.stateTimer = 1e9;
  }

  /** Practice with a partner: they start with the ball in their hand. */
  partnerHasBall(): void {
    this.noBall();
    this.between = { ...newBetween(1), phase: 'carry', holder: 1 };
    this.ball.set(...handOf(this.players[1]));
  }

  /** Put both players on their marks with the ball in the server's hand: the start of a match. */
  private setupServe(): void {
    const spots = this.servePositions();
    this.players.forEach((p, i) => p.place(spots[i].x, spots[i].z));
    this.beginServe(null);
  }

  /** The next serve, with everyone where they are. `from`: where the ball is in the server's hand. */
  private beginServe(from: V3 | null): void {
    for (const p of this.players) p.newRally();
    this.between = null;
    this.rallyShots = 0;
    this.serveT = 0;
    this.bounce = null;
    this.gather = from && { t: 0, from, kind: null };
    this.referee.reset();
    this.ball.held = true;
    this.toss = null;
    this.thrownFrom = null;
    // To begin with, on the side nearer the middle of the court.
    this.serveSide = this.match.box[this.match.server] === 'R' ? -1 : 1;
    this.serveLean = this.serveSide;
    this.holdBall();
    this.state = 'serve';
    this.lastStriker = -1;
  }

  /** The ball back into the server's hand from wherever it is, then up for this serve (null = just hold it). */
  private gatherBall(kind: ServeKind | null): void {
    this.gather = { t: 0, from: [this.ball.x, this.ball.y, this.ball.z], kind };
    this.bounce = null;
    this.serveT = 0;
    this.thrownFrom = null;
    const srv = this.players[this.match.server];
    srv.stringsAt = null;
    srv.endAct();
  }

  private throwUp(kind: ServeKind): SimEvent {
    const srv = this.players[this.match.server];
    this.toss = 0;
    this.tossKind = kind;
    this.thrownFrom = { x: srv.x, z: srv.z };
    srv.anim = { kind, shown: kind, side: this.serveSide, phase: 'prep', t: 0, contactY: 1 };
    return { type: 'toss', player: srv.id, dropped: false };
  }

  /** Before the throw: get the ball in hand, hold it a moment, then bounce it. */
  private waitToServe(dt: number, srv: Player, out: SimEvent[]): void {
    if (this.toss !== null) return;
    if (this.gather) {
      this.gather.t += dt;
      if (this.gather.t < GATHER) return;
      const { kind } = this.gather;
      this.gather = null;
      if (kind) out.push(this.throwUp(kind));
    } else if (this.bounce === null) {
      this.serveT += dt;
      if (this.serveT < BOUNCE_AFTER) return;
      this.bounce = 0;
      srv.startAct('bounce');
    } else {
      const was = this.bounce;
      this.bounce += dt;
      const what = bounceTouch(was, this.bounce);
      if (what) out.push({ type: 'handle', what, player: srv.id });
    }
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

  /** The ball in the server's hand, bouncing in front of them, or in the air after the throw (drifting out to where the racket meets it). */
  private holdBall(): void {
    if (this.toss === null) this.thrownFrom = null;
    const srv = this.players[this.match.server];
    const p = this.thrownFrom ?? this.players[this.match.server];
    const t = this.toss ?? 0;
    const k = Math.min(1, t / strikeTime('hardServe'));
    const want = p.x + this.serveLean * (0.3 + 0.2 * k);
    const x = Math.max(WALL_ROOM, Math.min(COURT.width - WALL_ROOM, want));
    // Tight to a wall, or changing sides, it's held further in front instead.
    const infront = Math.max(0, 0.3 + 0.2 * k - Math.abs(x - p.x));
    const z = p.z - 0.25 - 0.2 * k - 0.4 * infront;
    if (this.bounce !== null) {
      // A bit further out than it's held, clear of the feet.
      const out = Math.min(1, this.bounce / 0.35);
      const bx = Math.max(WALL_ROOM, Math.min(COURT.width - WALL_ROOM, x + this.serveLean * 0.14 * out));
      const { y, strings } = bounceAt(this.bounce);
      this.ball.set(bx, y, z - 0.12 * out);
      srv.stringsAt = [bx, strings, z - 0.12 * out];
      srv.handAt = null;
      return;
    }
    const g = this.gather;
    if (g) {
      const u = Math.min(1, g.t / GATHER);
      const e = u * u * (3 - 2 * u);
      this.ball.set(g.from[0] + (x - g.from[0]) * e, g.from[1] + (tossHeight(0) - g.from[1]) * e, g.from[2] + (z - g.from[2]) * e);
    } else this.ball.set(x, tossHeight(t), z);
    // The hand goes up with it, then lets go.
    srv.handAt = t < 0.1 ? [this.ball.x, this.ball.y, this.ball.z] : null;
  }

  private serve(kind: ServeKind, t: number): SimEvent {
    const p = this.players[this.match.server];
    const b = this.ball;
    const miss = mistiming(kind, t, p.assist);
    const shown = p.anim?.shown;
    this.toss = null;
    b.held = false;
    p.handAt = null;
    this.rallyShots = 1;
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
    this.rallyShots++;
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
    const v = solveShot(b, perturb(spec, errMul, this.rng), b.phys, this.ballType.speed * pace);
    b.set(b.x, b.y, b.z, v.vx, v.vy, v.vz);
  }

  private endRally(result: RallyResult, at: BallEvent): SimEvent {
    const saved = !result.replay && !this.practice && this.match.gameBall(result.loser);
    const outcome = result.replay || this.practice ? { gameWon: false, matchWon: false } : this.match.pointWon(result.winner);
    this.matchOver = outcome.matchWon;
    this.state = 'point';
    this.blockT = 0;
    this.stateTimer = this.matchOver ? MATCH_PAUSE : POINT_PAUSE;
    this.between = this.practice && !this.partner ? null : newBetween(this.practice ? 1 : this.match.server);
    for (const p of this.players) {
      p.recovering = false;
      p.readyTimer = 0;
      p.readyReach = false;
      if (p.isPreparing()) p.anim = null;
    }
    if (!this.practice) {
      const { scores, games } = this.match;
      const roll = (p: number) => mix(p, ...scores, ...games, this.rallyShots, result.call.length);
      const how = reactions({ ...result, ...outcome, shots: this.rallyShots, saved }, [roll(0), roll(1)]);
      this.players.forEach((p, i) => how[i] && p.startAct(how[i]));
    }
    return { type: 'rallyEnd', result, outcome, at };
  }
}
