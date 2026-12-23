import { roundRect, text } from '../engine/draw';
import type { Input } from '../engine/input';

/** A button you can tap or click: draws it and listens for it. `on` is a key to press for you, or what to do. */
export function button(ctx: CanvasRenderingContext2D, input: Input, x: number, y: number, w: number, h: number, label: string, on: string | (() => void), o: { primary?: boolean; size?: number } = {}): void {
  roundRect(ctx, x, y, w, h, 12, o.primary ? '#2f9a66' : 'rgba(40,50,78,0.92)', o.primary ? '#8df0bd' : 'rgba(255,255,255,0.35)');
  text(ctx, label, x + w / 2, y + h / 2, { size: o.size ?? 22, weight: '800' });
  input.zone(x, y, w, h, on);
}
