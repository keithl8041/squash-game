import type { Camera } from '../../engine/camera';
import { clamp, lerp } from '../../engine/math';
import { MEMBERS, faceOf } from '../looks';
import { RACQUETS } from '../racquet';
import { setPainter, skeletonFor, type RigColors, type RigInput, type Skeleton } from '../rig';
import { boneMatrices } from './bones';
import type { V3 } from './field';
import { enliven } from './motion';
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
 * 0 everything; 1 players a little softer, no reflections; 2 the crowd flat
 * as well; 3 everyone flat.
 */
let level = 0;
let slow = 0;
let seen = 0;
/** Frames looked at together, and the pace (s a frame) that's too slow. */
const WINDOW = 90;
const TOO_SLOW = 1 / 42;

/** Call once a frame with the time since the last. Steps the graphics down if it's struggling; true when it has. */
export function keepPace(dt: number): boolean {
  // A stall (another tab, a phone call) says nothing about the drawing.
  if (!realistic() || dt > 0.25) return false;
  seen++;
  if (dt > TOO_SLOW) slow++;
  if (seen < WINDOW) return false;
  const struggling = slow > WINDOW * 0.6;
  seen = slow = 0;
  if (!struggling) return false;
  setLevel(level + 1);
  return true;
}
export const levelNow = () => level;
export function setLevel(n: number): void {
  level = n;
  if (renderer) renderer.fine = n === 0;
}

let wanted = false;
/** Realistic or classic. Asking for realistic starts the modelling, the first time. */
export function setRealistic(on: boolean): void {
  if (on && !wanted) setLevel(0);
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

/**
 * The people about the club. They're all drawn together at the start of a
 * frame, from where they were in the last one, and only thirty times a second;
 * in between, their pictures slide along with them.
 */
export class Crowd {
  private bodies = new Map<string, Figure>();
  private pictures = new Map<string, { d: Drawn; f: Figure }>();
  private at = -1;
  private seenFrom = '';
  private readonly sheet = document.createElement('canvas');

  /** Start a frame, at this time (s). */
  begin(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void {
    const all = [...this.bodies];
    this.bodies = new Map();
    if (!all.length || !realCrowd()) return this.pictures.clear();
    const t = ctx.getTransform();
    const [a, b] = [cam.project(0, 0, 0), cam.project(1, 1, 9)];
    const from = [t.a, a.x, a.y, a.scale, b.x, b.y, b.scale].map((n) => n.toFixed(3)).join();
    if (from === this.seenFrom && time >= this.at && time - this.at < CROWD_EVERY) return;
    this.seenFrom = from;
    this.at = time;
    const drawn = renderer!.render(ctx, cam, all.map(([, f]) => f), false);
    this.pictures = new Map(all.map(([key, f], i) => [key, { d: drawn[i], f }]));
    const { sheet } = this;
    const used = drawn.map((d) => d.body);
    const [w, h] = [Math.max(...used.map((c) => c.x + c.w)), Math.max(...used.map((c) => c.y + c.h))];
    // Changing a canvas's size is slow, so it only ever grows.
    if (sheet.width < w || sheet.height < h) [sheet.width, sheet.height] = [Math.max(sheet.width, w), Math.max(sheet.height, h)];
    const c = sheet.getContext('2d')!;
    c.globalCompositeOperation = 'copy';
    c.drawImage(renderer!.canvas, 0, 0, w, h, 0, 0, w, h);
  }

  /** Put this one in the picture. */
  put(ctx: CanvasRenderingContext2D, cam: Camera, key: string, f: Figure): void {
    this.bodies.set(key, f);
    const p = this.pictures.get(key);
    if (!p) {
      // Only just turned up: on their own, this once.
      const [d] = renderer!.render(ctx, cam, [f], false);
      return renderer!.copy(ctx, d.body);
    }
    const c = p.d.body;
    const [now, was] = [cam.project(f.x, 1, f.z), cam.project(p.f.x, 1, p.f.z)];
    ctx.drawImage(this.sheet, c.x, c.y, c.w, c.h, c.box.x + now.x - was.x, c.box.y + now.y - was.y, c.box.w, c.box.h);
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
    shorts: colors.shorts ?? '#23262f',
    shoes: colors.shoes ?? (racquet.accent === '#ffffff' ? racquet.frame : racquet.accent),
  };
}
