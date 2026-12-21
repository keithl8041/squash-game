import type { Camera } from '../engine/camera';
import type { Pt } from '../engine/draw';
import { mulberry32 } from '../engine/math';
import { VIEW_H, VIEW_W } from '../engine/view';
import type { BallEvent } from '../game/ball';
import { COURT } from '../game/court';

/**
 * Court wear, purely cosmetic: rubber the ball leaves on the walls, which
 * builds up as the session goes on (every hard hit leaves a faint imprint),
 * and sweat on the floor where a player dives, drying off after a while.
 * Never feeds back into the simulation.
 */

/** Slower hits leave nothing (m/s at the wall). */
const MARK_SPEED = { front: 8, side: 6 } as const;
/** Imprint opacity at the threshold and at a full-power hit: lots of hits on one spot add up to a dark smudge. */
const MARK_ALPHA = [0.06, 0.2] as const;
/** Imprint half-size (m): a bit bigger than the ball, smeared along the wall. */
const MARK_R = 0.03;
const MARK_SMEAR = 1.7;
/** Past this many marks, the oldest go (the court is never cleaned otherwise). */
const MAX_MARKS = 1600;
const KEEP_MARKS = 1300;
/** Marks already on the court at the start of a session: it's a club court, not a new one. */
const SEED_MARKS = 140;

const SWEAT_LIFE = 50;
const SWEAT_FADE = 15;
const MAX_SWEAT = 10;

export type Wall = 'front' | 'left' | 'right';

interface RubberMark {
  wall: Wall;
  /** Position on the wall (world). */
  x: number;
  y: number;
  z: number;
  /** Half-length along the wall, half-height, tilt (rad), opacity. */
  rl: number;
  rh: number;
  tilt: number;
  alpha: number;
}

interface Sweat {
  x: number;
  z: number;
  /** Direction of the slide (unit), so the patch smears along it. */
  dx: number;
  dz: number;
  age: number;
  /** Blob offsets and sizes, fixed per patch. */
  blobs: { u: number; v: number; r: number }[];
}

const rand = mulberry32(0x5eed);

function rubber(wall: Wall, x: number, y: number, z: number, strength: number): RubberMark {
  const s = Math.min(1, Math.max(0, strength));
  const size = MARK_R * (0.8 + 0.5 * s) * (0.85 + 0.3 * rand());
  return {
    wall,
    x,
    y,
    z,
    rl: size * MARK_SMEAR,
    rh: size,
    tilt: (rand() - 0.5) * 0.7,
    alpha: MARK_ALPHA[0] + (MARK_ALPHA[1] - MARK_ALPHA[0]) * s,
  };
}

/** A lived-in court: faint marks where most shots land (front wall above the tin, front corners). */
function seedMarks(): RubberMark[] {
  const r = mulberry32(0xc0a7);
  const out: RubberMark[] = [];
  const gauss = () => (r() + r() + r() - 1.5) / 1.5;
  for (let i = 0; i < SEED_MARKS; i++) {
    const k = r();
    const old = 0.15 + 0.35 * r();
    if (k < 0.7) {
      const x = COURT.width / 2 + gauss() * 2.4;
      const y = COURT.tin + 0.15 + Math.abs(gauss()) * 1.6;
      out.push(rubber('front', Math.min(COURT.width - 0.05, Math.max(0.05, x)), y, 0, old));
    } else {
      const wall = k < 0.85 ? 'left' : 'right';
      out.push(rubber(wall, wall === 'left' ? 0 : COURT.width, 0.4 + Math.abs(gauss()) * 1.4, 0.4 + Math.abs(gauss()) * 3.5, old));
    }
  }
  return out;
}

/** Shared for the whole session: the court keeps its marks from match to match. */
const court = { marks: seedMarks(), sweat: [] as Sweat[] };

/** Resets the court (tests): as at the start of a session, or bare. */
export function cleanCourt(seeded = false): void {
  court.marks = seeded ? seedMarks() : [];
  court.sweat = [];
}

/** Points around a mark on its wall, projected to the screen. */
function outline(cam: Camera, m: RubberMark, n = 10): Pt[] {
  const pts: Pt[] = [];
  const c = Math.cos(m.tilt);
  const s = Math.sin(m.tilt);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const u = Math.cos(a) * m.rl;
    const v = Math.sin(a) * m.rh;
    const along = u * c - v * s;
    const up = u * s + v * c;
    // A hair off the wall so it sits on top of it.
    const p =
      m.wall === 'front' ? cam.project(m.x + along, m.y + up, 0.003)
      : cam.project(m.wall === 'left' ? 0.003 : COURT.width - 0.003, m.y + up, m.z + along);
    pts.push(p);
  }
  return pts;
}

