// A tiny software CanvasRenderingContext2D for tests: enough of the API the
// game's renderer uses (paths, fills, strokes, ellipses, transforms, alpha)
// to draw scenes into a PNG without a browser. Text and images are skipped.
import { deflateSync } from 'node:zlib';

type M = [number, number, number, number, number, number];
interface State {
  fill: string;
  stroke: string;
  lineWidth: number;
  alpha: number;
  m: M;
  /** Clip rectangle in device pixels (supersampled): [x0, y0, x1, y1]. */
  clipBox: [number, number, number, number] | null;
}

const NAMED: Record<string, [number, number, number]> = { white: [255, 255, 255], black: [0, 0, 0], red: [255, 0, 0] };

/** '#rgb', '#rrggbb', 'rgb(…)', 'rgba(…)' → [r, g, b, a]. */
function parseColor(c: unknown): [number, number, number, number] {
  if (typeof c !== 'string') return [128, 128, 128, 1];
  const s = c.trim();
  if (s.startsWith('#')) {
    const h = s.slice(1);
    const full = h.length === 3 ? [...h].map((x) => x + x).join('') : h;
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16), 1];
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    return [p[0], p[1], p[2], p[3] ?? 1];
  }
  const n = NAMED[s];
  return n ? [...n, 1] : [128, 128, 128, 1];
}

/** A gradient stand-in: uses its first colour stop. */
class FlatGradient {
  color = '#888';
  addColorStop(_: number, c: string) {
    if (this.color === '#888') this.color = c;
  }
}

export class RasterContext {
  readonly w: number;
  readonly h: number;
  private ss: number;
  private px: Float32Array;
  private st: State = { fill: '#000', stroke: '#000', lineWidth: 1, alpha: 1, m: [1, 0, 0, 1, 0, 0], clipBox: null };
  private stack: State[] = [];
  private paths: [number, number][][] = [];
  private cur: [number, number][] | null = null;
  // Properties the renderer sets that don't matter here.
  lineCap = 'butt';
  lineJoin = 'miter';
  font = '';
  textAlign = 'left';
  textBaseline = 'alphabetic';
  lineDashOffset = 0;

  constructor(width: number, height: number, background = '#0b0f1a', supersample = 2) {
    this.w = width;
    this.h = height;
    this.ss = supersample;
    this.px = new Float32Array(width * supersample * height * supersample * 3);
    const [r, g, b] = parseColor(background);
    for (let i = 0; i < this.px.length; i += 3) {
      this.px[i] = r;
      this.px[i + 1] = g;
      this.px[i + 2] = b;
    }
  }

  get fillStyle(): unknown {
    return this.st.fill;
  }
  set fillStyle(v: unknown) {
    this.st.fill = v instanceof FlatGradient ? v.color : String(v);
  }
  get strokeStyle(): unknown {
    return this.st.stroke;
  }
  set strokeStyle(v: unknown) {
    this.st.stroke = v instanceof FlatGradient ? v.color : String(v);
  }
  get lineWidth(): number {
    return this.st.lineWidth;
  }
  set lineWidth(v: number) {
    this.st.lineWidth = v;
  }
  get globalAlpha(): number {
    return this.st.alpha;
  }
  set globalAlpha(v: number) {
    this.st.alpha = v;
  }

