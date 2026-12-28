import { makeLayer, type Layer } from '../engine/layer';
import { mix as roll } from '../game/reactions';

/**
 * Pickles, the club dog, drawn from photographs: a scruffy white terrier with
 * a long back flecked with grey, dark folded ears set high, tan from the ears
 * down past the eyes with a broad white blaze between, a big black nose and a
 * beard. Lying down, head to the right and looking at us.
 */
export interface DogMood {
  /** Seconds, for breathing and wagging. */
  time: number;
  /** How far up the head is: 0 asleep with chin on paws, 1 watching. */
  up: number;
  mood: 'calm' | 'pleased' | 'sulking';
}

type P = readonly [number, number];

const COAT = '#e9e1d4';
const LIGHT = '#f8f3ea';
const SHADE = '#b3a696';
const TAN = '#b9794a';
const TAN_DARK = '#8f5733';
const EAR = '#341d14';
const EAR_LIT = '#6a3d25';
const INK = '#15100f';

/** A closed curve that passes near each point, rounding the corners off. */
function curve(ctx: CanvasRenderingContext2D, pts: readonly P[]): void {
  const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = pts.length;
  ctx.beginPath();
  ctx.moveTo(...mid(pts[n - 1], pts[0]));
  pts.forEach((p, i) => ctx.quadraticCurveTo(p[0], p[1], ...mid(p, pts[(i + 1) % n])));
  ctx.closePath();
}