function fillShape(ctx: CanvasRenderingContext2D, pts: Pt[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fill();
}

type Layer = { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: CanvasRenderingContext2D; scale: number };

function makeLayer(): Layer | null {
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

/** One scene's view of the court wear. The rubber is painted once into a layer, so a well-worn court costs one image per frame. */
export class CourtWear {
  private layer: Layer | null | undefined;
  /** How many of the shared marks are painted into the layer. */
  private painted = 0;
  private paintedFrom: RubberMark[] | null = null;

  constructor(private readonly cam: Camera) {}

  /** A ball hitting a wall: a hard one leaves rubber. */
  hit(e: BallEvent): void {
    if (e.out) return;
    const side = e.surface === 'left' || e.surface === 'right';
    // The back wall is glass: the camera looks through it.
    if (e.surface !== 'front' && !side) return;
    const min = side ? MARK_SPEED.side : MARK_SPEED.front;
    if (e.speed < min) return;
    const strength = (e.speed - min) / (25 - min);
    court.marks.push(rubber(e.surface as Wall, e.x, e.y, e.z, strength));
    if (court.marks.length > MAX_MARKS) court.marks = court.marks.slice(-KEEP_MARKS);
  }

  /** A diving player lands and slides: a sweat patch where they went down. */
  sweat(x: number, z: number, dx: number, dz: number): void {
    const blobs = Array.from({ length: 4 + Math.floor(rand() * 3) }, (_, i) => ({
      u: (i / 3 - 0.5) * 0.5 + (rand() - 0.5) * 0.15,
      v: (rand() - 0.5) * 0.22,
      r: 0.1 + rand() * 0.09,
    }));
    court.sweat.push({ x, z, dx, dz, age: 0, blobs });
    if (court.sweat.length > MAX_SWEAT) court.sweat.shift();
  }

  update(dt: number): void {
    for (const s of court.sweat) s.age += dt;
    court.sweat = court.sweat.filter((s) => s.age < SWEAT_LIFE);
  }

  /** Rubber on the walls; draw after the court, before anything on it. */
  drawWalls(ctx: CanvasRenderingContext2D): void {
    if (this.layer === undefined) this.layer = makeLayer();
    const layer = this.layer;
    if (!layer) {
      for (const m of court.marks) this.paintMark(ctx, m);
      return;
    }
    // Trimmed (or cleaned) since we last painted: start over.
    if (this.paintedFrom !== court.marks || this.painted > court.marks.length) {
      layer.ctx.save();
      layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
      layer.ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      layer.ctx.restore();
      this.painted = 0;
      this.paintedFrom = court.marks;
    }
    for (; this.painted < court.marks.length; this.painted++) this.paintMark(layer.ctx, court.marks[this.painted]);
    ctx.drawImage(layer.canvas as CanvasImageSource, 0, 0, VIEW_W, VIEW_H);
  }

  /** Sweat on the floor; draw after the court lines, before the players. */
  drawFloor(ctx: CanvasRenderingContext2D): void {
    for (const s of court.sweat) {
      const k = Math.min(1, (SWEAT_LIFE - s.age) / SWEAT_FADE);
      // Wet patch: darker wood, with a faint sheen on top.
      // All the blobs in one path, so the patch fills evenly instead of showing every overlap.
      for (const pass of [0, 1] as const) {
        ctx.fillStyle = pass === 0 ? `rgba(70,40,12,${0.22 * k})` : `rgba(255,248,230,${0.08 * k})`;
        ctx.beginPath();
        for (const b of s.blobs) {
          const r = pass === 0 ? b.r : b.r * 0.45;
          const cx = s.x + s.dx * b.u - s.dz * b.v + (pass === 1 ? -0.03 : 0);
          const cz = s.z + s.dz * b.u + s.dx * b.v + (pass === 1 ? -0.03 : 0);
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2;
            // Stretched along the slide.
            const u = Math.cos(a) * r * 1.4;
            const v = Math.sin(a) * r;
            const p = this.cam.project(cx + s.dx * u - s.dz * v, 0.002, cz + s.dz * u + s.dx * v);
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.closePath();
        }
        ctx.fill();
      }
    }
  }

  private paintMark(ctx: CanvasRenderingContext2D, m: RubberMark): void {
    ctx.fillStyle = `rgba(18,16,16,${m.alpha})`;
    fillShape(ctx, outline(this.cam, m));
  }
}

/** For tests: what's on the court right now. */
export function courtWear(): { marks: number; sweat: number } {
  return { marks: court.marks.length, sweat: court.sweat.length };
}
