import { ellipse, roundRect, text } from '../engine/draw';
import { VIEW_W } from '../engine/view';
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

export function drawHud(ctx: CanvasRenderingContext2D, players: Player[], match: Match, type: BallType): void {
  playerPanel(ctx, players[0], match.scores[0], match.server === 0, 14, false);
  playerPanel(ctx, players[1], match.scores[1], match.server === 1, VIEW_W - 14, true);
  roundRect(ctx, VIEW_W / 2 - 90, 10, 180, 52, 10, 'rgba(10,14,26,0.78)');
  drawBallBadge(ctx, type, VIEW_W / 2 - 58, 36, 13);
  text(ctx, type.name.toUpperCase(), VIEW_W / 2 + 14, 30, { size: 14 });
  text(ctx, `first to ${match.pointsToWin}`, VIEW_W / 2 + 14, 48, { size: 11, color: '#9aa4bf', weight: '600' });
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
