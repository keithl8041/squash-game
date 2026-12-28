// ART-011: the same three shots by each route, through the game's camera.
// /spike/routes.html           the picture:  rows = shots, columns = routes
// /spike/routes.html?clip=1    24 frames of a running drive, one row a route
import { Camera } from '../src/engine/camera';
import { ellipse, line, poly, type Pt } from '../src/engine/draw';
import { drawCourt } from '../src/render/courtRenderer';
import { figuresReady, setRealistic } from '../src/render/figure';
import { MEMBERS, type Look } from '../src/render/looks';
import { RACQUETS } from '../src/render/racquet';
import { drawRig, skeletonFor, type RigInput } from '../src/render/rig';

type V3 = [number, number, number];
const q = new URLSearchParams(location.search);
const w = window as unknown as { done?: boolean; shot: () => string; info: unknown };
const canvas = document.getElementById('c') as HTMLCanvasElement;
const cam = new Camera();
cam.fit(1280, 720, { top: 78, bottom: 14, side: 40 });
const SHIRT = '#3d8bff';
const RACQUET = RACQUETS[3];

const base = (o: Partial<RigInput>): RigInput => ({ x: 3.2, z: 6, facing: 0, speed: 0, runPhase: 0, anim: null, ...o });
const SHOTS: { look: Look; inp: RigInput }[] = [
  { look: MEMBERS[5], inp: base({ x: 4.6, z: 5.4, speed: 3.4, vx: 2.4, vz: -2.4, facing: 0.35, runPhase: 0.5, anim: { kind: 'drive', side: 1, phase: 'swing', t: 0.05, contactY: 0.75 } }) },
  { look: MEMBERS[1], inp: base({ x: 1.6, z: 3.4, facing: -0.5, anim: { kind: 'drop', side: -1, phase: 'swing', t: 0.06, contactY: 0.35 } }) },
  { look: MEMBERS[4], inp: base({ x: 3.2, z: 6.4 }) },
];

/** Lighter (k > 0) or darker. */
function shade(c: string, k: number): string {
  const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  return `rgb(${v.map((n) => Math.round(k > 0 ? n + (255 - n) * k : n * (1 + k))).join()})`;
}

