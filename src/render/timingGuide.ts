import type { Camera } from '../engine/camera';
import { ellipse, line, text } from '../engine/draw';
import type { Ball, BallEvent } from '../game/ball';
import type { Player } from '../game/player';
import type { Referee } from '../game/referee';
import { arrivals, nearest, zoneAt, type Zone } from '../game/timing';

export const ZONE_COLOR: Record<'early' | 'on' | 'late', string> = { early: '#4da3ff', on: '#46d98a', late: '#ff9a3c' };
const ZONE_LABEL = { early: 'CROSS', on: 'STRAIGHT', late: 'BOAST' } as const;
const DT = 1 / 120;
/** Show the windows once the ball is this close to being playable (s). */
const SHOW = 0.75;

const playable = (z: Zone): z is 'early' | 'on' | 'late' => z !== 'tooEarly' && z !== 'tooLate';

/**
 * Timing control's guide: the ball's path painted on the floor in the colour
 * of the shot you'd play by swinging as it passes over, and a ring round the
 * ball in the colour for right now, named KILL or LOB while forward or back is held.
 */
export function drawTimingGuide(ctx: CanvasRenderingContext2D, cam: Camera, ball: Ball, referee: Referee, p: Player, labels: boolean): void {
  if (p.dive || (p.anim && !p.anim.auto)) return;
  const n = nearest(arrivals(ball, referee, p));
  if (!n || n.off < -SHOW) return;
  const b = ball.copy();
  const events: BallEvent[] = [];
  let bounces = referee.floorBounces;
  let front = referee.phase === 'live';
  const mids: Partial<Record<keyof typeof ZONE_LABEL, { x: number; z: number }[]>> = {};
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.lineCap = 'butt';
  let last = { x: b.x, z: b.z };
  for (let off = n.off; bounces < 2; off += DT) {
    const zone = zoneAt(off, p.assist);
    if (zone === 'tooLate') break;
    events.length = 0;
    b.step(DT, events);
    for (const e of events) {
      if (e.surface === 'front') front = true;
      else if (e.surface === 'floor' && front) bounces++;
    }
    if (front && playable(zone)) {
      const from = cam.project(last.x, 0.006, last.z);
      line(ctx, from, cam.project(b.x, 0.006, b.z), ZONE_COLOR[zone], 0.09 * from.scale);
      (mids[zone] ??= []).push({ x: b.x, z: b.z });
    }
    last = { x: b.x, z: b.z };
  }
  if (labels) {
    for (const zone of ['early', 'on', 'late'] as const) {
      const seg = mids[zone];
      if (!seg || seg.length < 6) continue;
      const m = seg[seg.length >> 1];
      // On the far side of the path from the player.
      const at = cam.project(m.x + (m.x >= p.x ? 0.2 : -0.2), 0.006, m.z);
      text(ctx, ZONE_LABEL[zone], at.x, at.y, { size: Math.max(11, 0.13 * at.scale), align: m.x >= p.x ? 'left' : 'right', color: ZONE_COLOR[zone], weight: '800', shadow: true });
    }
  }
  const now = zoneAt(n.off, p.assist);
  if (referee.phase === 'live' && playable(now)) {
    const c = cam.project(ball.x, ball.y, ball.z);
    const r = Math.max(9, 0.13 * c.scale);
    ellipse(ctx, c.x, c.y, r, r, undefined, ZONE_COLOR[now], 3);
    // Late, a hard shot is a boast whatever you hold.
    const variation = p.charged() === 1 && now !== 'late' ? 'LET GO!' : p.depth === 'back' ? 'LOB' : p.depth === 'forward' && now !== 'late' ? 'KILL' : null;
    if (labels && variation) text(ctx, variation, c.x, c.y - r - 12, { size: 15, color: ZONE_COLOR[now], weight: '800', shadow: true });
  }
  ctx.restore();
}
