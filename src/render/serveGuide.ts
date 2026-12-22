import type { Camera } from '../engine/camera';
import { ellipse, poly, roundRect, text } from '../engine/draw';
import { clamp } from '../engine/math';
import { VIEW_W } from '../engine/view';
import { COURT, inServiceBox } from '../game/court';
import { LOOSE, TOSS_END, mistiming } from '../game/serve';
import { SHOT_LABEL, shotSpec, type ServeKind } from '../game/shots';

const GREEN = '#46d98a';
const AMBER = '#f2b632';
const RED = '#d8434a';
const BAR = { w: 250, h: 16 } as const;

/** What a serve's timing did, in plain words. */
export function serveVerdict(kind: ServeKind, miss: number): { title: string; effect: string; color: string } {
  if (miss === 0) return { title: 'PERFECT!', effect: 'They have to rush the return', color: GREEN };
  const early = miss < 0;
  if (Math.abs(miss) <= LOOSE) return { title: early ? 'A BIT EARLY' : 'A BIT LATE', effect: 'It\'s in, but no pressure on them', color: AMBER };
  const effect = early ? (kind === 'lobServe' ? 'Too high: likely out' : 'Floats up: an easy ball for them') : kind === 'lobServe' ? 'Sits up: an easy ball for them' : 'Too low: likely a fault';
  return { title: early ? 'TOO EARLY' : 'TOO LATE', effect, color: RED };
}

/** The service box to stay in: a faint tint, red once the server is out of it. */
export function drawServeBox(ctx: CanvasRenderingContext2D, cam: Camera, server: { x: number; z: number }, right: boolean): void {
  const ok = inServiceBox(server.x, server.z, right);
  const [x0, x1] = right ? [COURT.width - COURT.boxSize, COURT.width] : [0, COURT.boxSize];
  const [z0, z1] = [COURT.shortLineZ, COURT.shortLineZ + COURT.boxSize];
  ctx.save();
  ctx.globalAlpha = ok ? 0.12 : 0.35;
  poly(ctx, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => cam.project(x, 0.004, z)), ok ? '#5be49b' : '#ff2d2d');
  ctx.restore();
}

/** Where this serve is meant to land, and where it did. */
export function drawServeTarget(ctx: CanvasRenderingContext2D, cam: Camera, kind: ServeKind, right: boolean, landed: { x: number; z: number } | null, color: string): void {
  const spec = shotSpec(kind, right ? COURT.width - 1.3 : 1.3, COURT.shortLineZ + 0.4);
  // The corner serve comes off the far side wall and drops just beyond it.
  const at = spec.kind === 'aim' ? { x: spec.xLand, z: spec.zLand } : { x: right ? 0.7 : COURT.width - 0.7, z: 8.2 };
  const p = cam.project(at.x, 0.004, at.z);
  ellipse(ctx, p.x, p.y, 0.5 * p.scale, 0.27 * p.scale, 'rgba(70,217,138,0.16)', 'rgba(70,217,138,0.8)', 2);
  if (!landed) return;
  const l = cam.project(landed.x, 0.004, landed.z);
  ellipse(ctx, l.x, l.y, 0.14 * l.scale, 0.08 * l.scale, color, '#ffffff', 2);
}

/**
 * The serve meter, on the floor behind the server's box: a needle runs along
 * as the ball rises and falls; tap while it's in the green. Once struck it
 * stops where you hit, with what that did.
 */
export function drawServeMeter(ctx: CanvasRenderingContext2D, cam: Camera, right: boolean, kind: ServeKind, t: number, assist: number, struck: { miss: number } | null, alpha = 1): void {
  const mid = cam.project(right ? COURT.width - COURT.boxSize / 2 : COURT.boxSize / 2, 0, COURT.shortLineZ + COURT.boxSize + 0.45);
  const x = clamp(mid.x - BAR.w / 2, 20, VIEW_W - BAR.w - 20);
  const y = mid.y;
  const v = struck ? serveVerdict(kind, struck.miss) : null;
  ctx.save();
  ctx.globalAlpha = alpha;
  roundRect(ctx, x - 14, y - 12, BAR.w + 28, v ? 80 : 56, 10, 'rgba(10,14,26,0.88)', v?.color);
  // The bar, coloured by what a hit at that moment would do.
  const cells = 50;
  for (let i = 0; i < cells; i++) {
    const m = Math.abs(mistiming(kind, ((i + 0.5) / cells) * TOSS_END, assist));
    ctx.fillStyle = m === 0 ? GREEN : m <= LOOSE ? AMBER : RED;
    ctx.fillRect(x + (i * BAR.w) / cells, y, BAR.w / cells + 0.5, BAR.h);
  }
  const nx = x + BAR.w * clamp(t / TOSS_END, 0, 1);
  ctx.fillStyle = '#0a0e1a';
  ctx.fillRect(nx - 4, y - 6, 8, BAR.h + 12);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(nx - 2, y - 5, 4, BAR.h + 10);
  if (v) {
    text(ctx, `${SHOT_LABEL[kind]}: ${v.title}`, x + BAR.w / 2, y + 34, { size: 17, color: v.color, weight: '800' });
    text(ctx, v.effect, x + BAR.w / 2, y + 55, { size: 14, color: '#ffffff', weight: '600' });
  } else text(ctx, `${SHOT_LABEL[kind]}: tap in the green`, x + BAR.w / 2, y + 32, { size: 14, color: '#ffffff', weight: '700' });
  ctx.restore();
}
