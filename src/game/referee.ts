import { COURT } from './court';
import type { BallEvent } from './ball';

export type Call = 'TIN' | 'DOWN' | 'OUT' | 'NOT UP' | 'FAULT';

export interface RallyResult {
  winner: number;
  loser: number;
  call: Call;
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
  result: RallyResult | null = null;

  reset(): void {
    this.phase = 'idle';
    this.lastHitter = -1;
    this.floorBounces = 0;
    this.isServe = false;
    this.result = null;
  }

  onStrike(playerId: number, isServe: boolean): void {
    this.phase = 'toFront';
    this.lastHitter = playerId;
    this.floorBounces = 0;
    this.isServe = isServe;
  }

  /** Player is the one who must play the ball next. */
  awaiting(playerId: number): boolean {
    return (this.phase === 'toFront' || this.phase === 'live') && playerId !== this.lastHitter;
  }

  canHit(playerId: number): boolean {
    return this.phase === 'live' && playerId !== this.lastHitter && this.floorBounces < 2;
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
        this.floorBounces++;
        if (this.floorBounces >= 2) return this.end(1 - this.lastHitter, 'NOT UP');
      }
    }
    return null;
  }

  private end(loser: number, call: Call): RallyResult {
    this.phase = 'over';
    this.result = { winner: 1 - loser, loser, call };
    return this.result;
  }
}
