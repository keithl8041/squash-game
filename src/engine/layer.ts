import { VIEW_H, VIEW_W } from './view';

/** An offscreen canvas, for things worth painting once. */
export type Layer = { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: CanvasRenderingContext2D; scale: number };

/** Null where there is no canvas to be had (tests): draw straight to the screen instead. The size of the view unless told otherwise; `sharper` for something small and detailed. */
export function makeLayer(width = VIEW_W, height = VIEW_H, sharper = 1): Layer | null {
  const scale = Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1) * sharper;
  const w = Math.ceil(width * scale);
  const h = Math.ceil(height * scale);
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
