import type { Camera } from '../engine/camera';
import { ellipse, line, text } from '../engine/draw';
import { lerp } from '../engine/math';
import type { Ball } from '../game/ball';
import type { BallType } from '../game/ballTypes';
import { T_POS, distToT } from '../game/court';
import { PLAYER, type Player } from '../game/player';

const BALL_VIS_RADIUS = 0.055;
const SKIN = '#f1c9a5';
const FLOOR_SQUASH = 0.38;

export interface PlayerView {
  p: Player;
  label: string;
  showTCue: boolean;
}

function playerPos(p: Player, alpha: number) {
  return { x: lerp(p.px, p.x, alpha), z: lerp(p.pz, p.z, alpha) };
}

function ballPos(b: Ball, alpha: number) {
  return { x: lerp(b.px, b.x, alpha), y: lerp(b.py, b.y, alpha), z: lerp(b.pz, b.z, alpha) };
}

export function drawShadows(ctx: CanvasRenderingContext2D, cam: Camera, players: Player[], ball: Ball, alpha: number): void {
  ctx.save();
  for (const p of players) {
    const { x, z } = playerPos(p, alpha);
    const f = cam.project(x, 0, z);
    ellipse(ctx, f.x, f.y, 0.36 * f.scale, 0.36 * f.scale * FLOOR_SQUASH, 'rgba(40,25,10,0.28)');
  }
  const b = ballPos(ball, alpha);
  const s = cam.project(b.x, 0, b.z);
  const k = Math.max(0.45, 1 - b.y / 4);
  const r = Math.max(3, BALL_VIS_RADIUS * 1.2 * s.scale) * k;
  ellipse(ctx, s.x, s.y, r, r * FLOOR_SQUASH * 1.4, `rgba(20,12,5,${0.25 + 0.35 * k})`);
  ctx.restore();
}

/** Recovery arrow on the floor from a player back to the T. */
export function drawTArrow(ctx: CanvasRenderingContext2D, cam: Camera, p: Player, alpha: number, time: number): void {
  const { x, z } = playerPos(p, alpha);
  const d = distToT(x, z);
  if (d < 0.9) return;
  const ux = (T_POS.x - x) / d;
  const uz = (T_POS.z - z) / d;
  const start = 0.45;
  const end = d - 0.85;
  if (end <= start) return;
  ctx.save();
  ctx.globalAlpha = 0.55 + 0.2 * Math.sin(time * 9);
  ctx.setLineDash([10, 8]);
  ctx.lineDashOffset = -time * 40;
  const a = cam.project(x + ux * start, 0.01, z + uz * start);
  const b = cam.project(x + ux * end, 0.01, z + uz * end);
  line(ctx, a, b, p.color, 4);
  ctx.setLineDash([]);
  const tip = cam.project(x + ux * (end + 0.25), 0.01, z + uz * (end + 0.25));
  const l = cam.project(x + ux * end - uz * 0.18, 0.01, z + uz * end + ux * 0.18);
  const r = cam.project(x + ux * end + uz * 0.18, 0.01, z + uz * end - ux * 0.18);
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(l.x, l.y);
  ctx.lineTo(r.x, r.y);
  ctx.closePath();
  ctx.fillStyle = p.color;
  ctx.fill();
  ctx.restore();
}

