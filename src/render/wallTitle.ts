import type { Camera } from '../engine/camera';
import type { Pt } from '../engine/draw';
import { mulberry32 } from '../engine/math';
import { COURT } from '../game/court';

/**
 * "BACK TO THE T", painted on the front wall like a sign-writer's brush
 * lettering. The letters are strokes of our own (no fonts), in the club's
 * plum and yellow, laid out in metres on the wall.
 */

type Stroke = readonly (readonly [number, number])[];

/** Letters as brush strokes in a box one unit high. Three points or more make a curve. */
const LETTERS: Readonly<Record<string, { w: number; strokes: readonly Stroke[] }>> = {
  B: { w: 0.66, strokes: [[[0.04, 1.02], [0, -0.02]], [[-0.06, 0.98], [0.42, 1.06], [0.62, 0.78], [0.42, 0.54], [0.08, 0.53]], [[0.08, 0.53], [0.56, 0.55], [0.72, 0.24], [0.44, -0.04], [-0.06, 0.02]]] },
  A: { w: 0.7, strokes: [[[-0.04, -0.03], [0.36, 1.04]], [[0.36, 1.04], [0.68, -0.04]], [[0.1, 0.32], [0.62, 0.36]]] },
  C: { w: 0.62, strokes: [[[0.64, 0.82], [0.46, 1.04], [0.14, 0.92], [0, 0.5], [0.1, 0.08], [0.4, -0.05], [0.66, 0.16]]] },
  K: { w: 0.66, strokes: [[[0.04, 1.03], [0, -0.03]], [[0.64, 1.02], [0.3, 0.62], [0.04, 0.44]], [[0.22, 0.58], [0.44, 0.24], [0.7, -0.05]]] },
  T: { w: 0.66, strokes: [[[-0.06, 0.95], [0.3, 1.0], [0.72, 1.04]], [[0.35, 1.0], [0.31, -0.04]]] },
  O: { w: 0.72, strokes: [[[0.4, 1.03], [0.08, 0.9], [0, 0.46], [0.16, 0.02], [0.46, -0.02], [0.7, 0.32], [0.68, 0.78], [0.4, 1.03], [0.24, 1.0]]] },
  H: { w: 0.66, strokes: [[[0.05, 1.02], [0, -0.03]], [[0.66, 1.04], [0.62, -0.02]], [[0.02, 0.48], [0.64, 0.54]]] },
  E: { w: 0.54, strokes: [[[0.56, 1.0], [0.06, 0.98]], [[0.05, 1.0], [0, 0.0]], [[0.02, 0.52], [0.46, 0.55]], [[-0.02, 0.02], [0.56, 0.0]]] },
};
const GAP = 0.2;
const SPACE = 0.36;
const SLANT = 0.16;
/** The words climb a little, left to right. */
const CLIMB = 0.035;

const PLUM = '#54264f';
const YELLOW = '#ffc407';
const RED = '#c8102e';

interface Line {
  text: string;
  /** Left edge, baseline and letter height on the wall (m). */
  x: number;
  y: number;
  h: number;
  color: string;
}

const LINES: readonly Line[] = [
  { text: 'BACK TO', x: 0.5, y: 2.86, h: 0.98, color: PLUM },
  { text: 'THE', x: 1.02, y: 1.18, h: 1.05, color: PLUM },
  { text: 'T', x: 3.85, y: 0.92, h: 1.62, color: RED },
];
/** A flourish under the words, from left to right. */
const SWOOSH: Stroke = [[0.75, 0.82], [2.2, 0.98], [3.7, 0.78], [5.75, 1.08]];

interface Painted {
  pts: [number, number][];
  size: number;
  color: string;
}

/** A stroke as closely spaced points: Catmull-Rom through three or more. */
function smooth(s: Stroke): [number, number][] {
  if (s.length < 3) return s.map(([x, y]) => [x, y]);
  const out: [number, number][] = [];
  const at = (i: number) => s[Math.min(s.length - 1, Math.max(0, i))];
  for (let i = 0; i < s.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let j = 0; j < 6; j++) {
      const t = j / 6;
      const f = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
      out.push([f(0), f(1)]);
    }
  }
  const last = s[s.length - 1];
  out.push([last[0], last[1]]);
  return out;
}

