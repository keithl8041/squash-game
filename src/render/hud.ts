import type { Camera } from '../engine/camera';
import { ellipse, poly, roundRect, text } from '../engine/draw';
import { VIEW_W } from '../engine/view';
import { COURT } from '../game/court';
import { formatScore, type DrillRunner, type DrillTarget } from '../game/drills';
import type { BallType } from '../game/ballTypes';
import type { Match } from '../game/match';
import type { Player } from '../game/player';

export function tControlPct(p: Player): number | null {
  return p.stats.chances > 0 ? p.stats.onT / p.stats.chances : null;
}

export function drawBallBadge(ctx: CanvasRenderingContext2D, type: BallType, x: number, y: number, r: number): void {
  ellipse(ctx, x, y, r, r, '#151515', 'rgba(255,255,255,0.4)', 1.5);
  const dr = r * 0.3;
  if (type.dots === 2) {
    ellipse(ctx, x - dr * 1.2, y - r * 0.15, dr, dr, type.dotColor);
    ellipse(ctx, x + dr * 1.2, y - r * 0.15, dr, dr, type.dotColor);
  } else {
    ellipse(ctx, x, y - r * 0.15, dr, dr, type.dotColor);
  }
}

function playerPanel(ctx: CanvasRenderingContext2D, p: Player, score: number, serving: boolean, x: number, alignRight: boolean): void {
  const w = 300;
  const left = alignRight ? x - w : x;
  roundRect(ctx, left, 10, w, 52, 10, 'rgba(10,14,26,0.78)');
  ctx.fillStyle = p.color;
  ctx.fillRect(alignRight ? left + w - 6 : left, 10, 6, 52);

  const nameX = alignRight ? left + w - 20 : left + 20;
  text(ctx, p.name, nameX, 28, { size: p.name.length > 8 ? 14 : 18, align: alignRight ? 'right' : 'left', color: p.color });
  if (serving) {
    text(ctx, '● SERVING', nameX, 49, { size: 11, align: alignRight ? 'right' : 'left', color: '#ffd23a', weight: '600' });
  }

  const scoreX = alignRight ? left + 40 : left + w - 40;
  text(ctx, String(score), scoreX, 37, { size: 34, weight: '800' });

  // T-control meter
  const pct = tControlPct(p);
  const mx = alignRight ? left + 80 : left + w - 170;
  text(ctx, 'T', mx - 12, 38, { size: 12, color: '#9aa4bf' });
  roundRect(ctx, mx, 33, 90, 10, 5, 'rgba(255,255,255,0.12)');
  if (pct !== null && pct > 0) roundRect(ctx, mx, 33, Math.max(10, 90 * pct), 10, 5, '#5be49b');
  text(ctx, pct === null ? '--' : `${Math.round(pct * 100)}%`, mx + 45, 52, { size: 10, color: '#9aa4bf', weight: '600' });
}

/** `warmth`: 0 cold .. 1 warm ball (shown as a thin bar until it's warm). */
export function drawHud(ctx: CanvasRenderingContext2D, players: Player[], match: Match, type: BallType, warmth = 1): void {
  playerPanel(ctx, players[0], match.scores[0], match.server === 0, 14, false);
  playerPanel(ctx, players[1], match.scores[1], match.server === 1, VIEW_W - 14, true);
  // The ball and the scoring go under the left-hand score: the middle of the screen is front wall.
  const mid = 14 + 90;
  roundRect(ctx, mid - 90, 68, 220, 48, 10, 'rgba(10,14,26,0.78)');
  drawBallBadge(ctx, type, mid - 58, 92, 13);
  text(ctx, type.name.toUpperCase(), mid - 32, 84, { size: 14, align: 'left' });
  const temp = warmth >= 1 ? '' : warmth < 0.5 ? '  ·  cold ball' : '  ·  warming up';
  const games = match.gamesToWin > 1 ? `games ${match.games[0]}-${match.games[1]}  ·  ` : '';
  const to = match.scoring === 'english' ? `to ${match.pointsToWin}, hand-in` : `first to ${match.pointsToWin}`;
  text(ctx, `${games}${to}${temp}`, mid - 32, 102, { size: 11, align: 'left', color: '#9aa4bf', weight: '600' });
  if (warmth < 1) {
    roundRect(ctx, mid - 80, 112, 200, 3, 1.5, 'rgba(255,255,255,0.12)');
    roundRect(ctx, mid - 80, 112, Math.max(3, 200 * warmth), 3, 1.5, warmth < 0.5 ? '#6cc5ff' : '#ff9a3c');
  }
}