export function drawPlayer(ctx: CanvasRenderingContext2D, cam: Camera, v: PlayerView, alpha: number, time: number, fade: boolean): void {
  const p = v.p;
  const { x, z } = playerPos(p, alpha);
  const feet = cam.project(x, 0, z);
  const s = feet.scale;
  ctx.save();
  if (fade) ctx.globalAlpha = 0.72;

  if (p.readyTimer > 0 || p.readyReach) {
    const glow = p.readyTimer > 0 ? 0.9 : 0.45;
    ellipse(ctx, feet.x, feet.y, 0.5 * s, 0.5 * s * FLOOR_SQUASH, undefined, `rgba(120,255,170,${glow})`, 3);
  }

  // Legs
  const stride = Math.sin(p.runPhase * Math.PI) * Math.min(1, p.speed() / 2) * 0.22;
  const hip = cam.project(x, 0.9, z);
  for (const side of [-1, 1]) {
    const foot = cam.project(x + side * 0.12, 0.02, z + side * stride);
    line(ctx, { x: hip.x + side * 0.07 * s, y: hip.y }, foot, '#2b2f3a', 0.13 * s);
  }

  // Torso + head
  const shoulder = cam.project(x, 1.42, z);
  ctx.lineCap = 'round';
  line(ctx, hip, shoulder, p.color, 0.38 * s);
  const head = cam.project(x, 1.68, z);
  ellipse(ctx, head.x, head.y, 0.13 * s, 0.13 * s, SKIN);

  // Racket: idle on the forehand side, or sweeping through the swing arc.
  let side: number = 1;
  let ang = 0.9;
  if (p.swingT >= 0) {
    side = p.swingSide;
    const u = Math.min(1, p.swingT / PLAYER.swingTime);
    ang = lerp(1.25, -1.45, 1 - (1 - u) * (1 - u));
  }
  const hx = x + side * 0.22;
  const hand = cam.project(hx, 1.05, z);
  const rh = cam.project(hx + side * 0.5 * Math.cos(ang), 1.05 + 0.15 * Math.cos(ang), z + 0.55 * Math.sin(ang));
  line(ctx, shoulder, hand, SKIN, 0.09 * s);
  line(ctx, hand, rh, '#222', 0.035 * s);
  ellipse(ctx, rh.x, rh.y, 0.13 * s, 0.16 * s, 'rgba(255,255,255,0.25)', '#222', Math.max(1.5, 0.03 * s));
  ctx.lineCap = 'butt';

  text(ctx, v.label, head.x, head.y - 0.32 * s, { size: Math.max(12, 0.16 * s), color: p.color, shadow: true });
  if (v.showTCue) {
    text(ctx, 'BACK TO THE T!', head.x, head.y - 0.55 * s, {
      size: Math.max(13, 0.15 * s),
      color: '#fff',
      shadow: true,
      alpha: 0.65 + 0.35 * Math.sin(time * 10),
    });
  }
  ctx.restore();
}

export function drawBall(ctx: CanvasRenderingContext2D, cam: Camera, ball: Ball, type: BallType, alpha: number, ghost: boolean): void {
  const b = ballPos(ball, alpha);
  const p = cam.project(b.x, b.y, b.z);
  const r = Math.max(4, BALL_VIS_RADIUS * p.scale);
  if (ghost) {
    ellipse(ctx, p.x, p.y, r + 2, r + 2, undefined, 'rgba(255,255,255,0.55)', 1.5);
    return;
  }
  ellipse(ctx, p.x, p.y, r, r, '#151515', 'rgba(255,255,255,0.35)', 1);
  const dr = Math.max(1.4, r * 0.32);
  if (type.dots === 2) {
    ellipse(ctx, p.x - dr * 1.1, p.y - r * 0.2, dr, dr, type.dotColor);
    ellipse(ctx, p.x + dr * 1.1, p.y - r * 0.2, dr, dr, type.dotColor);
  } else {
    ellipse(ctx, p.x, p.y - r * 0.2, dr, dr, type.dotColor);
  }
}

export function drawTrail(ctx: CanvasRenderingContext2D, cam: Camera, trail: { x: number; y: number; z: number }[]): void {
  if (trail.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = cam.project(trail[i - 1].x, trail[i - 1].y, trail[i - 1].z);
    const b = cam.project(trail[i].x, trail[i].y, trail[i].z);
    const t = i / trail.length;
    line(ctx, a, b, `rgba(255,255,255,${0.35 * t})`, Math.max(1, 0.06 * b.scale * t));
  }
  ctx.restore();
}
