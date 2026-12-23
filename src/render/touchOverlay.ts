import { ellipse, text } from '../engine/draw';
import { BUTTONS, STICK_R, type TouchButton, type TouchControls } from '../engine/touch';

const STYLE: Record<TouchButton, { label: string; color: string; size: number }> = {
  hard: { label: 'HARD', color: '255,122,47', size: 25 },
  soft: { label: 'SOFT', color: '61,139,255', size: 25 },
  dive: { label: 'DIVE', color: '91,228,155', size: 17 },
};

/** The stick where the left thumb is, and the shot buttons: see-through, brighter while pressed. */
export function drawTouchControls(ctx: CanvasRenderingContext2D, t: TouchControls): void {
  for (const b of ['hard', 'soft', 'dive'] as const) {
    const { dx, dy, r } = BUTTONS[b];
    const { label, color, size } = STYLE[b];
    const on = t.isHeld(b);
    const x = t.at.x + dx;
    const y = t.at.y + dy;
    ellipse(ctx, x, y, on ? r * 0.94 : r, on ? r * 0.94 : r, `rgba(${color},${on ? 0.65 : 0.26})`, `rgba(255,255,255,${on ? 0.95 : 0.55})`, 3);
    text(ctx, label, x, y, { size, weight: '900', color: '#ffffff', shadow: true, alpha: on ? 1 : 0.85 });
  }
  const s = t.stick;
  if (!s) return;
  ellipse(ctx, s.ox, s.oy, STICK_R, STICK_R, 'rgba(255,255,255,0.1)', 'rgba(255,255,255,0.45)', 3);
  const d = Math.max(1, Math.hypot(s.x - s.ox, s.y - s.oy) / STICK_R);
  ellipse(ctx, s.ox + (s.x - s.ox) / d, s.oy + (s.y - s.oy) / d, 34, 34, 'rgba(255,255,255,0.55)', '#ffffff', 2);
}

/** Held upright: the court would be a thin strip, so ask for a turn. Drawn in screen pixels. */
export function drawTurnPhone(ctx: CanvasRenderingContext2D, w: number, h: number, time: number): void {
  ctx.fillStyle = '#0b0f1a';
  ctx.fillRect(0, 0, w, h);
  const u = w / 10;
  ctx.save();
  ctx.translate(w / 2, h * 0.42);
  // Tips over onto its side, waits, and does it again.
  ctx.rotate((-Math.PI / 2) * Math.min(1, Math.max(0, (time % 2.4) - 0.5)));
  ctx.lineWidth = u * 0.16;
  ctx.strokeStyle = '#5be49b';
  ctx.strokeRect(-u, -u * 1.9, u * 2, u * 3.8);
  ctx.restore();
  text(ctx, 'Turn your phone sideways', w / 2, h * 0.68, { size: u * 0.68, weight: '800' });
}