/** Route 1: the skeleton in canvas shapes. `flat`: an illustration with outlines; otherwise soft shading. */
function better(ctx: CanvasRenderingContext2D, inp: RigInput, look: Look, flat: boolean): void {
  const sk = skeletonFor(inp);
  const [c, s] = [Math.cos(inp.facing), Math.sin(inp.facing)];
  const P = (v: V3) => cam.project(inp.x + c * v[0] - s * v[2], v[1], inp.z + s * v[0] + c * v[2]);
  const mid = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const ink = '#1b1f33';
  const items: { d: number; draw: (outline: boolean) => void }[] = [];
  /** A tapered tube through these points, with a bulge where the muscle is. */
  const tube = (pts: V3[], r: number[], color: string, over = 0) => {
    const p = pts.map(P);
    items.push({ d: p.reduce((n, v) => n + v.depth, 0) / p.length - over, draw: (outline) => {
      const left: Pt[] = [];
      const right: Pt[] = [];
      const n = 14;
      for (let i = 0; i <= n; i++) {
        const f = (i / n) * (p.length - 1);
        const a = Math.min(p.length - 2, Math.floor(f));
        const u = f - a;
        const rr = (r[a] + (r[a + 1] - r[a]) * u) * (p[a].scale + (p[a + 1].scale - p[a].scale) * u) + (outline ? 1.1 : 0);
        const [x, y] = [p[a].x + (p[a + 1].x - p[a].x) * u, p[a].y + (p[a + 1].y - p[a].y) * u];
        const [dx, dy] = [p[a + 1].x - p[a].x, p[a + 1].y - p[a].y];
        const l = Math.hypot(dx, dy) || 1;
        left.push({ x: x - (dy / l) * rr, y: y + (dx / l) * rr });
        right.push({ x: x + (dy / l) * rr, y: y - (dx / l) * rr });
      }
      const [a, b] = [p[0], p[p.length - 1]];
      let fill: string | CanvasGradient = outline ? ink : color;
      if (!outline && !flat) {
        // Lit from the upper left, across the tube.
        const m = p[p.length >> 1];
        const R = Math.max(...r) * m.scale;
        const g = ctx.createLinearGradient(m.x - R, m.y - R * 0.7, m.x + R, m.y + R * 0.7);
        g.addColorStop(0, shade(color, 0.28));
        g.addColorStop(0.45, color);
        g.addColorStop(1, shade(color, -0.45));
        fill = g;
      }
      const e = outline ? 1.1 : 0;
      ellipse(ctx, a.x, a.y, r[0] * a.scale + e, r[0] * a.scale + e, fill as string);
      ellipse(ctx, b.x, b.y, r[r.length - 1] * b.scale + e, r[r.length - 1] * b.scale + e, fill as string);
      poly(ctx, [...left, ...right.reverse()], fill as string);
    } });
  };
  const g = look.build.limbs;
  for (const [hip, knee, foot, toe, heel] of [[sk.hipL, sk.kneeL, sk.footL, sk.toeL, sk.heelL], [sk.hipR, sk.kneeR, sk.footR, sk.toeR, sk.heelR]] as V3[][]) {
    tube([hip, mid(hip, knee, 0.4), knee], [0.085 * g, 0.078 * g, 0.052 * g], look.skin);
    tube([hip, mid(hip, knee, 0.6)], [0.105 * g, 0.1 * g], '#23262f', 0.01);
    tube([knee, mid(knee, foot, 0.32), foot], [0.05 * g, 0.056 * g, 0.034], look.skin);
    tube([mid(knee, foot, 0.7), foot], [0.042, 0.04], '#f4f4f0', 0.01);
    tube([heel, mid(heel, toe, 0.6), toe], [0.04, 0.045, 0.035], RACQUET.accent === '#ffffff' ? RACQUET.frame : RACQUET.accent, 0.02);
  }
  for (const [sh, el, ha] of [[sk.shL, sk.elbowL, sk.handL], [sk.shR, sk.elbowR, sk.handR]] as V3[][]) {
    tube([sh, el], [0.05 * g, 0.038 * g], look.skin);
    tube([el, mid(el, ha, 0.3), ha], [0.038 * g, 0.041 * g, 0.027], look.skin);
    tube([sh, mid(sh, el, 0.55)], [0.066 * g, 0.064 * g], SHIRT, 0.01);
    tube([ha, ha], [0.042, 0.042], look.skin, 0.01);
  }
  tube([sk.pelvis, sk.waist, mid(sk.waist, sk.chest, 0.7), sk.chest], [0.15, 0.145, 0.175, 0.13], SHIRT);
  tube([sk.shL, sk.shR], [0.07, 0.07], SHIRT, 0.005);
  tube([sk.chest, sk.head], [0.055, 0.05], look.skin, -0.02);
  const h = P(sk.head);
  const f = P([sk.head[0] + sk.headFwd[0] * 0.09, sk.head[1], sk.head[2] + sk.headFwd[2] * 0.09]);
  items.push({ d: h.depth - 0.05, draw: (outline) => {
    const e = outline ? 1.1 : 0;
    const R = 0.115 * h.scale;
    ellipse(ctx, h.x, h.y, R * 0.9 + e, R * 1.12 + e, outline ? ink : look.skin);
    if (outline) return;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(h.x, h.y, R * 0.95, R * 1.18, 0, 0, 7);
    ctx.clip();
    // Hair: all of the head but the face, wherever that's pointing.
    const back = f.depth > h.depth;
    if (look.style !== 'bald') {
      ellipse(ctx, h.x - (f.x - h.x) * 0.9, h.y - R * 0.35, R * 1.1, R * 1.1, look.hair);
      if (!back) ellipse(ctx, h.x + (f.x - h.x) * 0.9, h.y + R * 0.35, R * 0.8, R * 0.95, look.skin);
    }
    if (!flat) {
      const s2 = ctx.createLinearGradient(h.x - R, h.y - R, h.x + R, h.y + R);
      s2.addColorStop(0, 'rgba(255,255,255,0.25)');
      s2.addColorStop(0.5, 'rgba(0,0,0,0)');
      s2.addColorStop(1, 'rgba(0,0,0,0.4)');
      ctx.fillStyle = s2;
      ctx.fillRect(h.x - 2 * R, h.y - 2 * R, 4 * R, 4 * R);
    }
    ctx.restore();
  } });
  const [hand, tip] = [P(sk.handR), P(sk.racketHead)];
  items.push({ d: (hand.depth + tip.depth) / 2, draw: (outline) => {
    if (outline) return;
    line(ctx, hand, tip, RACQUET.frame, 0.02 * hand.scale);
    const side = P([sk.racketHead[0] + sk.racketSide[0] * 0.1, sk.racketHead[1] + sk.racketSide[1] * 0.1, sk.racketHead[2] + sk.racketSide[2] * 0.1]);
    const angle = Math.atan2(tip.y - hand.y, tip.x - hand.x);
    ctx.lineWidth = 0.018 * tip.scale;
    ctx.strokeStyle = RACQUET.frame;
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.ellipse(tip.x, tip.y, 0.15 * tip.scale, Math.max(1, Math.hypot(side.x - tip.x, side.y - tip.y)), angle, 0, 7);
    ctx.fill();
    ctx.stroke();
  } });
  const g0 = P([0, 0, 0]);
  ellipse(ctx, g0.x + 4, g0.y, 0.42 * g0.scale, 0.16 * g0.scale, 'rgba(40,22,8,0.3)');
  items.sort((a, b) => b.d - a.d);
  if (flat) for (const i of items) i.draw(true);
  for (const i of items) i.draw(false);
}

