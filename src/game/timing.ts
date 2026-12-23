import type { Ball, BallEvent } from './ball';
import { PLAYER, type Player } from './player';
import type { Referee } from './referee';
import { clamp } from '../engine/math';
import type { RallyShot, ShotButton } from './shots';

/**
 * "Timing" shot control: when you swing decides where the ball goes, as it
 * does on a real court. Meet it early (out in front) and it goes cross-court,
 * on time and it goes straight, late (behind you) and it's a boast.
 * The arrow keys only move you, except forward + hard for a kill and back + soft
 * for a lob. Those count even while you're running that way.
 */

/** The racket takes this long to come down to the ball after the press (s). */
export const LEAD = 0.08;
/** Best contact is this long before the ball is level with you: just in front. */
const IN_FRONT = 0.04;
/** Ahead of this, a press isn't meant for this ball: it does nothing. */
const NOT_DUE = 0.75;
const HORIZON = 0.95;
/** A running player is assumed to carry on for this long, then stop. */
const CARRY = 0.25;
const DT = 1 / 120;

export type Zone = 'early' | 'on' | 'late' | 'tooEarly' | 'tooLate';

export interface Timing {
  zone: Zone;
  /** 0..1 accuracy from the timing and how well you're placed for the ball. */
  quality: number;
}

/** A moment the ball can be played: `t` is the ideal contact (s from now, may be just gone), `d` how far off you it passes. */
export interface Arrival {
  t: number;
  d: number;
  y: number;
}

/** Window widths (s): half of "on time" (either side), then all of early and all of late. Easier balls are wider. */
export function windows(assist: number): { on: number; early: number; late: number } {
  return { on: 0.08 + 0.03 * assist, early: 0.16 + 0.06 * assist, late: 0.12 + 0.05 * assist };
}

export function zoneAt(off: number, assist: number): Zone {
  const w = windows(assist);
  if (off < -w.on - w.early) return 'tooEarly';
  if (off < -w.on) return 'early';
  if (off <= w.on) return 'on';
  return off <= w.on + w.late ? 'late' : 'tooLate';
}

/** The ball's coming passes within `slack` of the player's reach, soonest first. */
export function arrivals(ball: Ball, referee: Referee, p: Player, slack = 0): Arrival[] {
  if (ball.held || !referee.awaiting(p.id)) return [];
  const w = windows(p.assist);
  const maxD = p.reach() + slack;
  const out: Arrival[] = [];
  let front = referee.phase === 'live';
  let bounces = referee.floorBounces;
  const b = ball.copy();
  const events: BallEvent[] = [];
  const dist = (x: number, z: number, t: number) => {
    const k = clamp(t, -CARRY, CARRY);
    return Math.hypot(x - p.x - p.vx * k, z - p.z - p.vz * k);
  };
  /** The current playable stretch: its samples, and where it starts. */
  let run: Arrival[] = [];
  const endRun = () => {
    const end = run.length ? run[run.length - 1].t : 0;
    run.forEach((a, i) => {
      const before = i === 0 ? Infinity : run[i - 1].d;
      const after = i === run.length - 1 ? Infinity : run[i + 1].d;
      if (a.d > maxD || a.d > before || a.d >= after) return;
      // Leave room to be on time before it dies or leaves.
      out.push({ ...a, t: Math.min(a.t - IN_FRONT, end - w.on) });
    });
    run = [];
  };
  // The last moment or so, straight back along its path: it may just have gone past.
  if (front) {
    for (let t = -0.3; t < 0; t += DT) run.push({ t, d: dist(b.x + b.vx * t, b.z + b.vz * t, t), y: b.y });
    // Only its closest point counts, not the far end of that guess.
    while (run.length > 1 && run[0].d <= run[1].d) run.shift();
  }
  for (let i = 0; i * DT < HORIZON; i++) {
    if (front && b.y < PLAYER.reachTop) run.push({ t: i * DT, d: dist(b.x, b.z, i * DT), y: b.y });
    else endRun();
    events.length = 0;
    b.step(DT, events);
    for (const e of events) {
      if (e.surface === 'front') front = true;
      else if (e.surface === 'floor' && front) bounces++;
    }
    if (bounces >= 2) break;
  }
  // Cut off by the horizon while still coming: not an arrival yet.
  if (bounces < 2 && run.length > 1 && run[run.length - 1].d < run[run.length - 2].d) run.pop();
  endRun();
  return out;
}

/** The arrival a press now would be for, and how far off it (s, negative = early); null if nothing is due. */
export function nearest(list: readonly Arrival[]): { a: Arrival; off: number } | null {
  let best: { a: Arrival; off: number } | null = null;
  for (const a of list) {
    const off = LEAD - a.t;
    if (off >= -NOT_DUE && (!best || Math.abs(off) < Math.abs(best.off))) best = { a, off };
  }
  return best;
}

/** What a press right now does. */
export function judge(list: readonly Arrival[], assist: number): Timing | null {
  const n = nearest(list);
  if (!n) return null;
  const { a, off } = n;
  const zone = zoneAt(off, assist);
  const w = windows(assist);
  // 0 in the middle of the window .. 1 at its edge.
  const from = zone === 'early' ? Math.abs(off + w.on + w.early / 2) / (w.early / 2) : zone === 'late' ? Math.abs(off - w.on - w.late / 2) / (w.late / 2) : Math.abs(off) / w.on;
  const timed = zone === 'on' ? 1 - 0.2 * from : zone === 'late' ? 0.95 - 0.25 * from : 1 - 0.25 * from;
  const placed = Math.max(0.6, 1 - Math.max(0, Math.abs(a.d - 0.62) - 0.15 - PLAYER.assistSweet * assist) * 1.2);
  return { zone, quality: Math.max(0.35, timed * placed * (a.y > PLAYER.sweetTop ? PLAYER.overheadQuality : 1)) };
}

/** Holding toward the front wall, away from it, or neither. */
export type Depth = 'forward' | 'back' | null;

/** A thumbstick has to be pushed this far up or down to change the shot. */
const DEPTH_PUSH = 0.5;

export function depthOf(mz: number): Depth {
  return mz < -DEPTH_PUSH ? 'forward' : mz > DEPTH_PUSH ? 'back' : null;
}

/** The shot a button plays when timed like this, holding `depth`. */
export function timedShot(button: ShotButton, depth: Depth, zone: Zone): RallyShot {
  const early = zone === 'early' || zone === 'tooEarly';
  if (button === 'hard') {
    if (!early && zone !== 'on') return 'boast';
    if (depth === 'forward') return early ? 'crossKill' : 'kill';
    return early ? 'crossDrive' : 'drive';
  }
  if (depth === 'back') return early ? 'crossLob' : 'lob';
  return early ? 'crossDrop' : 'drop';
}

/** A soft shot from behind you has no boast to fall back on: it's just loose. */
export const LATE_SOFT = 0.55;
