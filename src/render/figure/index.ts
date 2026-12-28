import type { Camera } from '../../engine/camera';
import { clamp, lerp } from '../../engine/math';
import { MEMBERS, faceOf } from '../looks';
import { RACQUETS } from '../racquet';
import { setPainter, skeletonFor, type RigColors, type RigInput, type Skeleton } from '../rig';
import { boneMatrices } from './bones';
import type { V3 } from './field';
import { enliven } from './motion';
import { Pace } from './pace';
import { JOBS, pack, type Packed } from './pack';
import { FigureRenderer, type Drawn, type Figure } from './renderer';

let renderer: FigureRenderer | null = null;
let tried = false;

/** Start modelling the bodies in the background. Until they're ready (or without WebGL) people are drawn flat, as before. */
export function prepareFigures(): void {
  if (tried || typeof document === 'undefined') return;
  tried = true;
  try {
    const r = new FigureRenderer();
    renderer = r;
    r.lean = level > 0;
    // Safari copies from a WebGL canvas far faster when it's part of the page.
    Object.assign(r.canvas.style, { position: 'absolute', left: '-9999px', top: '0', pointerEvents: 'none' });
    r.canvas.setAttribute('aria-hidden', 'true');
    document.body?.appendChild(r.canvas);
    r.canvas.addEventListener('webglcontextrestored', () => {
      r.canvas.remove();
      renderer = null;
      tried = false;
      prepareFigures();
    });
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<Packed>) => {
      r.add(e.data);
      if (r.ready) w.terminate();
    };
    // Workers blocked: model a piece at a time here instead.
    w.onerror = () => {
      w.terminate();
      const todo = [...JOBS];
      const next = () => {
        const p = todo.shift();
        if (!p) return;
        r.add(pack(...p));
        setTimeout(next, 30);
      };
      next();
    };
    w.postMessage(JOBS);
  } catch (e) {
    console.warn("3D players are off:", e);
    renderer = null;
  }
}

/** For the test bench. */
export const figureRenderer = () => renderer;
export const figuresReady = () => renderer !== null && renderer.ready;

/**
 * How much of it this device can manage, stepped down while it can't keep up:
 * 0 everything; 1 rougher models and simpler shading, no reflections; 2 the crowd flat
 * as well; 3 everyone flat.
 */
let level = 0;
let first = 0;
let pace = new Pace();

/** Call once a frame with the time (s) since the last. Steps the graphics down if it's struggling; true when they've changed. */
export function keepPace(dt: number): boolean {
  if (!realistic() || !pace.add(dt)) return false;
  setLevel(pace.level);
  return true;
}
export const levelNow = () => level;
export function setLevel(n: number): void {
  level = n;
  if (renderer) renderer.lean = n > 0;
}
/** A phone or tablet: start a step down, which hardly shows at that size. */
export function goEasy(): void {
  first = 1;
}

let wanted = false;
/** Realistic or classic. Asking for realistic starts the modelling, the first time. */
export function setRealistic(on: boolean): void {
  if (on && !wanted) {
    setLevel(first);
    pace = new Pace(first);
  }
  wanted = on;
  if (on) prepareFigures();
  setPainter(on ? paint : null);
}
export const realistic = () => wanted && level < 3 && figuresReady();
/** Is the crowd in 3D too? */
export const realCrowd = () => realistic() && level < 2;

/** The lit floor and front wall. False if it's to be painted flat. */
export function drawRealCourt(ctx: CanvasRenderingContext2D, cam: Camera, size: V3): boolean {
  if (!realistic()) return false;
  renderer!.drawCourt(ctx, cam, size);
  return true;
}

/** Someone about to be drawn. */
export interface Person { inp: RigInput; colors: RigColors }

/** Everyone drawn ahead for this frame, by who they are. */
let ahead = new Map<object, Drawn>();

/** How often the crowd is drawn afresh (s): they're far off, and never move fast. */
const CROWD_EVERY = 1 / 31;
const CROWD_EVERY_LEAN = 1 / 16;

/** They're drawn in this many lots, taking turns, so no one frame has to do them all. */
const LOTS = 4;
interface Lot {
  pictures: Map<string, { d: Drawn; f: Figure }>;
  at: number;
  seenFrom: string;
  sheet: HTMLCanvasElement;
}