export interface Banner {
  title: string;
  sub: string;
  color: string;
  age: number;
}

export function drawBanner(ctx: CanvasRenderingContext2D, b: Banner, y: number): void {
  const pop = Math.min(1, b.age / 0.12);
  ctx.save();
  ctx.globalAlpha = Math.min(1, b.age / 0.08);
  ctx.translate(VIEW_W / 2, y);
  ctx.scale(0.7 + 0.3 * pop, 0.7 + 0.3 * pop);
  roundRect(ctx, -220, -44, 440, 88, 14, 'rgba(10,14,26,0.85)', b.color);
  text(ctx, b.title, 0, -12, { size: 38, weight: '900', color: b.color });
  text(ctx, b.sub, 0, 24, { size: 16, weight: '600', color: '#dfe4f2' });
  ctx.restore();
}

/** Drill scoreboard: name, rep count, score so far (or the clock for ghosting). */
export function drawDrillHud(ctx: CanvasRenderingContext2D, d: DrillRunner, type: BallType): void {
  roundRect(ctx, VIEW_W / 2 - 260, 10, 520, 52, 10, 'rgba(10,14,26,0.78)');
  text(ctx, d.def.name.toUpperCase(), VIEW_W / 2 - 240, 28, { size: 16, align: 'left' });
  const sub = d.def.id === 'ghost' ? 'no ball' : `${type.name} ball`;
  text(ctx, sub, VIEW_W / 2 - 240, 49, { size: 11, align: 'left', color: '#9aa4bf', weight: '600' });
  const rep = Math.min(d.rep + 1, d.reps);
  text(ctx, `${rep} / ${d.reps}`, VIEW_W / 2 + 40, 36, { size: 22, weight: '800' });
  const score = d.def.scoring === 'time' ? formatScore(d.def, d.time, 0) : formatScore(d.def, d.score, d.maxScore);
  text(ctx, score, VIEW_W / 2 + 240, 36, { size: 24, align: 'right', weight: '800', color: '#5be49b' });
}

/** Floor guides for drills: the target zone for the shot, or the ghosting spot. */
export function drawDrillTargets(ctx: CanvasRenderingContext2D, cam: Camera, targets: DrillTarget[], time: number): void {
  ctx.save();
  for (const t of targets) {
    if (t.kind === 'zone') {
      const z1 = Math.max(0.02, t.z);
      const z2 = Math.min(COURT.length - 0.02, t.z2 ?? t.z);
      ctx.globalAlpha = 0.16;
      poly(ctx, [cam.project(0, 0.002, z1), cam.project(COURT.width, 0.002, z1), cam.project(COURT.width, 0.002, z2), cam.project(0, 0.002, z2)], '#5be49b');
      ctx.globalAlpha = 0.6;
      poly(ctx, [cam.project(0, 0.003, z1), cam.project(COURT.width, 0.003, z1)], undefined, '#5be49b', 2);
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(time * 8);
      const ring = [];
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        ring.push(cam.project(t.x + Math.cos(a) * 0.45, 0.002, t.z + Math.sin(a) * 0.45));
      }
      ctx.globalAlpha = 0.25 + 0.25 * pulse;
      poly(ctx, ring, '#ffd23a');
      ctx.globalAlpha = 0.9;
      poly(ctx, ring, undefined, '#ffd23a', 3);
    }
  }
  ctx.restore();
}
