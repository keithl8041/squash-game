import type { V3 } from './rig';
import { line, poly, type Pt } from '../engine/draw';

/** A racquet's colours. Made-up designs, no real brands. */
export interface Racquet {
  frame: string;
  /** Second frame colour: the tip and the shoulders of the head. */
  accent: string;
  strings: string;
  /** Overgrip, wound in two colours. */
  grip: [string, string];
}

export const RACQUETS: readonly Racquet[] = [
  { frame: '#12c2b0', accent: '#ff3d9a', strings: '#ffffff', grip: ['#ff3d9a', '#fff04a'] },
  { frame: '#7b2ff2', accent: '#c6ff2e', strings: '#fff04a', grip: ['#c6ff2e', '#1c1c28'] },
  { frame: '#1c1f2b', accent: '#ff5a1f', strings: '#ff8a3a', grip: ['#ff5a1f', '#35e0ff'] },
  { frame: '#e8202f', accent: '#ffffff', strings: '#ffffff', grip: ['#35e0ff', '#ffffff'] },
  { frame: '#1f5bff', accent: '#ffe02e', strings: '#d8f3ff', grip: ['#ffe02e', '#ff3d9a'] },
  { frame: '#1c1f2b', accent: '#39ff88', strings: '#39ff88', grip: ['#39ff88', '#a03cff'] },
  { frame: '#ff4fb0', accent: '#2b2f77', strings: '#ffffff', grip: ['#2b2f77', '#7dffea'] },
  { frame: '#f4c400', accent: '#1c1f2b', strings: '#1c1f2b', grip: ['#e8202f', '#1f5bff'] },
];

/** A racquet nobody else can have. */
const OWN: Readonly<Record<string, Racquet>> = {
  ALEX: { frame: '#16171c', accent: '#f2d21b', strings: '#e9ecef', grip: ['#1b1c22', '#f2d21b'] },
};

/** Everyone keeps the same racquet for life, and two players on court never share one. */
export function racquetFor(name: string, id: number, dealt?: number): Racquet {
  if (Object.hasOwn(OWN, name)) return OWN[name];
  return RACQUETS[(dealt ?? usual(name, id)) % RACQUETS.length];
}

/** For someone up against a racquet that's been picked: theirs, or a different one if it's the same. */
export function racquetAgainst(name: string, id: number, picked: number): number {
  const theirs = usual(name, id);
  return theirs === picked ? (theirs + 2) % RACQUETS.length : theirs;
}

function usual(name: string, id: number): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h % (RACQUETS.length / 2)) * 2 + (id % 2);
}

/**
 * Half of a teardrop head: [distance from the hand, half width] in metres,
 * tip to throat. The sides run straight down into the shaft with no bridge,
 * so the strings fill the throat. About 69 cm from butt to tip.
 */
export const HALF: [number, number][] = [
  [0.612, 0], [0.606, 0.035], [0.59, 0.063], [0.56, 0.086], [0.52, 0.099], [0.475, 0.101],
  [0.43, 0.092], [0.385, 0.075], [0.34, 0.056], [0.295, 0.036], [0.255, 0.018], [0.225, 0.008],
];
const TIP_POINTS = 4;
const THROAT = 0.225;
const GRIP_FROM = -0.085;
const GRIP_TO = 0.115;
const WRAPS = 7;
/** Below this many pixels a metre the strings would only be a smear. */
const STRINGS_AT = 45;

/** Half width of the string bed at a distance from the hand. */
export function halfWidthAt(d: number): number {
  for (let i = 1; i < HALF.length; i++) {
    const [d0, w0] = HALF[i - 1];
    const [d1, w1] = HALF[i];
    if (d <= d0 && d >= d1) return w0 + ((w1 - w0) * (d0 - d)) / (d0 - d1);
  }
  return 0;
}

export function drawRacquet(
  ctx: CanvasRenderingContext2D,
  P: (v: V3) => Pt & { scale: number },
  hand: V3,
  dir: V3,
  side: V3,
  r: Racquet,
): void {
  const at = (d: number, w: number) =>
    P([hand[0] + dir[0] * d + side[0] * w, hand[1] + dir[1] * d + side[1] * w, hand[2] + dir[2] * d + side[2] * w]);
  const s = at(0.4, 0).scale;
  const right = HALF.map(([d, w]) => at(d, w));
  const left = HALF.map(([d, w]) => at(d, -w));

  // String bed.
  ctx.save();
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * 0.16;
  poly(ctx, [...right, ...[...left].reverse()], r.strings);
  if (s > STRINGS_AT) {
    ctx.globalAlpha = alpha * 0.6;
    ctx.strokeStyle = r.strings;
    ctx.lineWidth = Math.max(0.5, 0.005 * s);
    ctx.beginPath();
    for (const w of [-0.066, -0.033, 0, 0.033, 0.066]) {
      // Each main runs from the tip end down to where the taper meets it.
      let top = 0.6;
      while (top > 0.47 && halfWidthAt(top) < Math.abs(w)) top -= 0.01;
      let low = 0.25;
      while (low < 0.47 && halfWidthAt(low) < Math.abs(w)) low += 0.01;
      const a = at(top, w);
      const b = at(low, w);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    for (let d = 0.33; d < 0.6; d += 0.036) {
      const w = halfWidthAt(d);
      const a = at(d, -w);
      const b = at(d, w);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Frame, then the second colour over the tip and shoulders.
  const w = Math.max(1.6, 0.021 * s);
  const path = (pts: Pt[], color: string, width: number) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  ctx.lineJoin = 'round';
  line(ctx, at(GRIP_TO, 0), at(THROAT, 0), r.frame, w * 1.15);
  path([...[...left].reverse(), ...right], r.frame, w);
  path([...left.slice(0, TIP_POINTS).reverse(), ...right.slice(0, TIP_POINTS)], r.accent, w * 1.1);
  path(right.slice(8, 11), r.accent, w * 1.05);
  path(left.slice(8, 11), r.accent, w * 1.05);
  ctx.lineJoin = 'miter';

  // Grip: one colour, with the other wound round it.
  const g = Math.max(2.2, 0.036 * s);
  line(ctx, at(GRIP_FROM, 0), at(GRIP_TO, 0), r.grip[0], g);
  const step = (GRIP_TO - GRIP_FROM) / WRAPS;
  for (let i = 0; i < WRAPS; i++) {
    const d = GRIP_FROM + (i + 0.35) * step;
    line(ctx, at(d, -0.009), at(d + step * 0.35, 0.009), r.grip[1], g * 0.42);
  }
}
