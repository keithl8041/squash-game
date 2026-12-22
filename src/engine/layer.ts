import { VIEW_H, VIEW_W } from './view';

/** An offscreen canvas the size of the view, for things worth painting once. */
export type Layer = { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: CanvasRenderingContext2D; scale: number };

/** Null where there is no canvas to be had (tests): draw straight to the screen instead. */
export function makeLayer(): Layer | null {
  const scale = Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1);
  const w = Math.round(VIEW_W * scale);
  const h = Math.round(VIEW_H * scale);
  let canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(w, h);
  else if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
  if (!canvas || !ctx) return null;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return { canvas, ctx, scale };
}
