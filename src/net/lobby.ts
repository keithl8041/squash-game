import { BALL_TYPES } from '../game/ballTypes';
import { newRoomCode } from './protocol';

/** Lobby messages. Client: join a ball's queue, or leave it. */
export type LobbyClientMsg = { t: 'queue'; ball: number } | { t: 'cancel' };

/**
 * Server: live counts per ball (index = ball level), and your match: a room
 * code to join with role 'auto'.
 */
export type LobbyServerMsg =
  | { t: 'counts'; waiting: number[]; playing: number[] }
  | { t: 'matched'; code: string; ball: number };

export interface LobbyConn {
  send(data: string): void;
}

/** A match the lobby hasn't heard end in this long is assumed over (a room that vanished). */
const STALE_MS = 60 * 60 * 1000;

/**
 * Quick-match lobby: one queue per ball. Two players waiting on the same
 * ball are paired and sent the same fresh room code. Everyone connected sees
 * how many are waiting and playing on each ball; rooms (private ones too)
 * report when their matches start and end. Transport-free, like MatchRoom.
 */
export class Lobby {
  private watchers = new Set<LobbyConn>();
  private queues: LobbyConn[][] = BALL_TYPES.map(() => []);
  /** Matches in progress, by room code. */
  private playing = new Map<string, { ball: number; since: number }>();

  constructor(
    private now: () => number = Date.now,
    private code: () => string = () => newRoomCode(),
  ) {}

  connect(conn: LobbyConn): void {
    this.watchers.add(conn);
    this.send(conn, this.counts());
  }

  leave(conn: LobbyConn): void {
    this.watchers.delete(conn);
    if (this.dequeue(conn)) this.broadcastCounts();
  }

  message(conn: LobbyConn, data: string): void {
    let msg: LobbyClientMsg;
    try {
      msg = JSON.parse(data) as LobbyClientMsg;
    } catch {
      return;
    }
    if (msg.t === 'cancel') {
      if (this.dequeue(conn)) this.broadcastCounts();
    } else if (msg.t === 'queue' && Number.isInteger(msg.ball) && this.queues[msg.ball]) {
      this.dequeue(conn);
      const q = this.queues[msg.ball];
      q.push(conn);
      if (q.length >= 2) this.pair(q.shift()!, q.shift()!, msg.ball);
      this.broadcastCounts();
    }
  }

  private pair(a: LobbyConn, b: LobbyConn, ball: number): void {
    let code = this.code();
    while (this.playing.has(code)) code = this.code();
    for (const c of [a, b]) this.send(c, { t: 'matched', code, ball });
  }

  /** A room's match began (both players in). */
  roomStarted(code: string, ball: number): void {
    this.playing.set(code, { ball, since: this.now() });
    this.broadcastCounts();
  }

  /** A room's match ended, or a player left. */
  roomEnded(code: string): void {
    if (this.playing.delete(code)) this.broadcastCounts();
  }

  counts(): LobbyServerMsg & { t: 'counts' } {
    const cutoff = this.now() - STALE_MS;
    for (const [code, m] of this.playing) if (m.since < cutoff) this.playing.delete(code);
    const playing = BALL_TYPES.map(() => 0);
    for (const m of this.playing.values()) playing[m.ball] += 2;
    return { t: 'counts', waiting: this.queues.map((q) => q.length), playing };
  }

  private dequeue(conn: LobbyConn): boolean {
    let removed = false;
    for (const q of this.queues) {
      const i = q.indexOf(conn);
      if (i >= 0) {
        q.splice(i, 1);
        removed = true;
      }
    }
    return removed;
  }

  private broadcastCounts(): void {
    const c = this.counts();
    for (const w of this.watchers) this.send(w, c);
  }

  private send(conn: LobbyConn, m: LobbyServerMsg): void {
    try {
      conn.send(JSON.stringify(m));
    } catch {
      // Gone; it'll be removed when its socket closes.
    }
  }
}