function shape(ctx: CanvasRenderingContext2D, pts: readonly P[], fill: string | CanvasGradient): void {
  curve(ctx, pts);
  ctx.fillStyle = fill;
  ctx.fill();
}

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, turn = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Tufts of hair, all in one go: from, and how far to the tip. `width` at the root. */
function hairs(ctx: CanvasRenderingContext2D, list: readonly (readonly [number, number, number, number])[], color: string, width: number, alpha = 1): void {
  ctx.beginPath();
  for (const [x, y, dx, dy] of list) {
    const l = Math.hypot(dx, dy) || 1;
    const [nx, ny] = [(-dy / l) * width * 0.5, (dx / l) * width * 0.5];
    ctx.moveTo(x + nx, y + ny);
    ctx.quadraticCurveTo(x + dx * 0.6 + nx, y + dy * 0.4 + ny, x + dx, y + dy);
    ctx.quadraticCurveTo(x + dx * 0.6 - nx, y + dy * 0.4 - ny, x - nx, y - ny);
  }
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** The box he fits in (m from the floor under his middle), tail, ears and shadow and all. */
const BOX = { left: -0.68, right: 0.68, top: 0.62, bottom: 0.1 } as const;
/** Steps in a breath, in a head coming up, and in a wag: finer than you can see at his size. */
const [BREATHS, LIFTS, WAGS] = [4, 10, 12];
const BREATH = 1.6;
const WAG = 14;

/**
 * There's a lot of hair on him, so he's painted onto a layer of his own and
 * only again when he's moved.
 */
export class Dog {
  private layer: Layer | null | undefined;
  private shown = '';

  /** `size`: pixels to the metre, in the view. */
  constructor(readonly size: number) {}

  draw(ctx: CanvasRenderingContext2D, x: number, y: number, m: DogMood): void {
    const { size: s } = this;
    const [w, h] = [(BOX.right - BOX.left) * s, (BOX.top + BOX.bottom) * s];
    if (this.layer === undefined) this.layer = makeLayer(w, h, 2);
    if (!this.layer) return drawDog(ctx, x, y, s, m);
    const wag = m.mood === 'pleased' ? Math.round(((m.time * WAG) / (2 * Math.PI)) * WAGS) : 0;
    const breath = Math.round(Math.sin(m.time * BREATH) * BREATHS);
    const up = Math.round(m.up * LIFTS) / LIFTS;
    const key = `${m.mood} ${up} ${breath} ${wag}`;
    if (key !== this.shown) {
      this.shown = key;
      this.layer.ctx.clearRect(0, 0, w, h);
      drawDog(this.layer.ctx, -BOX.left * s, BOX.top * s, s, { ...m, up });
    }
    ctx.drawImage(this.layer.canvas as CanvasImageSource, x + BOX.left * s, y - BOX.top * s, this.layer.canvas.width / this.layer.scale, this.layer.canvas.height / this.layer.scale);
  }
}

/** `x`, `y`: the floor under the middle of him on screen; `s`: pixels to the metre. */
export function drawDog(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, m: DogMood): void {
  ctx.save();
  ctx.translate(x, y);
  // From here in metres, up is up.
  ctx.scale(s, -s);
  body(ctx, m);
  const { up } = m;
  ctx.translate(0.27 + 0.01 * up, 0.205 + 0.125 * up);
  ctx.rotate(-0.13 * (1 - up) + (m.mood === 'pleased' ? 0.05 * Math.sin(m.time * 5) : 0));
  ctx.scale(0.128, 0.128);
  head(ctx, m);
  ctx.restore();
}

/** A soft patch of light or shadow, fading out to nothing. */
function soft(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rgb: string, alpha: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(0.5, `rgba(${rgb},${alpha * 0.6})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

const DARK = '92,76,64';
const GLOW = '255,250,242';

/** A paw at the end of a leg: round, furry, with two clefts between the toes. */
function paw(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  shape(ctx, [[x - r * 1.9, y + r * 0.85], [x - r * 0.4, y + r * 1.0], [x + r * 0.9, y + r * 1.0], [x + r * 1.7, y + r * 0.1], [x + r * 1.45, y - r * 0.95], [x + r * 0.2, y - r * 1.05], [x - r * 1.9, y - r * 0.85]], fill);
  hairs(ctx, [[x + r * 0.98, y - r * 0.15, r * 0.1, -r * 0.72], [x + r * 0.42, y - r * 0.2, r * 0.08, -r * 0.7]], '#8f8072', r * 0.2, 0.8);
}

function body(ctx: CanvasRenderingContext2D, { time, up, mood }: DogMood): void {
  const br = 0.008 * Math.sin(time * BREATH);
  const fur = ctx.createLinearGradient(0, 0.36, 0, -0.02);
  fur.addColorStop(0, LIGHT);
  fur.addColorStop(0.5, COAT);
  fur.addColorStop(1, '#c4b8a8');

  soft(ctx, 0, 0.0, 0.62, 0.06, '20,12,18', 0.55);
  // A short tail, thick at the root, lying behind him; up and going when he's pleased.
  ctx.save();
  ctx.translate(-0.43, 0.13);
  ctx.rotate(mood === 'pleased' ? -1.0 + 0.35 * Math.sin(time * WAG) : 0);
  shape(ctx, [[0.06, 0.06], [-0.03, 0.045], [-0.085, -0.02], [-0.105, -0.09], [-0.085, -0.115], [-0.05, -0.075], [0.03, -0.05]], '#ddd3c5');
  hairs(ctx, [[-0.05, 0.02, -0.035, -0.035], [-0.075, -0.02, -0.03, -0.045], [-0.09, -0.06, -0.018, -0.05], [-0.075, -0.09, -0.006, -0.045], [-0.05, -0.06, 0.004, -0.045]], '#ddd3c5', 0.03);
  ctx.restore();
  // The far front leg, a little ahead of the near one.
  shape(ctx, [[0.18, 0.14], [0.32, 0.105], [0.43, 0.082], [0.44, 0.04], [0.32, 0.04], [0.18, 0.05]], '#cfc4b5');
  paw(ctx, 0.445, 0.058, 0.03, '#cfc4b5');
  // Long back, rounding down over the rump to the floor; deep chest, and the neck up to wherever his head is.
  const neck = 0.2 + 0.15 * up;
  shape(ctx, [
    [-0.36, 0.0], [-0.455, 0.03], [-0.485, 0.13], [-0.44, 0.24 + br], [-0.31, 0.315 + br], [-0.12, 0.318 + br], [0.06, 0.33 + br], [0.16, neck + 0.12],
    [0.32, neck + 0.06], [0.37, neck - 0.08], [0.29, 0.07], [0.18, 0.015], [-0.1, 0.022],
  ], fur);
  // Grey flecks, in patches along his back, lying the way the coat does.
  const flecks: [number, number, number, number][] = [];
  for (let k = 0; k < 54; k++) {
    const patch = k % 3;
    const a = roll(k, 1) * Math.PI * 2;
    const r = Math.sqrt(roll(k, 2));
    flecks.push([[-0.31, -0.17, -0.02][patch] + 0.1 * r * Math.cos(a), [0.24, 0.22, 0.23][patch] + br + 0.05 * r * Math.sin(a), -0.024 - 0.014 * roll(k, 3), -0.006 - 0.006 * roll(k, 4)]);
  }
  hairs(ctx, flecks, '#6d6c74', 0.012, 0.42);
  // The tuck of his belly between thigh and elbow, and the fold in front of the thigh: shading, no outlines.
  soft(ctx, -0.03, 0.035, 0.15, 0.075, DARK, 0.6);
  soft(ctx, -0.17, 0.09, 0.05, 0.1, DARK, 0.42);
  soft(ctx, -0.32, 0.17, 0.14, 0.1, GLOW, 0.75);
  // Thigh hair falling forward over the fold.
  const thigh: [number, number, number, number][] = [];
  for (let k = 0; k < 12; k++) thigh.push([-0.235 + 0.035 * Math.sin((k / 11) * Math.PI) + 0.012 * roll(k, 21), 0.19 - k * 0.0125, 0.038 + 0.02 * roll(k, 22), -0.03 - 0.02 * roll(k, 23)]);
  hairs(ctx, thigh, COAT, 0.032);
  // One back foot peeping out from under it, on its side: a glimpse of pads.
  shape(ctx, [[-0.27, 0.075], [-0.17, 0.07], [-0.1, 0.055], [-0.1, 0.008], [-0.18, 0.0], [-0.29, 0.0]], '#dcd2c4');
  paw(ctx, -0.095, 0.031, 0.027, '#dcd2c4');
  oval(ctx, -0.092, 0.022, 0.011, 0.008, '#7d6a63');
  hairs(ctx, [[-0.25, 0.09, 0.05, -0.04], [-0.225, 0.085, 0.05, -0.035], [-0.2, 0.08, 0.045, -0.03]], COAT, 0.034);
  // Where he meets the floor, no more than a fringe.
  hairs(ctx, Array.from({ length: 13 }, (_, k) => [-0.43 + k * 0.0125, 0.018 - 0.0008 * k, -0.014, -0.014 - 0.008 * roll(k, 27)] as const), '#cfc4b5', 0.016);

  // The near front leg: shoulder, elbow on the floor, a slim forearm and a round paw.
  soft(ctx, 0.07, 0.1, 0.07, 0.1, DARK, 0.38);
  soft(ctx, 0.27, 0.1, 0.13, 0.05, DARK, 0.5);
  shape(ctx, [[0.06, 0.17], [0.17, 0.15], [0.24, 0.088], [0.34, 0.066], [0.4, 0.058], [0.4, 0.012], [0.3, 0.012], [0.19, 0.0], [0.09, 0.004], [0.055, 0.06]], fur);
  paw(ctx, 0.385, 0.033, 0.033, '#e4dbce');
  soft(ctx, 0.14, 0.09, 0.07, 0.06, GLOW, 0.6);
  // Feathering off the elbow and under the forearm.
  const feather: [number, number, number, number][] = [];
  for (let k = 0; k < 6; k++) feather.push([0.085 + 0.006 * k, 0.12 - k * 0.018, -0.034 - 0.012 * roll(k, 24), -0.03]);
  for (let k = 0; k < 8; k++) feather.push([0.14 + k * 0.024, 0.02, -0.022, -0.02 - 0.012 * roll(k, 25)]);
  hairs(ctx, feather, '#d9cfc1', 0.028);

  // Rough edges: along his back, and hanging from his chest.
  const rough: [number, number, number, number][] = [];
  for (let k = 0; k < 26; k++) {
    const x = -0.31 + k * 0.0145 + 0.01 * roll(k, 8);
    rough.push([x, 0.306 + br, -0.03 - 0.02 * roll(k, 9), 0.002 + 0.012 * roll(k, 5)]);
  }
  // Down over the rump, lying flatter.
  for (let k = 0; k < 11; k++) {
    const a = 0.15 + (k / 10) * 1.25;
    rough.push([-0.315 - 0.135 * Math.sin(a), 0.115 + 0.185 * Math.cos(a) + br, -0.03, -0.014 - 0.03 * (k / 10) - 0.01 * roll(k, 26)]);
  }
  hairs(ctx, rough, LIGHT, 0.016);
  const bib: [number, number, number, number][] = [];
  for (let k = 0; k < 12; k++) bib.push([0.17 + k * 0.013, 0.15 + 0.05 * roll(k, 6) + 0.05 * up, 0.012 * (roll(k, 10) - 0.5), -0.05 - 0.04 * roll(k, 11)]);
  hairs(ctx, bib, LIGHT, 0.024, 0.8);
  // The ruff that stands up behind his head.
  const ruff: [number, number, number, number][] = [];
  for (let k = 0; k < 22; k++) ruff.push([0.0 + k * 0.0085, 0.285 + 0.07 * up * (k / 21) + 0.02 * roll(k, 12) + br, -0.05 + 0.02 * roll(k, 13), 0.035 + 0.05 * roll(k, 7)]);
  hairs(ctx, ruff, COAT, 0.034);
  hairs(ctx, ruff.filter((_, k) => k % 2 === 0).map(([a, b, c, d]) => [a + 0.006, b - 0.02, c, d] as const), LIGHT, 0.02);
}

/** His face, about 1 from the middle to either side. */
function head(ctx: CanvasRenderingContext2D, { up, mood }: DogMood): void {
  const both = (draw: (d: 1 | -1) => void) => {
    for (const d of [-1, 1] as const) {
      ctx.save();
      ctx.scale(d, 1);
      draw(d);
      ctx.restore();
    }
  };
  // It stands off his body.
  shape(ctx, [[-1, 0.5], [-1.12, -0.3], [-0.75, -1.25], [0, -1.55], [0.75, -1.25], [1, -0.3], [0.9, 0.5]], 'rgba(92,78,68,0.4)');
  const beard: [number, number, number, number][] = [];
  for (let k = -9; k <= 9; k++) beard.push([k * 0.068, -1.08 + Math.abs(k) * 0.03, k * 0.03 + 0.12 * (roll(k + 20, 2) - 0.5), -0.36 - 0.2 * roll(k + 20, 1) + Math.abs(k) * 0.012]);
  for (const d of [-1, 1]) for (let k = 0; k < 9; k++) beard.push([d * (0.86 - k * 0.03), 0.05 - k * 0.125, d * (0.12 + 0.12 * roll(k, 3)), -0.22 - 0.12 * roll(k, 4)]);
  hairs(ctx, beard, COAT, 0.2);

  // A flat broad skull, narrowing to a square muzzle.
  const face = ctx.createLinearGradient(0, 1, 0, -1.3);
  face.addColorStop(0, LIGHT);
  face.addColorStop(0.65, '#f1eadf');
  face.addColorStop(1, '#cfc3b4');
  shape(ctx, [[0, 1.16], [0.6, 1.06], [0.98, 0.7], [1.0, 0.05], [0.82, -0.5], [0.68, -1.05], [0.36, -1.33], [0, -1.36], [-0.36, -1.33], [-0.68, -1.05], [-0.82, -0.5], [-1.0, 0.05], [-0.98, 0.7], [-0.6, 1.06]], face);
  both(() => {
    // Tan from the ear, round the outside of the eye and down the cheek.
    shape(ctx, [[0.4, 0.98], [0.72, 1.02], [0.98, 0.65], [0.98, 0.0], [0.82, -0.48], [0.68, -0.42], [0.74, -0.05], [0.6, 0.34], [0.38, 0.62]], TAN);
    shape(ctx, [[0.62, 0.98], [0.9, 0.85], [1.0, 0.45], [0.92, 0.05], [0.84, 0.35], [0.68, 0.62]], TAN_DARK);
    // White hairs over the edge of it.
    hairs(ctx, [[0.36, 0.5, 0.17, 0.16], [0.42, 0.72, 0.16, 0.12], [0.62, -0.32, 0.14, -0.05], [0.64, -0.5, 0.16, -0.08], [0.3, 0.86, 0.16, 0.1]], LIGHT, 0.13);
  });
  // The muzzle comes toward us.
  shape(ctx, [[0, -0.12], [0.42, -0.3], [0.66, -0.75], [0.5, -1.22], [0, -1.34], [-0.5, -1.22], [-0.66, -0.75], [-0.42, -0.3]], LIGHT);
  hairs(ctx, [[-0.42, -0.42, -0.16, -0.2], [0.42, -0.42, 0.16, -0.2], [-0.46, -0.7, -0.14, -0.24], [0.46, -0.7, 0.14, -0.24], [-0.36, -0.95, -0.1, -0.26], [0.36, -0.95, 0.1, -0.26]], SHADE, 0.07, 0.7);

  // Ears: up from the corners of his head, then folded over and hanging outside his eyes.
  const lift = mood === 'pleased' ? 0.14 : mood === 'sulking' ? -0.2 : 0.06 * up;
  both((d) => {
    const w = d < 0 ? 0.06 : 0;
    shape(ctx, [[0.42, 0.92], [0.6, 1.26 + lift], [0.98, 1.3 + lift], [1.3 + w, 0.9 + lift], [1.5 + w, 0.25 + lift], [1.36 + w, -0.02 + lift], [1.12, 0.3 + lift], [0.88, 0.66]], EAR);
    shape(ctx, [[0.48, 0.96], [0.64, 1.22 + lift], [0.95, 1.24 + lift], [1.12, 1.02 + lift], [0.86, 0.98 + lift * 0.6], [0.7, 0.86]], EAR_LIT);
  });

  both(() => {
    if (up > 0.5) {
      oval(ctx, 0.51, 0.13, 0.245, 0.215, '#2c1c16', 0.2);
      oval(ctx, 0.49, 0.12, 0.185, 0.19, INK);
      oval(ctx, 0.49, 0.05, 0.11, 0.075, '#3f281c');
      // Worried eyebrows.
      if (mood === 'sulking') hairs(ctx, [[0.76, 0.34, -0.42, 0.18]], TAN_DARK, 0.17);
    } else {
      ctx.beginPath();
      ctx.arc(0.5, 0.2, 0.2, Math.PI * 1.12, Math.PI * 1.88);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.085;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  });
  // (The light's from the same side in both.)
  if (up > 0.5) for (const d of [-1, 1]) oval(ctx, d * 0.5 + 0.07, 0.21, 0.055, 0.055, '#ffffff');

  // Mouth, and a tongue if things are going well.
  const corner = mood === 'sulking' ? -1.13 : mood === 'pleased' ? -0.9 : -1.0;
  if (mood === 'pleased') shape(ctx, [[-0.16, -0.95], [0.16, -0.95], [0.17, -1.25], [0, -1.42], [-0.17, -1.25]], '#e2788a');
  ctx.beginPath();
  ctx.moveTo(-0.32, corner);
  ctx.quadraticCurveTo(-0.14, -1.06, 0, -0.92);
  ctx.quadraticCurveTo(0.14, -1.06, 0.32, corner);
  ctx.moveTo(0, -0.92);
  ctx.lineTo(0, -0.75);
  ctx.strokeStyle = '#2b2120';
  ctx.lineWidth = 0.07;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.stroke();
  // The nose.
  shape(ctx, [[0, -0.31], [0.26, -0.34], [0.33, -0.55], [0.17, -0.8], [0, -0.84], [-0.17, -0.8], [-0.33, -0.55], [-0.26, -0.34]], INK);
  oval(ctx, 0.03, -0.42, 0.13, 0.045, '#6b6463');
  // Wisps between his ears.
  hairs(ctx, [[-0.34, 0.94, -0.1, 0.2], [-0.2, 0.98, -0.02, 0.27], [-0.06, 1.0, 0.07, 0.24], [0.1, 0.99, 0.0, 0.3], [0.22, 0.97, 0.12, 0.2], [0.36, 0.92, 0.06, 0.2]], LIGHT, 0.17);
}
