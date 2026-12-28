import { drawRealCourt } from './figure';
import type { Camera } from '../engine/camera';
import { ellipse, line, poly, type Pt } from '../engine/draw';
import { makeLayer, type Layer } from '../engine/layer';
import { mulberry32 } from '../engine/math';
import { VIEW_H, VIEW_W } from '../engine/view';
import { COURT, T_POS, T_RADIUS } from '../game/court';

const LINE_RED = '#b5142b';
const LINE_W = 0.05;

/** Maple strips (m wide), a few boards of each a shade darker or lighter than the rest. */
const STRIP = 0.16;
const SHADES = ['#b8976f', '#efdcc0'] as const;
/** Boards of each shade, as [left, right, front, back]. Always the same floor. */
const BOARDS = (() => {
  const rng = mulberry32(28);
  const out: [number, number, number, number][][] = SHADES.map(() => []);
  for (let x = 0; x < COURT.width - 0.01; x += STRIP) {
    for (let z = -rng(); z < COURT.length; ) {
      const end = z + 0.7 + 0.8 * rng();
      const k = Math.floor(rng() * 5);
      if (k < SHADES.length) out[k].push([x, Math.min(COURT.width, x + STRIP), Math.max(0, z), Math.min(COURT.length, end)]);
      z = end;
    }
  }
  return out;
})();

/** The tin wears the colours of the home club, Burbage Squash Club. */
const TIN_PLUM = '#54264f';
const TIN_YELLOW = '#ffc407';
/** Optional logo for the tin: drop a PNG/SVG named tin-logo.* next to this file. */
const tinLogoUrl = Object.values(
  import.meta.glob('./tin-logo.{png,svg,webp}', { eager: true, query: '?url', import: 'default' }),
)[0] as string | undefined;
let tinLogo: HTMLImageElement | null = null;
if (tinLogoUrl && typeof Image !== 'undefined') {
  tinLogo = new Image();
  tinLogo.src = tinLogoUrl;
}

export interface CourtOpts {
  /** Colour to pulse the T in (the player who should be recovering), or null. */
  tColor: string | null;
  /** Leave the T unmarked: just the painted lines. */
  bareT?: boolean;
  time: number;
}

export function drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#141a2e');
  g.addColorStop(1, '#0a0d18');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export function drawCourt(ctx: CanvasRenderingContext2D, cam: Camera, o: CourtOpts): void {
  const { width: W, length: L, wallHeight: H, backOut, frontOut, serviceLine, shortLineZ, boxSize } = COURT;
  const P = (x: number, y: number, z: number): Pt => cam.project(x, y, z);
  // Side walls: glass, so the club shows through.
  for (const x of [0, W]) drawSideGlass(ctx, cam, x);

  // Front wall + tin
  const real = drawRealCourt(ctx, cam, [W, H, L]);
  if (!real) poly(ctx, [P(0, 0, 0), P(W, 0, 0), P(W, H, 0), P(0, H, 0)], '#f5f3ed');
  drawTin(ctx, cam);
  wallLine(ctx, cam, serviceLine, LINE_RED);
  wallLine(ctx, cam, frontOut, LINE_RED);

  // Side-wall out lines (sloping)
  for (const x of [0, W]) {
    poly(ctx, [P(x, frontOut - LINE_W / 2, 0), P(x, backOut - LINE_W / 2, L), P(x, backOut + LINE_W / 2, L), P(x, frontOut + LINE_W / 2, 0)], LINE_RED);
  }

  // Floor
  if (!real) floorOnce(ctx, cam);

  // Floor lines
  floorLine(ctx, cam, 0, shortLineZ, W, shortLineZ);
  floorLine(ctx, cam, W / 2, shortLineZ, W / 2, L);
  floorLine(ctx, cam, boxSize, shortLineZ, boxSize, shortLineZ + boxSize);
  floorLine(ctx, cam, 0, shortLineZ + boxSize, boxSize, shortLineZ + boxSize);
  floorLine(ctx, cam, W - boxSize, shortLineZ, W - boxSize, shortLineZ + boxSize);
  floorLine(ctx, cam, W - boxSize, shortLineZ + boxSize, W, shortLineZ + boxSize);

  drawTZone(ctx, cam, o);
}

/** The flat floor for each camera, and the framing it was painted for. */
const floors = new WeakMap<Camera, { layer: Layer | null; key: string }>();

