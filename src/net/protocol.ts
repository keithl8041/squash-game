import type { PlayerIntent } from '../game/controls';
import type { Scoring } from '../game/match';
import type { SimEvent } from '../game/sim';
import type { SimSnapshot } from '../game/snapshot';

/** Sim steps per second, on the server and every client. */
export const TICK_RATE = 120;
/** The server sends a snapshot every this many ticks (20 a second). */
export const SNAP_EVERY = 6;

/** A player's intent for one tick, compact: [mx, mz, buttons]. Buttons: 1 hard, 2 soft, 4 hard held, 8 soft held. */
export type WireIntent = [number, number, number];

export function encodeIntent(i: PlayerIntent): WireIntent {
  const bits = (i.hard ? 1 : 0) | (i.soft ? 2 : 0) | (i.hold?.hard ? 4 : 0) | (i.hold?.soft ? 8 : 0);
  return [Math.round(i.mx * 100) / 100, Math.round(i.mz * 100) / 100, bits];
}

export function decodeIntent([mx, mz, bits]: WireIntent): PlayerIntent {
  return { mx, mz, hard: (bits & 1) !== 0, soft: (bits & 2) !== 0, hold: { hard: (bits & 4) !== 0, soft: (bits & 8) !== 0 } };
}

/** The same intent with its presses taken out (held buttons and movement carry on). */
export function withoutPresses(w: WireIntent): WireIntent {
  return [w[0], w[1], w[2] & ~3];
}

export const IDLE: WireIntent = [0, 0, 0];

/** Events only the server decides (rally ends, serve resets); clients don't trust their own predictions of these. */
export function serverDecides(e: SimEvent): boolean {
  return e.type === 'rallyEnd' || e.type === 'serveReady';
}

/** What both sides need to build an identical match. */
export interface MatchConfig {
  seed: number;
  ball: number;
  gamesToWin: 1 | 2 | 3;
  scoring: Scoring;
}

/** Quick chat: fixed phrases only (no free text, nothing to moderate). */
export const QUICK_CHAT = ['Nice shot!', 'Sorry!', 'Let?', 'Good game!'] as const;
/** The server passes on at most one phrase per player this often (ms). */
export const CHAT_GAP_MS = 1200;

export type ClientMsg =
  /** Inputs for consecutive ticks starting at `from`. */
  | { t: 'in'; from: number; i: WireIntent[] }
  | { t: 'ping'; c: number }
  /** This player's shot control: by timing, or by direction. Sent once, at the start. */
  | { t: 'timed'; on: boolean }
  /** A quick-chat phrase (index into QUICK_CHAT). */
  | { t: 'chat'; id: number }
  /** Voice chat setup (private rooms only), passed to the other player as is. */
  | { t: 'rtc'; d: unknown };

export type ServerMsg =
  /** You're in the room as player `you`; waiting for the other player. */
  | { t: 'joined'; you: 0 | 1 }
  /** Both players are here: build the match from `config`, starting at server tick `tick`. `private`: a room made with a code (voice chat allowed). */
  | { t: 'start'; you: 0 | 1; config: MatchConfig; tick: number; private?: boolean }
  /**
   * The authoritative state at `tick`. `inputs`: each player's last applied
   * input (to predict the opponent). `ahead`: how many ticks ahead of the
   * server each player's inputs are arriving.
   */
  | { t: 'snap'; tick: number; s: SimSnapshot; inputs: [WireIntent, WireIntent]; ahead: [number, number] }
  /** Rally ends and serve resets, decided by the server. */
  | { t: 'ev'; tick: number; e: SimEvent }
  | { t: 'pong'; c: number }
  /** A player sent a quick-chat phrase. */
  | { t: 'chat'; from: 0 | 1; id: number }
  /** Voice chat setup from the other player. */
  | { t: 'rtc'; d: unknown }
  /** Couldn't join: no such room, it's full, or the code is already taken. */
  | { t: 'error'; reason: 'noroom' | 'full' | 'taken' }
  /** The other player left. */
  | { t: 'left' };

/** Room codes: four letters, no look-alikes (I/O/L) or vowels that spell things. */
export const CODE_LETTERS = 'BCDFGHJKMNPQRSTVWXYZ';

export function newRoomCode(rng: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_LETTERS[Math.floor(rng() * CODE_LETTERS.length)];
  return s;
}

export function isRoomCode(s: string): boolean {
  return s.length === 4 && [...s].every((c) => CODE_LETTERS.includes(c));
}
