import { text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';

/** How far the panel's edges lean (px). */
const LEAN = 220;
/** The panel covers everything between these points of the wipe. */
const COVERED = 0.35;
const UNCOVERS = 0.65;

const ease = (u: number) => u * u * (3 - 2 * u);

/**
 * A TV wipe: a slanted panel sweeps in from the left, covers the screen (cut
 * to the other picture at k = 0.5) and sweeps off to the right. `k` runs 0..1.
 */
export function drawWipe(ctx: CanvasRenderingContext2D, k: number, title = '', sub = ''): void {
  const w = VIEW_W + 2 * LEAN;
  const x = k < COVERED ? -w + (w - LEAN) * ease(k / COVERED)
    : k <= UNCOVERS ? -LEAN
    : -LEAN + w * ease(Math.min(1, (k - UNCOVERS) / (1 - UNCOVERS)));
  const panel = (from: number, to: number, fill: string) => {
    ctx.beginPath();
    ctx.moveTo(from + LEAN, 0);
    ctx.lineTo(to, 0);
    ctx.lineTo(to - LEAN, VIEW_H);
    ctx.lineTo(from, VIEW_H);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  ctx.save();
  // A bright edge either side, outside the part that has to cover the screen.
  panel(x - 46, x + w + 46, '#ffd23a');
  panel(x - 18, x + w + 18, '#5be49b');
  panel(x, x + w, '#10182c');
  if (title) {
    // The words stay put; the panel uncovers and covers them.
    ctx.clip();
    text(ctx, title, VIEW_W / 2, VIEW_H / 2 - (sub ? 18 : 0), { size: 72, weight: '900', color: '#ffffff' });
    if (sub) text(ctx, sub, VIEW_W / 2, VIEW_H / 2 + 46, { size: 30, weight: '700', color: '#ffd23a' });
  }
  ctx.restore();
}