  save(): void {
    this.stack.push({ ...this.st, m: [...this.st.m] as M, clipBox: this.st.clipBox ? [...this.st.clipBox] : null });
  }
  restore(): void {
    const s = this.stack.pop();
    if (s) this.st = s;
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.st.m = [a, b, c, d, e, f];
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    const [A, B, C, D, E, F] = this.st.m;
    this.st.m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
  }
  translate(x: number, y: number): void {
    this.transform(1, 0, 0, 1, x, y);
  }
  scale(x: number, y: number): void {
    this.transform(x, 0, 0, y, 0, 0);
  }
  rotate(a: number): void {
    this.transform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0);
  }
  setLineDash(): void {}
  createLinearGradient(): FlatGradient {
    return new FlatGradient();
  }
  createRadialGradient(): FlatGradient {
    return new FlatGradient();
  }
  measureText(s: string) {
    return { width: s.length * 7 };
  }
  fillText(): void {}
  strokeText(): void {}
  drawImage(): void {}
  /** Clips to the current path's bounding box (enough for the rectangles the tools use). */
  clip(): void {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of this.paths) {
      for (const [x, y] of p) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
    const c = this.st.clipBox;
    this.st.clipBox = c ? [Math.max(c[0], x0), Math.max(c[1], y0), Math.min(c[2], x1), Math.min(c[3], y1)] : [x0, y0, x1, y1];
  }
  rect(x: number, y: number, w: number, h: number): void {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }

  private tx(x: number, y: number): [number, number] {
    const [a, b, c, d, e, f] = this.st.m;
    return [(a * x + c * y + e) * this.ss, (b * x + d * y + f) * this.ss];
  }

  beginPath(): void {
    this.paths = [];
    this.cur = null;
  }
  moveTo(x: number, y: number): void {
    this.cur = [this.tx(x, y)];
    this.paths.push(this.cur);
  }
  lineTo(x: number, y: number): void {
    if (!this.cur) this.moveTo(x, y);
    else this.cur.push(this.tx(x, y));
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    if (!this.cur) this.moveTo(cx, cy);
    const [x0, y0] = this.cur!.at(-1)!;
    const [x1, y1] = this.tx(cx, cy);
    const [x2, y2] = this.tx(x, y);
    for (let i = 1; i <= 8; i++) {
      const [t, u] = [i / 8, 1 - i / 8];
      this.cur!.push([u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2]);
    }
  }
  closePath(): void {
    if (this.cur && this.cur.length) this.cur.push([...this.cur[0]] as [number, number]);
  }
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number): void {
    const n = 32;
    const pts: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const t = a0 + ((a1 - a0) * i) / n;
      const ex = Math.cos(t) * rx;
      const ey = Math.sin(t) * ry;
      pts.push(this.tx(x + ex * Math.cos(rot) - ey * Math.sin(rot), y + ex * Math.sin(rot) + ey * Math.cos(rot)));
    }
    this.cur = pts;
    this.paths.push(pts);
  }
  arc(x: number, y: number, r: number, a0: number, a1: number): void {
    this.ellipse(x, y, r, r, 0, a0, a1);
  }
  roundRect(x: number, y: number, w: number, h: number): void {
    this.rect(x, y, w, h);
  }
  fillRect(x: number, y: number, w: number, h: number): void {
    this.beginPath();
    this.rect(x, y, w, h);
    this.fill();
  }

  fill(): void {
    this.fillPolys(this.paths, parseColor(this.st.fill));
  }

  /** Strokes as filled quads per segment plus round joints/caps. */
  stroke(): void {
    const col = parseColor(this.st.stroke);
    const [a, b, c, d] = this.st.m;
    const scale = Math.sqrt(Math.abs(a * d - b * c)) || 1;
    const r = (this.st.lineWidth * scale * this.ss) / 2;
    const polys: [number, number][][] = [];
    for (const p of this.paths) {
      for (let i = 0; i + 1 < p.length; i++) {
        const [x0, y0] = p[i];
        const [x1, y1] = p[i + 1];
        const l = Math.hypot(x1 - x0, y1 - y0) || 1;
        const nx = (-(y1 - y0) / l) * r;
        const ny = ((x1 - x0) / l) * r;
        polys.push([[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]]);
      }
      for (const [x, y] of p) {
        const disc: [number, number][] = [];
        for (let k = 0; k < 12; k++) disc.push([x + Math.cos((k / 12) * Math.PI * 2) * r, y + Math.sin((k / 12) * Math.PI * 2) * r]);
        polys.push(disc);
      }
    }
    // Each shape filled on its own, so overlaps inside one stroke don't cancel out.
    for (const q of polys) this.fillPolys([q], col);
  }

  /** Scanline fill (non-zero winding) of the given polygons, blended with alpha. */
  private fillPolys(polys: [number, number][][], [r, g, b, a]: [number, number, number, number]): void {
    const alpha = a * this.st.alpha;
    if (alpha <= 0) return;
    const W = this.w * this.ss;
    const H = this.h * this.ss;
    let minY = Infinity;
    let maxY = -Infinity;
    const edges: [number, number, number, number, number][] = [];
    for (const p of polys) {
      for (let i = 0; i < p.length; i++) {
        const [x0, y0] = p[i];
        const [x1, y1] = p[(i + 1) % p.length];
        if (y0 === y1) continue;
        edges.push(y0 < y1 ? [x0, y0, x1, y1, 1] : [x1, y1, x0, y0, -1]);
        minY = Math.min(minY, y0, y1);
        maxY = Math.max(maxY, y0, y1);
      }
    }
    const cb = this.st.clipBox;
    const y0 = Math.max(0, cb ? Math.ceil(cb[1]) : 0, Math.floor(minY));
    const y1 = Math.min(H - 1, cb ? Math.floor(cb[3]) - 1 : H - 1, Math.ceil(maxY));
    const cx0 = cb ? Math.max(0, Math.ceil(cb[0])) : 0;
    const cx1 = cb ? Math.min(W - 1, Math.floor(cb[2]) - 1) : W - 1;
    for (let y = y0; y <= y1; y++) {
      const sy = y + 0.5;
      const xs: [number, number][] = [];
      for (const [ax, ay, bx, by, w] of edges) {
        if (sy < ay || sy >= by) continue;
        xs.push([ax + ((sy - ay) / (by - ay)) * (bx - ax), w]);
      }
      if (xs.length < 2) continue;
      xs.sort((p, q) => p[0] - q[0]);
      let wind = 0;
      for (let i = 0; i < xs.length - 1; i++) {
        wind += xs[i][1];
        if (wind === 0) continue;
        const xa = Math.max(cx0, Math.ceil(xs[i][0] - 0.5));
        const xb = Math.min(cx1, Math.floor(xs[i + 1][0] - 0.5));
        for (let x = xa; x <= xb; x++) {
          const k = (y * W + x) * 3;
          this.px[k] += (r - this.px[k]) * alpha;
          this.px[k + 1] += (g - this.px[k + 1]) * alpha;
          this.px[k + 2] += (b - this.px[k + 2]) * alpha;
        }
      }
    }
  }

  /** The image as a PNG (downsampled from the supersampled buffer). */
  png(): Uint8Array {
    const { w, h, ss } = this;
    const W = w * ss;
    const raw = new Uint8Array((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) {
      raw[y * (w * 3 + 1)] = 0;
      for (let x = 0; x < w; x++) {
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) sum += this.px[((y * ss + j) * W + x * ss + i) * 3 + c];
          raw[y * (w * 3 + 1) + 1 + x * 3 + c] = Math.max(0, Math.min(255, Math.round(sum / (ss * ss))));
        }
      }
    }
    const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
    const chunk = (type: string, data: Uint8Array) => {
      const td = concat([new TextEncoder().encode(type), data]);
      return concat([u32(data.length), td, u32(crc32(td))]);
    };
    const ihdr = concat([u32(w), u32(h), new Uint8Array([8, 2, 0, 0, 0])]);
    return concat([
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', new Uint8Array(0)),
    ]);
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** As a CanvasRenderingContext2D, for the game's draw functions. */
export function asCtx(r: RasterContext): CanvasRenderingContext2D {
  return r as unknown as CanvasRenderingContext2D;
}