/** Route 3: what's on a sheet of pictures rendered beforehand: 16 angles, 15 frames a second, one camera angle and size. */
const ANGLE = Math.PI / 8;
const sheet = document.createElement('canvas');
const SIZE = 192;
sheet.width = sheet.height = SIZE;
function sprite(ctx: CanvasRenderingContext2D, inp: RigInput, look: Look): void {
  const at = cam.project(3.2, 0, 6);
  const c = sheet.getContext('2d')!;
  const k = SIZE / (2.6 * at.scale);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, SIZE, SIZE);
  c.setTransform(k, 0, 0, k, SIZE / 2 - at.x * k, SIZE * 0.88 - at.y * k);
  const step = (t: number) => Math.floor(t * 15) / 15;
  drawRig(c, cam, { ...inp, x: 3.2, z: 6, facing: Math.round(inp.facing / ANGLE) * ANGLE, runPhase: Math.floor(inp.runPhase / (Math.PI / 5)) * (Math.PI / 5), anim: inp.anim && { ...inp.anim, t: step(inp.anim.t) } }, { shirt: SHIRT, look, racquet: RACQUET, shadow: true });
  const p = cam.project(inp.x, 0, inp.z);
  const m = p.scale / at.scale / k;
  ctx.drawImage(sheet, p.x - (SIZE / 2) * m, p.y - SIZE * 0.88 * m, SIZE * m, SIZE * m);
}

const real = (ctx: CanvasRenderingContext2D, inp: RigInput, look: Look) => drawRig(ctx, cam, inp, { shirt: SHIRT, look, racquet: RACQUET, shadow: true });
type Route = (ctx: CanvasRenderingContext2D, inp: RigInput, look: Look) => void;
const ROUTES: [string, boolean, Route][] = [
  ['Before', false, real],
  ['1a Shaded drawing', false, (c, i, l) => better(c, i, l, false)],
  ['1b Flat illustration', false, (c, i, l) => better(c, i, l, true)],
  ['2 Real 3D', true, real],
  ['3 Pre-rendered pictures', true, sprite],
];

async function main(): Promise<void> {
  setRealistic(true);
  while (!figuresReady()) await new Promise((r) => setTimeout(r, 20));
  const K = 2.6;
  const clip = q.get('clip');
  const box = clip ? 190 : 150;
  const cell = Math.round(box * K);
  const N = 24;
  const ctx = canvas.getContext('2d')!;
  /** One player on the court, cropped round them. */
  const draw = (col: number, row: number, size: number, route: number, inp: RigInput, look: Look, follow: V3) => {
    const [, on, how] = ROUTES[route];
    setRealistic(on);
    const p = cam.project(...follow);
    const k = size / box;
    ctx.save();
    ctx.beginPath();
    ctx.rect(col * size, row * size, size, size);
    ctx.clip();
    ctx.setTransform(k, 0, 0, k, col * size + size / 2 - p.x * k, row * size + size * 0.52 - p.y * k);
    drawCourt(ctx, cam, { tColor: null, time: 0 });
    how(ctx, inp, look);
    ctx.restore();
  };
  if (clip) {
    const size = 300;
    canvas.width = size * N;
    canvas.height = size * ROUTES.length;
    for (let r = 0; r < ROUTES.length; r++) for (let i = 0; i < N; i++) {
      const t = i / 24;
      const x = 2.4 + 2.2 * Math.min(1, t / 0.62);
      const moving = t < 0.62;
      const inp = base({ x, z: 6 - 0.9 * Math.min(1, t / 0.62), facing: 0.5, speed: moving ? 3.8 : 0.3, vx: moving ? 3.5 : 0, vz: moving ? -1.4 : 0, runPhase: t * 11, anim: t < 0.2 ? null : t < 0.6 ? { kind: 'drive', side: 1, phase: 'prep', t: t - 0.2, contactY: 0.75 } : { kind: 'drive', side: 1, phase: 'swing', t: t - 0.6, contactY: 0.75 } });
      draw(i, r, size, r, inp, MEMBERS[5], [inp.x + 0.1, 0.95, inp.z]);
    }
  } else {
    canvas.width = cell * ROUTES.length;
    canvas.height = cell * SHOTS.length;
    SHOTS.forEach(({ inp, look }, row) => ROUTES.forEach((_, i) => draw(i, row, cell, i, inp, look, [inp.x, 0.85, inp.z])));
    const blob = await new Promise<Blob | null>((r) => sheet.toBlob(r, 'image/webp', 0.85));
    w.info = { cell, spriteBytes: blob?.size };
  }
  w.info ??= {};
  w.done = true;
}
w.shot = () => canvas.toDataURL('image/png');
void main().catch((e) => { w.info = String(e?.stack ?? e); w.done = true; });
