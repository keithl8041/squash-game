import { RALLY_SHOTS, isServe, type RallyShot, type ShotKind } from './shots';
import type { SimEvent } from './sim';

export interface ShotTally {
  played: number;
  /** Rallies won with this shot (the opponent couldn't get it back). */
  winners: number;
  /** Rallies lost with this shot (tin, out, down). */
  errors: number;
}

export interface PlayerMatchStats {
  byShot: Record<RallyShot, ShotTally>;
  winners: number;
  errors: number;
  /** Shots taken before the bounce. */
  volleys: number;
  /** Where each of this player's shots first bounced, after the front wall. */
  landings: { x: number; z: number }[];
}

const ERROR_CALLS = new Set(['TIN', 'OUT', 'DOWN', 'FAULT', 'FOOT FAULT']);

function fresh(): PlayerMatchStats {
  const byShot = {} as Record<RallyShot, ShotTally>;
  for (const k of RALLY_SHOTS) byShot[k] = { played: 0, winners: 0, errors: 0 };
  return { byShot, winners: 0, errors: 0, volleys: 0, landings: [] };
}

/** Builds the post-match breakdown from the sim's events. */
export class MatchStats {
  readonly players: [PlayerMatchStats, PlayerMatchStats] = [fresh(), fresh()];
  rallies = 0;
  totalShots = 0;
  longest = 0;
  private rallyShots = 0;
  private lastKind: [ShotKind | null, ShotKind | null] = [null, null];
  /** Player whose shot hasn't bounced yet, and whether it has reached the front wall. */
  private inFlight = -1;
  private frontSeen = false;

  onEvent(ev: SimEvent): void {
    switch (ev.type) {
      case 'strike': {
        this.rallyShots++;
        this.lastKind[ev.player] = ev.kind;
        if (!isServe(ev.kind)) this.players[ev.player].byShot[ev.kind as RallyShot].played++;
        if (ev.volley) this.players[ev.player].volleys++;
        this.inFlight = ev.player;
        this.frontSeen = false;
        break;
      }
      case 'ball': {
        if (this.inFlight < 0) break;
        if (ev.e.surface === 'front') this.frontSeen = true;
        else if (ev.e.surface === 'floor' && this.frontSeen) {
          this.players[this.inFlight].landings.push({ x: ev.e.x, z: ev.e.z });
          this.inFlight = -1;
        }
        break;
      }
      case 'rallyEnd': {
        const { result } = ev;
        if (!result.replay) {
          this.rallies++;
          this.totalShots += this.rallyShots;
          this.longest = Math.max(this.longest, this.rallyShots);
          if (result.call === 'NOT UP' || result.call === 'NICK') this.credit(result.winner, 'winners');
          else if (ERROR_CALLS.has(result.call)) this.credit(result.loser, 'errors');
        }
        this.rallyShots = 0;
        this.lastKind = [null, null];
        this.inFlight = -1;
        break;
      }
    }
  }

  private credit(player: number, what: 'winners' | 'errors'): void {
    const s = this.players[player];
    s[what]++;
    const k = this.lastKind[player];
    if (k && !isServe(k)) s.byShot[k as RallyShot][what]++;
  }

  avgRally(): number {
    return this.rallies > 0 ? this.totalShots / this.rallies : 0;
  }

  /** The shot that won this player the most rallies, if any. */
  bestShot(player: number): { kind: RallyShot; winners: number } | null {
    let best: { kind: RallyShot; winners: number } | null = null;
    for (const k of RALLY_SHOTS) {
      const w = this.players[player].byShot[k].winners;
      if (w > 0 && (!best || w > best.winners)) best = { kind: k, winners: w };
    }
    return best;
  }

  /** The shot that lost this player the most rallies, if any. */
  worstShot(player: number): { kind: RallyShot; errors: number } | null {
    let worst: { kind: RallyShot; errors: number } | null = null;
    for (const k of RALLY_SHOTS) {
      const e = this.players[player].byShot[k].errors;
      if (e > 0 && (!worst || e > worst.errors)) worst = { kind: k, errors: e };
    }
    return worst;
  }
}