const PAINTED: readonly Painted[] = [
  { pts: smooth(SWOOSH), size: 0.09, color: YELLOW },
  ...LINES.flatMap((l) => {
    const out: Painted[] = [];
    let x = 0;
    for (const c of l.text) {
      if (c === ' ') {
        x += SPACE;
        continue;
      }
      const { w, strokes } = LETTERS[c];
      for (const s of strokes) {
        out.push({
          pts: smooth(s).map(([sx, sy]) => [l.x + (x + sx + sy * SLANT) * l.h, l.y + sy * l.h + CLIMB * (x + sx) * l.h]),
          size: l.h * 0.17,
          color: l.color,
        });
      }
      x += w + GAP;
    }
    return out;
  }),
];

/**
 * The other version: a quick spray-can tag. One muted colour, smaller, with
 * soft edges, overspray and a few drips. Angular letters, run close together.
 */
const TAG: Readonly<Record<string, { w: number; strokes: readonly Stroke[] }>> = {
  B: { w: 0.5, strokes: [[[0.1, 1.08], [0, -0.06]], [[-0.1, 0.94], [0.34, 1.08], [0.52, 0.84], [0.1, 0.52], [0.56, 0.36], [0.4, 0.02], [-0.12, 0.04]]] },
  A: { w: 0.52, strokes: [[[-0.06, -0.12], [0.3, 1.1], [0.36, 1.06], [0.52, -0.04]], [[0.0, 0.3], [0.62, 0.42]]] },
  C: { w: 0.46, strokes: [[[0.54, 0.86], [0.34, 1.04], [0.04, 0.62], [0.06, 0.12], [0.3, -0.04], [0.58, 0.16]]] },
  K: { w: 0.52, strokes: [[[0.08, 1.12], [0.0, -0.1]], [[0.62, 1.08], [0.08, 0.46], [0.14, 0.44], [0.7, -0.16]]] },
  T: { w: 0.5, strokes: [[[-0.12, 0.9], [0.24, 0.98], [0.66, 1.06]], [[0.3, 1.02], [0.22, -0.08]]] },
  O: { w: 0.5, strokes: [[[0.36, 1.0], [0.04, 0.66], [0.06, 0.14], [0.32, 0.0], [0.54, 0.4], [0.46, 0.88], [0.24, 1.02]]] },
  H: { w: 0.5, strokes: [[[0.08, 1.06], [0.0, -0.08]], [[0.54, 1.12], [0.46, -0.14]], [[-0.06, 0.44], [0.6, 0.6]]] },
  E: { w: 0.42, strokes: [[[0.52, 1.02], [0.08, 0.92], [0.02, 0.5], [0.0, 0.04], [0.48, 0.0]], [[0.0, 0.5], [0.42, 0.58]]] },
};
/** The club's plum, faded. */
const TAG_COLOR = '96,52,92';
const TAG_LINES = [
  { text: 'BACK TO', x: 1.4, y: 3.12, h: 0.76 },
  { text: 'THE', x: 1.95, y: 2.2, h: 0.64 },
] as const;
const TAG_SIZE = 0.085;

interface Tag {
  strokes: [number, number][][];
  /** Paint running down: from, and how far. */
  drips: [number, number, number][];
  specks: [number, number, number][];
}

const TAGGED: Tag = (() => {
  const strokes: [number, number][][] = [];
  for (const l of TAG_LINES) {
    let x = 0;
    [...l.text].forEach((c, n) => {
      if (c === ' ') {
        x += 0.42;
        return;
      }
      // No two letters sit quite level.
      const bob = [0, 0.05, -0.04, 0.03, 0, 0.06, -0.03][n % 7];
      const { w, strokes: ss } = TAG[c];
      for (const s of ss) strokes.push(smooth(s).map(([sx, sy]) => [l.x + (x + sx + sy * 0.2) * l.h, l.y + (sy + bob + 0.05 * (x + sx)) * l.h]));
      x += w + 0.13;
    });
  }
  // The last T, bigger, with a long bar; then a quick underline.
  const stem = smooth([[4.1, 2.93], [4.0, 2.5], [3.9, 2.0]]);
  const under = smooth([[1.75, 1.98], [2.5, 2.05], [3.45, 1.97]]);
  strokes.push(smooth([[3.55, 2.78], [4.1, 2.92], [4.72, 3.02]]), stem, under);
  // Paint runs from where the can lingered: the foot of the T, the underline, the first stroke of the B.
  const from = (s: [number, number][], k: number, len: number): [number, number, number] => [...s[Math.round(k * (s.length - 1))], len];
  const drips: Tag['drips'] = [from(stem, 1, 0.5), from(under, 0.35, 0.34), from(under, 0.8, 0.2), from(strokes[0], 1, 0.28)];
  const r = mulberry32(0x7a6);
  const specks: Tag['specks'] = [];
  for (let i = 0; i < 90; i++) {
    const s = strokes[Math.floor(r() * strokes.length)];
    const [x, y] = s[Math.floor(r() * s.length)];
    const [a, d] = [r() * Math.PI * 2, 0.05 + 0.2 * r() * r()];
    specks.push([x + Math.cos(a) * d, y + Math.sin(a) * d, 0.006 + 0.012 * r()]);
  }
  return { strokes, drips, specks };
})();

