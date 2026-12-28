import { clamp } from '../engine/math';
import { COURT } from './court';
import { LADDER } from './ladder';
import type { Player } from './player';

/**
 * King of the Court: an endless game for whoever's about, and where you wait
 * for a match online. Two play a rally; the loser goes to the back of the
 * queue and the next one comes on, and serves to the King, who stays on while
 * they keep winning. It's played on three quarters of the court: everyone else
 * waits in the back right quarter, and a ball whose first bounce is in there
 * is out (flying through it, or a second bounce there, is fine).
 */

/** Places in the game: more than people can fill, so there's always one free for a newcomer. */
export const KING_SLOTS = 8;
export const KING_PEOPLE = 6;
/** Members fill in up to this many. */
export const KING_LEAST = 3;

export type Occupant = 'human' | 'cpu' | null;

/** One player's time on court. */
export interface KingRecord {
  /** Rallies won in a row as King: now, and their best. */
  reign: number;
  best: number;
}

/** Where the game has got to, as plain data (it goes in snapshots). Players are numbers: their place, 0 to KING_SLOTS - 1. */
export interface KingState {
  /** Members make up the numbers. Not on a court for friends: there, a seat can be empty (its place has nobody in it). */
  members: boolean;
  /** Who's on court in each of the sim's two seats. */
  seats: [number, number];
  /** Waiting, next on first. */
  queue: number[];
  who: Occupant[];
  records: KingRecord[];
  /** The seat whose player has just lost and is on the way off (null = nobody). */
  leaving: number | null;
  /** The longest reign since this court started, and whose (null = nobody yet, or they've gone). */
  best: { reign: number; by: number | null };
  /** Seconds played. */
  t: number;
}

const blank = (): KingRecord => ({ reign: 0, best: 0 });

/** A court with just members on it; or, for friends, with nobody at all. */
export function newKing(members = true): KingState {
  return {
    members,
    seats: [0, 1],
    queue: members ? [2] : [],
    who: Array.from({ length: KING_SLOTS }, (_, i) => (members && i < KING_LEAST ? 'cpu' : null)),
    records: Array.from({ length: KING_SLOTS }, blank),
    leaving: members ? null : 1,
    best: { reign: 0, by: null },
    t: 0,
  };
}

/** Nobody in that seat. */
export const emptySeat = (k: KingState, seat: number) => k.who[k.seats[seat]] === null;

/** On your own on a friends' court: there's nobody to play until someone else comes. */
export const kingAlone = (k: KingState) => k.leaving !== null && emptySeat(k, k.leaving) && k.queue.length === 0;

const count = (k: KingState, what: Occupant) => k.who.filter((w) => w === what).length;

/** Members make up the numbers, no more: spare ones go home (from the queue), and one turns up if it's too quiet. Returns who turned up. */
export function kingFill(k: KingState): number | null {
  if (!k.members) return null;
  const people = count(k, 'human');
  while (people + count(k, 'cpu') > Math.max(KING_LEAST, people)) {
    const i = k.queue.map((n) => k.who[n]).lastIndexOf('cpu');
    if (i < 0) break;
    k.who[k.queue[i]] = null;
    k.queue.splice(i, 1);
  }
  if (people + count(k, 'cpu') >= KING_LEAST) return null;
  const n = k.who.indexOf(null);
  k.who[n] = 'cpu';
  k.records[n] = blank();
  k.queue.push(n);
  return n;
}

/** Someone arrives: they queue behind the other people, but ahead of any members. Null if it's full. */
export function kingJoin(k: KingState): number | null {
  if (count(k, 'human') >= KING_PEOPLE) return null;
  // Friends: straight into an empty seat if nobody's waiting for it.
  const seat = k.queue.length ? -1 : [0, 1].findIndex((i) => emptySeat(k, i));
  const n = seat >= 0 ? k.seats[seat] : k.who.findIndex((w, i) => w === null && !k.seats.includes(i));
  if (n < 0) return null;
  k.who[n] = 'human';
  k.records[n] = blank();
  if (seat >= 0) return n;
  // (Not in front of a member who's already been called on.)
  const from = k.leaving === null ? 0 : 1;
  const i = k.queue.findIndex((q, at) => at >= from && k.who[q] === 'cpu');
  k.queue.splice(i < 0 ? k.queue.length : i, 0, n);
  return n;
}

