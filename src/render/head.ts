import { ellipse, line, poly, type Pt } from '../engine/draw';
import type { Look } from './looks';
import type { V3 } from './rig';
import { limb } from './shape';

/** Head radius (m). */
export const HEAD_R = 0.12;

type Project = (v: V3) => Pt & { scale: number; depth: number };

/** How far the hair stands off the head, by style. */
const VOLUME: Record<Look['style'], number> = { short: 1.06, crop: 1.01, curly: 1.17, afro: 1.42, ponytail: 1.04, bun: 1.04, bob: 1.12, bald: 1 };

const unit = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** A head as a ball with a face on one side, seen from wherever the camera is. */
export class Head {
  private readonly o: Pt & { scale: number; depth: number };
  private readonly r: number;
  private readonly right: V3;

  constructor(
    private readonly P: Project,
    private readonly at: V3,
    /** Unit, level: where the face points. */
    private readonly fwd: V3,
    private readonly look: Look,
  ) {
    this.o = P(at);
    this.r = HEAD_R * this.o.scale;
    this.right = [-fwd[2], 0, fwd[0]];
  }

  /** Direction from the middle of the head: `az` round to the player's right of the nose, `el` up (rad). */
  dir(az: number, el: number): V3 {
    const [c, s, u] = [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)];
    return [this.fwd[0] * c + this.right[0] * s, u, this.fwd[2] * c + this.right[2] * s];
  }

  private on(d: V3, k = 1): Pt & { front: boolean } {
    const p = this.P([this.at[0] + d[0] * HEAD_R * k, this.at[1] + d[1] * HEAD_R * k, this.at[2] + d[2] * HEAD_R * k]);
    return { x: p.x, y: p.y, front: p.depth < this.o.depth };
  }

  /** The ring of points `radius` (rad) from `axis`, on a ball `k` times the head. */
  private ring(axis: V3, radius: number, k: number, n: number): (Pt & { front: boolean })[] {
    const a = unit(axis);
    const e1 = unit(Math.abs(a[1]) < 0.9 ? [a[2], 0, -a[0]] : [0, a[2], -a[1]]);
    const e2: V3 = [a[1] * e1[2] - a[2] * e1[1], a[2] * e1[0] - a[0] * e1[2], a[0] * e1[1] - a[1] * e1[0]];
    const [c, s] = [Math.cos(radius), Math.sin(radius)];
    return Array.from({ length: n }, (_, i) => {
      const t = (i / n) * Math.PI * 2;
      const [u, v] = [s * Math.cos(t), s * Math.sin(t)];
      return this.on([a[0] * c + e1[0] * u + e2[0] * v, a[1] * c + e1[1] * u + e2[1] * v, a[2] * c + e1[2] * u + e2[2] * v], k);
    });
  }

  /** The points of a ring on our side of the head, in order. */
  private visible(ring: (Pt & { front: boolean })[]): Pt[] {
    const n = ring.length;
    const start = ring.findIndex((p, i) => p.front && !ring[(i + n - 1) % n].front);
    if (start < 0) return ring[0].front ? ring : [];
    const out: Pt[] = [];
    for (let i = 0; i < n && ring[(start + i) % n].front; i++) out.push(ring[(start + i) % n]);
    return out;
  }

  /** The part we can see of a cap (under a right angle in radius) painted on the head. */
  cap(axis: V3, radius: number, k = 1): Pt[] {
    const ring = this.ring(axis, radius, k, 18);
    const seen = this.visible(ring);
    if (seen.length < 2 || seen.length === ring.length) return seen;
    // It runs over the edge of the head: close it along the outline, round the side the cap is on.
    const { x, y } = this.o;
    const mid = this.on(unit(axis));
    const angle = (p: Pt) => Math.atan2(p.y - y, p.x - x);
    const turn = (from: number, to: number) => ((to - from) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const from = angle(seen[seen.length - 1]);
    const to = angle(seen[0]);
    const ahead = turn(from, to);
    const sweep = turn(from, angle(mid)) <= ahead ? ahead : ahead - Math.PI * 2;
    const arc = Array.from({ length: 9 }, (_, i) => {
      const a = from + (sweep * i) / 8;
      return { x: x + Math.cos(a) * this.r * k, y: y + Math.sin(a) * this.r * k };
    });
    return [...seen, ...arc];
  }

  /** Hair tied back: its own piece, as it hangs behind the head. `sway` -1..1, `stream` 0..1 at a run. */
  tail(sway: number, stream: number): { depth: number; draw: (ctx: CanvasRenderingContext2D) => void } | null {
    const { style, hair } = this.look;
    if (style !== 'ponytail' && style !== 'bun') return null;
    const [f, r, h] = [this.fwd, this.right, this.at];
    const back = (b: number, up: number, side = 0): V3 => [h[0] - f[0] * b + r[0] * side, h[1] + up, h[2] - f[2] * b + r[2] * side];
    if (style === 'bun') {
      const b = this.P(back(0.105, 0.09));
      return { depth: b.depth, draw: (ctx) => ellipse(ctx, b.x, b.y, 0.058 * b.scale, 0.058 * b.scale, hair) };
    }
    const a = this.P(back(0.115, 0.05));
    const b = this.P(back(0.17 + 0.07 * stream, -0.03, sway * 0.03));
    const c = this.P(back(0.17 + 0.13 * stream, -0.17 + 0.08 * stream, sway * 0.08));
    const px = (radii: number[]) => radii.map((q) => Math.max(1, q * b.scale));
    return {
      depth: b.depth,
      draw: (ctx) => {
        poly(ctx, limb(a, b, px([0.028, 0.042])), hair);
        poly(ctx, limb(b, c, px([0.042, 0.036, 0.014])), hair);
      },
    };
  }

  /** Red felt flopping over behind, with a white fur brim and bobble. */
  private santaHat(ctx: CanvasRenderingContext2D): void {
    const { r } = this;
    const [f, s, h] = [this.fwd, this.right, this.at];
    const p = (back: number, up: number, side: number) => this.P([h[0] - f[0] * back + s[0] * side, h[1] + up, h[2] - f[2] * back + s[2] * side]);
    const [bend, tip] = [p(0.05, 0.24, 0.03), p(0.16, 0.2, 0.09)];
    const felt = '#d3202f';
    poly(ctx, limb(bend, tip, [r * 0.5, r * 0.36, r * 0.16]), felt);
    const ring = this.ring([0, 1, 0], 1.0, Math.max(1.22, VOLUME[this.look.style]), 28);
    const left = ring.reduce((a, b) => (b.x < a.x ? b : a));
    const right = ring.reduce((a, b) => (b.x > a.x ? b : a));
    poly(ctx, ring, felt);
    poly(ctx, [left, { x: bend.x - r * 0.5, y: bend.y }, { x: bend.x + r * 0.5, y: bend.y }, right], felt);
    for (const b of this.visible(ring)) ellipse(ctx, b.x, b.y, r * 0.21, r * 0.21, '#f6f4ee');
    ellipse(ctx, tip.x, tip.y, r * 0.32, r * 0.32, '#f6f4ee');
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const { o, r, look } = this;
    const { skin, hair, style } = look;
    const fill = (pts: Pt[], color: string) => {
      if (pts.length > 2) poly(ctx, pts, color);
    };
    const seen = (az: number, el: number, k = 1) => {
      const p = this.on(this.dir(az, el), k);
      return p.front ? p : null;
    };

    if (style === 'bald') {
      ellipse(ctx, o.x, o.y, r, r, skin);
      const shine = seen(Math.PI * 0.85, 1);
      if (shine) ellipse(ctx, shine.x, shine.y, r * 0.2, r * 0.15, 'rgba(255,255,255,0.3)');
    } else {
      const k = VOLUME[style];
      ellipse(ctx, o.x, o.y - r * (k - 1) * 0.5, r * k, r * k, hair);
      if (style === 'curly' || style === 'afro') {
        // Broken edge, so it reads as curls rather than a helmet.
        for (let i = 0; i < 9; i++) {
          const a = Math.PI * (0.95 + (i / 8) * 1.1);
          ellipse(ctx, o.x + Math.cos(a) * r * k * 0.93, o.y - r * (k - 1) * 0.5 + Math.sin(a) * r * k * 0.93, r * 0.24, r * 0.24, hair);
        }
      }
      if (style === 'bob') {
        const [a, b] = [this.on(this.dir(Math.PI - 0.7, -0.75), 1.15), this.on(this.dir(Math.PI + 0.7, -0.75), 1.15)];
        poly(ctx, limb(a, b, [r * 0.42, r * 0.5, r * 0.42]), hair);
      } else if (style !== 'afro') {
        // Bare nape under the hairline.
        fill(this.cap(this.dir(Math.PI, -1.15), 0.72, k + 0.03), skin);
      }
      // The face: everything in front of the hairline.
      fill(this.cap(this.dir(0, -0.42), 1.28), skin);
    }

    if (style !== 'bob' && style !== 'afro') {
      for (const s of [1, -1]) {
        const ear = seen(s * 1.6, -0.08, 1.03);
        if (ear) {
          ellipse(ctx, ear.x, ear.y, r * 0.2, r * 0.26, skin);
          ellipse(ctx, ear.x, ear.y, r * 0.09, r * 0.13, 'rgba(90,35,20,0.35)');
        }
      }
    }
    if (look.headband) {
      const band = this.visible(this.ring([0, 1, 0], 1.13, VOLUME[style] > 1.1 ? 1.08 : 1.04, 20));
      for (let i = 1; i < band.length; i++) line(ctx, band[i - 1], band[i], look.headband, r * 0.24);
    }
    if (look.beard) fill(this.cap(this.dir(0, -0.86), 0.78, 1.03), hair);

    if (look.santa) this.santaHat(ctx);

    // Features, each only while it's on our side of the head.
    const ink = '#1d1412';
    for (const s of [1, -1]) {
      const eye = seen(s * 0.42, 0.06);
      if (eye) {
        ellipse(ctx, eye.x, eye.y, r * 0.15, r * 0.14, '#ffffff');
        ellipse(ctx, eye.x, eye.y, r * 0.09, r * 0.12, ink);
      }
      const [b0, b1] = [seen(s * 0.24, 0.42), seen(s * 0.64, 0.33)];
      if (b0 && b1) line(ctx, b0, b1, style === 'bald' && !look.beard ? ink : hair, Math.max(0.8, r * 0.1));
      if (look.glasses) {
        if (eye) ellipse(ctx, eye.x, eye.y, r * 0.26, r * 0.23, 'rgba(210,235,255,0.35)', ink, Math.max(0.7, r * 0.07));
        const [hinge, arm] = [seen(s * 0.72, 0.08, 1.02), seen(s * 1.5, 0.05, 1.04)];
        if (hinge && arm) line(ctx, hinge, arm, ink, Math.max(0.7, r * 0.07));
      }
    }
    const nose = seen(0, -0.12, 1.12);
    if (nose) {
      ellipse(ctx, nose.x, nose.y, r * 0.15, r * 0.17, skin);
      ellipse(ctx, nose.x, nose.y + r * 0.05, r * 0.12, r * 0.09, 'rgba(110,40,20,0.35)');
    }
    // A hint of a smile.
    const [m0, m, m1] = [seen(-0.32, -0.4, 1.04), seen(0, -0.53, 1.04), seen(0.32, -0.4, 1.04)];
    const lips = look.beard ? '#d98a7a' : '#8a3a30';
    if (m0 && m) line(ctx, m0, m, lips, Math.max(0.8, r * 0.1));
    if (m && m1) line(ctx, m, m1, lips, Math.max(0.8, r * 0.1));
  }
}
