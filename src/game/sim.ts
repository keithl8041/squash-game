import type { SeededRng } from '../engine/math';
import { Ball, physicsFor, type BallEvent } from './ball';
import type { BallType } from './ballTypes';
import { NO_INTENT, type PlayerIntent } from './controls';
import { COURT, T_RADIUS, distToT } from './court';
import { INTERFERENCE, decide, forecast, isBlocked } from './interference';
import type { CpuWorld, RallyState } from './cpu';
import { Match, type PointOutcome } from './match';
import { Player, separatePlayers, type HitResult } from './player';
import { Referee, type RallyResult } from './referee';
import { chooseServe, perturb, shotSpec, solveShot, type ServeKind, type ShotKind, type ShotSpec } from './shots';

/** Serve preparation shown before the ball is struck (the receiver's read). */
const SERVE_PREP = 0.25;

const POINT_PAUSE = 1.7;
const GAME_PAUSE_EXTRA = 0.8;
const RECOVERED_DIST = 0.6;
/** A volley (struck before the bounce) comes off quicker, but with more aim error. */
export const VOLLEY_PACE = 1.08;
export const VOLLEY_ERROR = 1.3;
/** Seconds of rally play for a cold ball to warm up fully. */
export const WARM_UP_TIME = 45;

export type SimEvent =
  | { type: 'strike'; player: number; kind: ShotKind; quality: number; speed: number; x: number; y: number; z: number; volley: boolean }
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
  private pendingServe: { kind: ServeKind; t: number } | null = null;
  /** 0 = cold ball .. 1 = warm. Rises with time in rallies. */
  warmth = 0;
  /** How long the striker has been held up by the opponent. */
  private blockT = 0;
  /**
   * Practice (drills): no scoring or serving, and player 2 is an unseen
   * feeder who never moves, blocks or hits. Balls come from `feed`.
   */
  practice = false;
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
      moves[server] = NO_INTENT;
      p0.move(dt, moves[0]);
      p1.move(dt, moves[1]);
      separatePlayers(p0, p1);
      this.holdBall();
      const srv = this.players[server];
      if (!this.pendingServe && (serveIntent.hard || serveIntent.soft)) {
        // Commit the serve and show its preparation, so the receiver can read it.
        const kind = chooseServe(serveIntent.hard ? 'hard' : 'soft', serveIntent.mz);
        this.pendingServe = { kind, t: 0 };
        srv.anim = { kind, side: this.ball.x >= srv.x ? 1 : -1, phase: 'prep', t: 0, contactY: 1 };
      }
      if (this.pendingServe) {
        this.pendingServe.t += dt;
        if (this.pendingServe.t >= SERVE_PREP) out.push(this.serve(this.pendingServe.kind));
      }
    } else {
      p0.move(dt, intents[0]);
      p1.move(dt, intents[1]);
      if (!this.practice) separatePlayers(p0, p1);
      for (const p of this.players) {
        const live = this.state === 'rally' && this.referee.canHit(p.id);
        p.assistToward(this.ball, live, dt);
        const hit = p.hitCheck(intents[p.id], this.ball, live);
        if (hit) out.push(this.strike(p, hit));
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
    this.holdBall();
    this.state = 'serve';
    this.pendingServe = null;
    this.lastStriker = -1;
  }

  private holdBall(): void {
    const p = this.players[this.match.server];
    const toward = p.x > COURT.width / 2 ? -1 : 1;
    this.ball.set(p.x + toward * 0.3, 1.0, p.z - 0.25);
  }

  private serve(kind: ServeKind): SimEvent {
    const p = this.players[this.match.server];
    this.pendingServe = null;
    this.ball.held = false;
    // CPU rally error is tuned high; serves are a set piece, so cap it.
    this.launch(kind, Math.min(this.aimErrorMul[p.id], 1.5));
    this.referee.onStrike(p.id, true, p.x > COURT.width / 2);
    p.startSwing(kind, this.ball.x >= p.x ? 1 : -1, this.ball.y);
    p.recovering = true;
    this.lastStriker = p.id;
    this.state = 'rally';
    return this.strikeEvent(p.id, kind, 1);
  }

  private strike(p: Player, hit: HitResult): SimEvent {
    const opp = this.players[1 - p.id];
    // Taken before it bounced: a volley.
    const volley = this.referee.phase === 'live' && this.referee.floorBounces === 0;
    const err = (0.45 + 1.6 * (1 - hit.quality)) * this.aimErrorMul[p.id] * (volley ? VOLLEY_ERROR : 1);
    this.launch(hit.kind, err, volley ? VOLLEY_PACE : 1);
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
    return this.strikeEvent(p.id, hit.kind, hit.quality, volley);
  }

  private strikeEvent(player: number, kind: ShotKind, quality: number, volley = false): SimEvent {
    const b = this.ball;
    return { type: 'strike', player, kind, quality, speed: b.speed(), x: b.x, y: b.y, z: b.z, volley };
  }

  private launch(kind: ShotKind, errMul: number, pace = 1): void {
    const b = this.ball;
    const spec = perturb(shotSpec(kind, b.x, b.z), errMul, this.rng);
    const v = solveShot(b, spec, b.phys.gravity, this.ballType.speed * pace);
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