/**
 * Someone goes. If they were on court a member plays on for them, until they
 * lose. Among friends there's no member: their seat is empty, the other one is
 * King, and the next one comes on. Returns the seat left empty, if any.
 */
export function kingLeave(k: KingState, n: number): number | null {
  if (k.best.by === n) k.best.by = null;
  k.records[n] = blank();
  const seat = k.seats.indexOf(n);
  if (seat >= 0 && k.members) {
    k.who[n] = 'cpu';
    return null;
  }
  k.who[n] = null;
  k.queue = k.queue.filter((q) => q !== n);
  if (seat < 0) return null;
  // Both gone at once: whoever's next is King.
  if (emptySeat(k, 1 - seat) && k.queue.length) k.seats[1 - seat] = k.queue.shift()!;
  k.leaving = seat;
  return seat;
}

/** The rally is over: the King's run goes on, or there's a new King. The loser goes off. */
export function kingRally(k: KingState, winnerSeat: number, wasKing: boolean): void {
  const n = k.seats[winnerSeat];
  const w = k.records[n];
  w.reign = wasKing ? w.reign + 1 : 0;
  w.best = Math.max(w.best, w.reign);
  k.records[k.seats[1 - winnerSeat]].reign = 0;
  if (w.reign > k.best.reign) k.best = { reign: w.reign, by: n };
  k.leaving = 1 - winnerSeat;
}

/** The next one takes the loser's seat, and the loser joins the back of the queue (so with only two of you, comes straight back on). */
export function kingSwap(k: KingState): { seat: number; off: number; on: number } | null {
  if (k.leaving === null || kingAlone(k)) return null;
  const seat = k.leaving;
  const off = k.seats[seat];
  if (k.who[off] !== null) k.queue.push(off);
  const on = k.queue.shift()!;
  k.seats[seat] = on;
  k.leaving = null;
  return { seat, off, on };
}

// --- The quarter where everyone waits --------------------------------------

const [W, L] = [COURT.width, COURT.length];

/** In the back right quarter: out, for a ball. */
export function inPen(x: number, z: number): boolean {
  return x > W / 2 && z > COURT.shortLineZ;
}

/** People stand toward the back of it, clear of the server's box and of whoever's playing. */
const STAND = { x0: 4.05, x1: W - 0.3, z0: 7.5, z1: L - 0.45 } as const;
const SPOTS: readonly { x: number; z: number }[] = [
  { x: 4.4, z: 7.8 }, { x: 5.2, z: 7.7 }, { x: 6, z: 7.8 }, { x: 6, z: 8.8 }, { x: 5.2, z: 8.7 }, { x: 4.4, z: 8.9 },
];
export const waitingSpot = (place: number) => SPOTS[place % SPOTS.length];
/** Where a newcomer appears. */
export const ARRIVE = { x: 5.7, z: 9.25 } as const;

export function isWaiting(p: Player): boolean {
  return p.x >= STAND.x0 - 0.01 && p.x <= STAND.x1 + 0.01 && p.z >= STAND.z0 - 0.01 && p.z <= STAND.z1 + 0.01;
}

export function keepWaiting(p: Player): void {
  p.x = clamp(p.x, STAND.x0, STAND.x1);
  p.z = clamp(p.z, STAND.z0, STAND.z1);
}

// --- Who they are ----------------------------------------------------------

/** A shirt for each place. */
export const KING_COLORS = ['#3d8bff', '#ff7a2f', '#b06cff', '#ff5f9e', '#2fc9bd', '#a5dd45', '#ffd23a', '#ff6b61'] as const;

/** What to call whoever has this place. `you`: the place that's yours. */
export function kingName(k: KingState, n: number, you: number): string {
  return n === you ? 'YOU' : k.who[n] === 'human' ? `PLAYER ${n + 1}` : LADDER[n].short;
}
