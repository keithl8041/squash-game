import type { Ball, BallEvent } from './ball';
import type { PlayerIntent } from './controls';
import { PLAYER, type Player } from './player';
import type { Referee } from './referee';

export type Decision = 'LET' | 'STROKE' | 'NO LET';

export const INTERFERENCE = {
  /** Players this close are touching. */
  contact: PLAYER.radius * 2 + 0.06,
  /** The striker must be held up this long before play stops (brushing past is fine). */
  holdTime: 0.12,
  /** Opponent within this of the line from the ball to the front wall blocks the shot: stroke. */
  strokeLane: PLAYER.radius + 0.35,
  /** Slack on "could have got there" (s). */
  reachSlack: 0.15,
} as const;

const DT = 1 / 120;
const STEPS = 360;

export interface Forecast {
  /** Where the striker would play the ball (ground position of the ball). */
  x: number;
  z: number;
  /** Striker could get there in time. */
  reachable: boolean;
}

/** The striker's best chance at the ball: the first spot they can reach in time, else the last playable one. */
export function forecast(ball: Ball, ref: Referee, striker: Player): Forecast | null {
  const b = ball.copy();
  const events: BallEvent[] = [];
  let front = ref.phase === 'live';
  let bounces = ref.floorBounces;
  const vmax = PLAYER.maxSpeed * striker.speedMul;
  let last: Forecast | null = null;
  for (let i = 1; i <= STEPS; i++) {
    events.length = 0;
    b.step(DT, events);
    for (const e of events) {
      if (e.surface === 'front' || e.surface === 'tin') front = true;
      else if (e.surface === 'floor' && front) bounces++;
    }
    if (bounces >= 2) break;
    if (!front || b.y < 0.12 || b.y > PLAYER.reachTop) continue;
    const gap = Math.max(0, Math.hypot(b.x - striker.x, b.z - striker.z) - striker.reach());
    last = { x: b.x, z: b.z, reachable: false };
    if (gap / vmax <= i * DT + INTERFERENCE.reachSlack) return { x: b.x, z: b.z, reachable: true };
  }
  return last;
}

/**
 * Is the opponent in the striker's way? Touching, standing between the
 * striker and where they'd play the ball, while the striker is trying to get
 * there.
 */
export function isBlocked(striker: Player, opp: Player, intent: PlayerIntent, target: { x: number; z: number }): boolean {
  if (Math.hypot(opp.x - striker.x, opp.z - striker.z) > INTERFERENCE.contact) return false;
  const tx = target.x - striker.x;
  const tz = target.z - striker.z;
  const tl = Math.hypot(tx, tz);
  const il = Math.hypot(intent.mx, intent.mz);
  if (tl < 0.3 || il < 0.3) return false;
  // Heading for the ball...
  if ((intent.mx * tx + intent.mz * tz) / (il * tl) < 0.5) return false;
  // ...and the opponent is in front, on the way there.
  return ((opp.x - striker.x) * tx + (opp.z - striker.z) * tz) / tl > 0;
}

/**
 * The referee's decision. Couldn't have got there: no let. Opponent standing
 * in the line of the shot to the front wall: stroke. Otherwise a let.
 */
export function decide(f: Forecast, opp: Player): Decision {
  if (!f.reachable) return 'NO LET';
  const inLane = opp.z < f.z && Math.abs(opp.x - f.x) < INTERFERENCE.strokeLane;
  return inLane ? 'STROKE' : 'LET';
}