/** The flat floor, painted once and kept: all those boards are too much to draw afresh every frame. */
function floorOnce(ctx: CanvasRenderingContext2D, cam: Camera): void {
  let kept = floors.get(cam);
  if (!kept) floors.set(cam, (kept = { layer: makeLayer(), key: '' }));
  const { layer } = kept;
  if (!layer) return drawFlatFloor(ctx, cam);
  const key = [cam.focal, cam.cx, cam.cy].join();
  if (kept.key !== key) {
    layer.ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    drawFlatFloor(layer.ctx, cam);
    kept.key = key;
  }
  // Just the part with floor in it.
  const y = Math.max(0, Math.floor(cam.project(0, 0, 0).y) - 1);
  const k = layer.scale;
  ctx.drawImage(layer.canvas as CanvasImageSource, 0, y * k, VIEW_W * k, (VIEW_H - y) * k, 0, y, VIEW_W, VIEW_H - y);
}

function drawFlatFloor(ctx: CanvasRenderingContext2D, cam: Camera): void {
  const { width: W, length: L } = COURT;
  const P = (x: number, y: number, z: number): Pt => cam.project(x, y, z);
  const fg = ctx.createLinearGradient(0, P(0, 0, 0).y, 0, P(0, 0, L).y);
  fg.addColorStop(0, '#cdb08c');
  fg.addColorStop(1, '#dec5a2');
  poly(ctx, [P(0, 0, 0), P(W, 0, 0), P(W, 0, L), P(0, 0, L)], fg);
  ctx.save();
  ctx.globalAlpha = 0.24;
  BOARDS.forEach((boards, i) => {
    ctx.fillStyle = SHADES[i];
    ctx.beginPath();
    for (const [x0, x1, z0, z1] of boards) {
      [P(x0, 0, z0), P(x1, 0, z0), P(x1, 0, z1), P(x0, 0, z1)].forEach((p, n) => (n ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    }
    ctx.fill();
  });
  ctx.globalAlpha = 0.16;
  for (let x = STRIP; x < W - 0.01; x += STRIP) line(ctx, P(x, 0, 0), P(x, 0, L), '#80684a', 1);
  ctx.restore();
}

/** The court lights are down: everything inside the walls goes dark (0..1), and the club outside stays lit. */
export function drawGloom(ctx: CanvasRenderingContext2D, cam: Camera, dark: number): void {
  if (dark <= 0) return;
  const { width: W, length: L, wallHeight: H, backOut } = COURT;
  const top = backOut + 0.35;
  poly(ctx, [cam.project(0, H, 0), cam.project(W, H, 0), cam.project(W, top, L), cam.project(W, 0, L), cam.project(0, 0, L), cam.project(0, top, L)], `rgba(9,12,30,${dark.toFixed(3)})`);
}

/** From the camera, is this point in front of a glass side wall (rather than the white front wall or the floor)? */
export function overGlass(cam: Camera, x: number, y: number, z: number): boolean {
  const c = cam.pos;
  // How far along the line of sight, in units of the distance to the point, each surface is.
  const side = Math.max((0 - c.x) / (x - c.x), (COURT.width - c.x) / (x - c.x));
  const front = c.z / (c.z - z);
  const floor = y < c.y ? c.y / (c.y - y) : Infinity;
  return side < Math.min(front, floor);
}

/** Panel joints along a side wall (m from the front wall). */
const JOINTS = [2.44, 4.88, 7.32];

/** One glass side wall: a pale tint that keeps the ball readable, panel joints with steel fixings, and a sheen. */
function drawSideGlass(ctx: CanvasRenderingContext2D, cam: Camera, x: number): void {
  const { length: L, wallHeight: H, backOut } = COURT;
  const top = (z: number) => H + ((backOut + 0.35 - H) * z) / L;
  const P = (y: number, z: number): Pt => cam.project(x, y, z);
  const g = ctx.createLinearGradient(P(0, L).x, 0, P(0, 0).x, 0);
  g.addColorStop(0, 'rgba(198,220,232,0.3)');
  g.addColorStop(1, 'rgba(212,230,238,0.46)');
  poly(ctx, [P(0, 0), P(0, L), P(top(L), L), P(top(0), 0)], g);
  // Light catching the panes: slanted bands, as wide as the panel is.
  for (const [z, w] of [[1.5, 0.35], [4, 0.6], [4.8, 0.18], [7.6, 0.7]]) {
    poly(ctx, [P(0, z), P(0, z + w), P(top(z + w - 1.2), z + w - 1.2), P(top(z - 1.2), z - 1.2)], 'rgba(255,255,255,0.07)');
  }
  for (const z of JOINTS) {
    line(ctx, P(0, z), P(top(z), z), 'rgba(225,240,248,0.5)', 1.5);
    for (const y of [0.25, 1.1, 1.95, 2.8]) {
      if (y > top(z) - 0.2) continue;
      const c = cam.project(x, y, z);
      ellipse(ctx, c.x, c.y, 0.035 * c.scale, 0.05 * c.scale, '#8f9aa6');
    }
  }
  // The channel it stands in, and its polished top edge.
  poly(ctx, [P(0, 0), P(0, L), P(0.07, L), P(0.07, 0)], '#8f9aa6');
  line(ctx, P(top(0), 0), P(top(L), L), 'rgba(226,244,250,0.75)', 2);
}

/** Faint glass back wall, drawn over the players so it never hides them. */
export function drawBackGlass(ctx: CanvasRenderingContext2D, cam: Camera): void {
  // The back out line itself is omitted: this close to the camera it would
  // cut straight across the middle of the view.
  const { width: W, length: L, backOut } = COURT;
  ctx.save();
  ctx.globalAlpha = 0.35;
  line(ctx, cam.project(0, 0, L), cam.project(0, backOut + 0.35, L), '#9fb4d0', 2);
  line(ctx, cam.project(W, 0, L), cam.project(W, backOut + 0.35, L), '#9fb4d0', 2);
  ctx.restore();
}

function drawTZone(ctx: CanvasRenderingContext2D, cam: Camera, o: CourtOpts): void {
  if (o.bareT) return;
  const ring: Pt[] = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    ring.push(cam.project(T_POS.x + Math.cos(a) * T_RADIUS, 0, T_POS.z + Math.sin(a) * T_RADIUS));
  }
  ctx.save();
  if (o.tColor) {
    const pulse = 0.5 + 0.5 * Math.sin(o.time * 9);
    ctx.globalAlpha = 0.18 + 0.22 * pulse;
    poly(ctx, ring, o.tColor);
    ctx.globalAlpha = 0.7;
    poly(ctx, ring, undefined, o.tColor, 2.5);
  } else {
    ctx.globalAlpha = 0.6;
    poly(ctx, ring, undefined, '#ffffff', 1.5);
  }
  ctx.restore();
}

function floorLine(ctx: CanvasRenderingContext2D, cam: Camera, x1: number, z1: number, x2: number, z2: number): void {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const nx = (-dz / len) * (LINE_W / 2);
  const nz = (dx / len) * (LINE_W / 2);
  poly(ctx, [
    cam.project(x1 + nx, 0.001, z1 + nz),
    cam.project(x2 + nx, 0.001, z2 + nz),
    cam.project(x2 - nx, 0.001, z2 - nz),
    cam.project(x1 - nx, 0.001, z1 - nz),
  ], LINE_RED);
}

function drawTin(ctx: CanvasRenderingContext2D, cam: Camera): void {
  const { width: W, tin } = COURT;
  const P = (x: number, y: number): Pt => cam.project(x, y, 0.001);
  poly(ctx, [P(0, 0), P(W, 0), P(W, tin), P(0, tin)], TIN_PLUM);
  // Yellow trim just under the red tin line.
  const trim = tin - LINE_W / 2;
  poly(ctx, [P(0, trim - 0.035), P(W, trim - 0.035), P(W, trim), P(0, trim)], TIN_YELLOW);

  // Club wordmark, mapped onto the wall plane: the front wall faces the
  // camera, so an affine fit through three corners is close enough.
  const markH = 0.24;
  const y0 = (tin - 0.035 - markH) / 2;
  for (const cx of [W * 0.25, W * 0.75]) {
    const logo = tinLogo?.complete && tinLogo.naturalWidth > 0 ? tinLogo : null;
    const markW = logo ? (markH * logo.naturalWidth) / logo.naturalHeight : 2.55;
    const o = P(cx - markW / 2, y0 + markH);
    const ex = P(cx + markW / 2, y0 + markH);
    const ey = P(cx - markW / 2, y0);
    ctx.save();
    // Unit square (0..1, 0..1) -> the wordmark rectangle on screen.
    ctx.transform(ex.x - o.x, ex.y - o.y, ey.x - o.x, ey.y - o.y, o.x, o.y);
    if (logo) {
      ctx.drawImage(logo, 0, 0, 1, 1);
    } else {
      ctx.scale(1 / 170, 1 / 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px "Source Sans Pro", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillText('BURBAGE', 70, 8.5);
      ctx.fillStyle = TIN_YELLOW;
      ctx.textAlign = 'left';
      ctx.fillText('SQUASH CLUB', 76, 8.5);
    }
    ctx.restore();
  }
  wallLine(ctx, cam, tin, LINE_RED);
}

function wallLine(ctx: CanvasRenderingContext2D, cam: Camera, y: number, color: string): void {
  const W = COURT.width;
  const h = LINE_W / 2;
  poly(ctx, [cam.project(0, y - h, 0.002), cam.project(W, y - h, 0.002), cam.project(W, y + h, 0.002), cam.project(0, y + h, 0.002)], color);
}
