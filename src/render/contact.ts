import type { Ball, BallEvent } from '../game/ball';
import { PLAYER, type Player } from '../game/player';
import { LEAD } from '../game/timing';
import type { Referee } from '../game/referee';

/** How far ahead to look for the hit (s). */
const HORIZON = 0.8;
const DT = 1 / 120;

export interface ContactGuess {
  /** Seconds until the racket should meet the ball. */
  t: number;
  /** Where the ball will be then (world). */
  x: number;
  y: number;
  z: number;
}

/**
 * When and where a preparing player will hit the ball, by running a copy of
 * the ball forward with the same test the sim uses to swing (ball after the
 * front wall, inside the sweet band, at playable height). Presentation only:
 * the sim still decides the hit; this just lets the swing start early enough
 * for the racket to arrive on time.
 */
export function predictContact(ball: Ball, referee: Referee, p: Player): ContactGuess | null {
  // Timing control: racket back, but no swing coming (yet, or at all).
  if (p.anim?.auto || p.anim?.timing === null || p.anim?.timing?.zone.startsWith('too')) return null;
  if (ball.held || referee.lastHitter === p.id || (referee.phase !== 'live' && referee.phase !== 'toFront')) return null;
  const b = ball.copy();
  const events: BallEvent[] = [];
  let front = referee.phase === 'live';
  let bounces = referee.floorBounces;
  const sweetMax = PLAYER.sweetMax + PLAYER.assistSweet * p.assist;
  const reach = p.reach();
  // If it never comes into the sweet band, the sim swings at the edge of reach as it goes past: the closest point within reach.
  let closest: ContactGuess | null = null;
  let closestD = Infinity;
  // Timing control: the swing is on its way, and lands after its lead, once the ball is close enough.
  const timed = p.timed && p.anim?.pressT !== undefined ? p.anim : null;
  const from = timed ? LEAD - (timed.t - timed.pressT!) : 0;
  const grab = reach + (timed?.timing?.zone === 'late' ? 0.6 : 0.2);
  for (let i = 0; i * DT < HORIZON; i++) {
    if (timed && front && bounces < 2 && i * DT >= from && b.y > 0.03 && b.y < PLAYER.reachTop && Math.hypot(b.x - p.x, b.z - p.z) <= grab) return { t: i * DT, x: b.x, y: b.y, z: b.z };
    if (!timed && front && bounces < 2 && b.y > 0.03 && b.y < PLAYER.reachTop) {
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d >= PLAYER.sweetMin && d <= sweetMax && b.y >= 0.12) return { t: i * DT, x: b.x, y: b.y, z: b.z };
      if (d <= reach && d < closestD) {
        closestD = d;
        closest = { t: i * DT, x: b.x, y: b.y, z: b.z };
      }
    }
    events.length = 0;
    b.step(DT, events);
    for (const e of events) {
      if (e.surface === 'front' || e.surface === 'tin') front = true;
      else if (e.surface === 'floor' && front) bounces++;
    }
    if (bounces >= 2) break;
  }
  return closest;
}
