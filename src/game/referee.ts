import { COURT } from './court';
import type { BallEvent } from './ball';
import type { Decision } from './interference';

export type Call = 'TIN' | 'DOWN' | 'OUT' | 'NOT UP' | 'FAULT' | 'FOOT FAULT' | 'TOO SLOW' | 'NICK' | Decision;

export interface RallyResult {
  winner: number;
  loser: number;
  call: Call;
  /** A let: nobody scores and the point is played again. */
  replay?: boolean;
}

export type RallyPhase = 'idle' | 'toFront' | 'live' | 'over';

/**
 * Rally rules. After a strike the ball must reach the front wall (above the
 * tin, below the out line) before the floor; then the other player must hit it
 * before its second bounce.
 */
export class Referee {
  phase: RallyPhase = 'idle';
  lastHitter = -1;
  floorBounces = 0;
  isServe = false;
  /** Serve must first land in this back quarter (left = x below half court). */
  serveToLeft: boolean | null = null;
  result: RallyResult | null = null;
  /** Warming up: whose ball it is, as it can come back to whoever hit it. Otherwise null: it's the other player's. */
  due: number | null = null;

  reset(): void {
    this.phase = 'idle';
    this.lastHitter = -1;
    this.floorBounces = 0;
    this.isServe = false;
    this.serveToLeft = null;
    this.result = null;
    this.due = null;
  }

  onStrike(playerId: number, isServe: boolean, serveToLeft: boolean | null = null): void {
    this.phase = 'toFront';
    this.due = null;
    this.lastHitter = playerId;
    this.floorBounces = 0;
    this.isServe = isServe;
    this.serveToLeft = isServe ? serveToLeft : null;
  }

  /** First bounce of a serve (unless volleyed) must be in the opposite back quarter. */
  private serveLandsIn(x: number, z: number): boolean {
    if (this.serveToLeft === null) return true;
    const leftHalf = x < COURT.width / 2;
    return z > COURT.shortLineZ && leftHalf === this.serveToLeft;
  }

  /** Player is the one who must play the ball next. */
  awaiting(playerId: number): boolean {
    return (this.phase === 'toFront' || this.phase === 'live') && this.isDue(playerId);
  }

  canHit(playerId: number): boolean {
    return this.phase === 'live' && this.isDue(playerId) && this.floorBounces < 2;
  }

  private isDue(playerId: number): boolean {
    return this.due === null ? playerId !== this.lastHitter : playerId === this.due;
  }

  /** King of the Court: its first bounce was in the quarter where people are waiting. */
  intoPen(): RallyResult {
    return this.end(this.lastHitter, 'OUT');
  }

  onEvent(e: BallEvent): RallyResult | null {
    if (this.phase === 'toFront') {
      if (e.surface === 'tin') return this.end(this.lastHitter, 'TIN');
      if (e.out) return this.end(this.lastHitter, 'OUT');
      if (e.surface === 'floor') return this.end(this.lastHitter, 'DOWN');
      if (e.surface === 'front') {
        if (this.isServe && e.y < COURT.serviceLine) return this.end(this.lastHitter, 'FAULT');
        this.phase = 'live';
      }
    } else if (this.phase === 'live') {
      if (e.out) return this.end(this.lastHitter, 'OUT');
      if (e.surface === 'floor') {
        if (this.isServe && this.floorBounces === 0 && !this.serveLandsIn(e.x, e.z)) return this.end(this.lastHitter, 'FAULT');
        // In the nick on the first bounce: unreturnable, a winner.
        if (e.nick && this.floorBounces === 0) return this.end(1 - this.lastHitter, 'NICK');
        this.floorBounces++;
        if (this.floorBounces >= 2) return this.end(1 - this.lastHitter, 'NOT UP');
      }
    }
    return null;
  }

  /** Served from outside the service box. */
  footFault(serverId: number): RallyResult {
    return this.end(serverId, 'FOOT FAULT');
  }

  /** The striker was obstructed: the referee's decision ends the rally. */
  interference(strikerId: number, decision: Decision): RallyResult {
    const opp = 1 - strikerId;
    const r = this.end(decision === 'STROKE' ? opp : decision === 'NO LET' ? strikerId : opp, decision);
    if (decision === 'LET') r.replay = true;
    return r;
  }

  private end(loser: number, call: Call): RallyResult {
    this.phase = 'over';
    this.result = { winner: 1 - loser, loser, call };
    return this.result;
  }
}