export type WallTitleStyle = 'tag' | 'brush';
/** Which of the two is on the wall. */
const STYLE: WallTitleStyle = 'tag';

function drawTag(ctx: CanvasRenderingContext2D, cam: Camera, rgb: string): void {
  const scale = cam.project(COURT.width / 2, 2.4, 0).scale;
  const at = (x: number, y: number) => cam.project(x, y, 0.004);
  const path = (pts: readonly (readonly [number, number])[], width: number, alpha: number) => {
    ctx.strokeStyle = `rgba(${rgb},${alpha})`;
    ctx.lineWidth = width * scale;
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const q = at(x, y);
      if (i) ctx.lineTo(q.x, q.y);
      else ctx.moveTo(q.x, q.y);
    });
    ctx.stroke();
  };
  // Haze round the line, its soft edge, then the solid middle.
  for (const [w, a] of [[3.4, 0.05], [2.2, 0.09], [1.35, 0.3], [0.95, 0.8]]) for (const s of TAGGED.strokes) path(s, TAG_SIZE * w, a);
  for (const [x, y, len] of TAGGED.drips) {
    path([[x, y], [x, y - len]], TAG_SIZE * 0.26, 0.6);
    const end = at(x, y - len);
    ctx.fillStyle = `rgba(${rgb},0.7)`;
    ctx.beginPath();
    ctx.arc(end.x, end.y, TAG_SIZE * 0.22 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(${rgb},0.45)`;
  for (const [x, y, size] of TAGGED.specks) {
    const p = at(x, y);
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.4, size * scale), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Everything the lettering covers on the wall (m): for tests, as it must stay on the wall. */
export function wallTitleBounds(style: WallTitleStyle): { x0: number; x1: number; y0: number; y1: number } {
  const all: { pts: readonly (readonly [number, number])[]; size: number }[] =
    style === 'brush' ? [...PAINTED] : [...TAGGED.strokes.map((pts) => ({ pts, size: TAG_SIZE })), ...TAGGED.drips.map(([x, y, len]) => ({ pts: [[x, y - len] as const], size: TAG_SIZE }))];
  const xs = all.flatMap((p) => p.pts.flatMap(([x]) => [x - p.size, x + p.size]));
  const ys = all.flatMap((p) => p.pts.flatMap(([, y]) => [y - p.size, y + p.size]));
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/** Put the title on the front wall; `alpha` 0..1 (it fades off as a game starts). */
export function drawWallTitle(ctx: CanvasRenderingContext2D, cam: Camera, alpha = 1, style: WallTitleStyle = STYLE, rgb = TAG_COLOR): void {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (style === 'tag') drawTag(ctx, cam, rgb);
  else drawBrush(ctx, cam);
  ctx.restore();
}

function drawBrush(ctx: CanvasRenderingContext2D, cam: Camera): void {
  const scale = cam.project(COURT.width / 2, 2.4, 0).scale;
  const stroke = (p: Painted, color: string, width: number, dx = 0, dy = 0) => {
    const pts: Pt[] = p.pts.map(([x, y]) => cam.project(x + dx, y + dy, 0.004));
    ctx.strokeStyle = color;
    ctx.lineWidth = width * scale;
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.stroke();
  };
  // A yellow edge thrown down and to the right behind every letter, then the letters, then a wet highlight.
  for (const p of PAINTED) if (p.color !== YELLOW) stroke(p, YELLOW, p.size * 1.12, 0.055, -0.06);
  for (const p of PAINTED) stroke(p, p.color, p.size);
  for (const p of PAINTED) if (p.color !== YELLOW) stroke(p, 'rgba(255,255,255,0.22)', p.size * 0.2, -0.03, 0.03);
}