/**
 * The people about the club. They're drawn ahead at the start of a frame, from
 * where they were in the last one, and only thirty times a second (half that on
 * a phone); in between, their pictures slide along with them.
 */
export class Crowd {
  private bodies = new Map<string, Figure>();
  /** Which lot everyone's in. */
  private readonly lotOf = new Map<string, number>();
  private readonly lots: Lot[] = Array.from({ length: LOTS }, () => ({ pictures: new Map(), at: -1, seenFrom: '', sheet: document.createElement('canvas') }));

  /** Start a frame, at this time (s). */
  begin(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void {
    const all = [...this.bodies];
    this.bodies = new Map();
    if (!all.length || !realCrowd()) return this.lots.forEach((l) => l.pictures.clear());
    const t = ctx.getTransform();
    const [a, b] = [cam.project(0, 0, 0), cam.project(1, 1, 9)];
    const from = [t.a, a.x, a.y, a.scale, b.x, b.y, b.scale].map((n) => n.toFixed(3)).join();
    const every = level ? CROWD_EVERY_LEAN : CROWD_EVERY;
    // Whoever's waited longest goes next. Everyone at once if we've moved.
    const stale = this.lots.filter((l) => l.seenFrom !== from || time < l.at);
    const next = this.lots.reduce((x, l) => (l.at < x.at ? l : x));
    const due = stale.length ? stale : time - next.at >= every ? [next] : [];
    // Fewer frames than turns to take: catch up two at a time.
    if (!stale.length && due.length) {
      const second = this.lots.filter((l) => l !== next).reduce((x, l) => (l.at < x.at ? l : x));
      if (time - second.at >= every * 1.25) due.push(second);
    }
    for (const lot of due) {
      const n = this.lots.indexOf(lot);
      lot.seenFrom = from;
      // Spread out from the start.
      lot.at = stale.length > 1 ? time - (every * n) / LOTS : time;
      this.draw(ctx, cam, lot, all.filter(([key]) => this.lotOf.get(key) === n));
    }
  }

  private draw(ctx: CanvasRenderingContext2D, cam: Camera, lot: Lot, who: [string, Figure][]): void {
    lot.pictures = new Map();
    if (!who.length) return;
    const drawn = renderer!.render(ctx, cam, who.map(([, f]) => f), false);
    lot.pictures = new Map(who.map(([key, f], i) => [key, { d: drawn[i], f }]));
    const { sheet } = lot;
    const used = drawn.map((d) => d.body);
    const [w, h] = [Math.max(...used.map((c) => c.x + c.w)), Math.max(...used.map((c) => c.y + c.h))];
    // Changing a canvas's size is slow, so it only ever grows.
    if (sheet.width < w || sheet.height < h) [sheet.width, sheet.height] = [Math.max(sheet.width, w), Math.max(sheet.height, h)];
    const c = sheet.getContext('2d')!;
    c.globalCompositeOperation = 'copy';
    c.drawImage(renderer!.canvas, 0, 0, w, h, 0, 0, w, h);
  }

  /**
   * The figure `put` will really show for `f`, which may be a moment old, and how far
   * across the canvas it's been moved. Anything in their hands has to go with that one.
   */
  shown(cam: Camera, key: string, f: Figure): { f: Figure; dx: number; dy: number } {
    const lot = this.lots[this.lotOf.get(key) ?? -1];
    const p = lot?.pictures.get(key);
    if (!p) return { f, dx: 0, dy: 0 };
    const [now, was] = [cam.project(f.x, 1, f.z), cam.project(p.f.x, 1, p.f.z)];
    return { f: p.f, dx: now.x - was.x, dy: now.y - was.y };
  }

  /** Put this one in the picture. */
  put(ctx: CanvasRenderingContext2D, cam: Camera, key: string, f: Figure): void {
    this.bodies.set(key, f);
    // Someone's top half is drawn along with the rest of them, or the two don't match.
    if (!this.lotOf.has(key)) this.lotOf.set(key, this.lotOf.get(key.replace('-upper', '')) ?? this.lotOf.size % LOTS);
    const lot = this.lots[this.lotOf.get(key)!];
    const p = lot.pictures.get(key);
    if (!p) {
      // Only just turned up: on their own, this once.
      const [d] = renderer!.render(ctx, cam, [f], false);
      return renderer!.copy(ctx, d.body);
    }
    const c = p.d.body;
    const { dx, dy } = this.shown(cam, key, f);
    ctx.drawImage(lot.sheet, c.x, c.y, c.w, c.h, c.box.x + dx, c.box.y + dy, c.box.w, c.box.h);
  }
}

export function pose({ inp, colors }: Person): Figure {
  if (!inp.life) return figureFor(inp, colors);
  const a = enliven(skeletonFor(inp), inp, inp.life.key, inp.life.time, inp.life.seed);
  return { ...figureFor(inp, colors, a.sway, a.sk), mouth: a.mouth, blink: a.blink };
}

/** Draw all these people out of sight, ready for `drawGrounding` and `drawRig` to put in the picture. */
export function drawAhead(ctx: CanvasRenderingContext2D, cam: Camera, people: readonly Person[]): void {
  ahead = new Map();
  if (!realistic() || !people.length) return;
  const drawn = renderer!.render(ctx, cam, people.map(pose));
  people.forEach((p, i) => p.inp.life && ahead.set(p.inp.life.key, drawn[i]));
}

function paint(ctx: CanvasRenderingContext2D, cam: Camera, inp: RigInput, colors: RigColors): boolean {
  if (!realistic()) return false;
  const r = renderer!;
  let d = inp.life && ahead.get(inp.life.key);
  if (!d || !r.holds(d)) {
    [d] = r.render(ctx, cam, [pose({ inp, colors })], colors.shadow !== false);
    if (d.shadow) r.copy(ctx, d.shadow);
  }
  r.copy(ctx, d.body);
  return true;
}

/** Reflections and shadows on the floor, under everybody. False for anyone not drawn ahead. */
export function drawGrounding(ctx: CanvasRenderingContext2D, key: object): boolean {
  const d = realistic() ? ahead.get(key) : undefined;
  if (!d?.shadow || !renderer!.holds(d)) return false;
  if (d.reflection) {
    ctx.save();
    ctx.globalAlpha *= 0.13;
    renderer!.copy(ctx, d.reflection);
    ctx.restore();
  }
  renderer!.copy(ctx, d.shadow);
  return true;
}

/** The world points a posed body reaches. */
export function reachOf(sk: Skeleton, W: (v: V3) => V3): V3[] {
  const tip = [0, 1, 2].map((i) => sk.handR[i] + sk.racketDir[i] * 0.6) as V3;
  const crown: V3 = [sk.head[0], sk.head[1] + 0.14, sk.head[2]];
  return [crown, sk.head, sk.chest, sk.pelvis, sk.kneeL, sk.kneeR, sk.toeL, sk.toeR, sk.heelL, sk.heelR, sk.elbowL, sk.elbowR, sk.handL, sk.handR, sk.shL, sk.shR, tip].map(W);
}

/** A body in this pose and kit, ready to draw. */
export function figureFor(inp: RigInput, colors: RigColors, sway: V3 = [0, 0, 0], sk = skeletonFor(inp)): Figure {
  const [c, s] = [Math.cos(inp.facing), Math.sin(inp.facing)];
  const hop = inp.hop ?? 0;
  const W = (v: V3): V3 => [inp.x + c * v[0] - s * v[2], v[1] + hop, inp.z + s * v[0] + c * v[2]];
  const look = colors.look ?? MEMBERS[0];
  const racquet = colors.racquet ?? RACQUETS[0];
  const act = inp.act;
  const held = act && (act.kind === 'drink' || act.kind === 'towel') && act.t > 0.3 && act.t < 2.2 ? (act.kind === 'drink' ? 'bottle' : 'towel') : null;
  // A bottle is upright, then tipped up to the mouth.
  const tip = clamp((sk.handL[1] - 1.1) / 0.4, 0, 1);
  const up: V3 = held === 'bottle' ? [0, lerp(1, -0.45, tip), lerp(0, 0.9, tip)] : [0, 1, 0];
  return {
    bones: boneMatrices(sk, { x: inp.x, z: inp.z, facing: inp.facing, hop, lefty: !!inp.lefty, skull: faceOf(look).wide }, look.build, held ? { up } : null),
    reach: reachOf(sk, W),
    x: inp.x, z: inp.z, look, racquet, held, sway, mouth: 0, blink: 0,
    shirt: colors.shirt,
    trim: colors.trim,
    shorts: colors.shorts ?? '#23262f',
    shoes: colors.shoes ?? (racquet.accent === '#ffffff' ? racquet.frame : racquet.accent),
  };
}
