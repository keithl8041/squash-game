import type { Camera } from '../engine/camera';
import { line, poly, type Pt } from '../engine/draw';
import { COURT, T_POS, T_RADIUS } from '../game/court';

const LINE_RED = '#c8102e';
const LINE_W = 0.05;

/**
 * The tin wears Dulwich Squash Club colours (an in-joke for the home club).
 * Local play only: production deploys build with `VITE_TIN=plain` (a plain red tin).
 */
const CLUB_TIN = import.meta.env.VITE_TIN !== 'plain';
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
  const sideTop = backOut + 0.35;

  // Side walls
  const leftG = ctx.createLinearGradient(P(0, 0, L).x, 0, P(0, 0, 0).x, 0);
  leftG.addColorStop(0, '#d9d6cc');
  leftG.addColorStop(1, '#ebe8df');
  poly(ctx, [P(0, 0, 0), P(0, 0, L), P(0, sideTop, L), P(0, H, 0)], leftG);
  const rightG = ctx.createLinearGradient(P(W, 0, L).x, 0, P(W, 0, 0).x, 0);
  rightG.addColorStop(0, '#d2cfc5');
  rightG.addColorStop(1, '#e6e3da');
  poly(ctx, [P(W, 0, 0), P(W, 0, L), P(W, sideTop, L), P(W, H, 0)], rightG);

  // Front wall + tin
  poly(ctx, [P(0, 0, 0), P(W, 0, 0), P(W, H, 0), P(0, H, 0)], '#f5f3ed');
  drawTin(ctx, cam);
  wallLine(ctx, cam, serviceLine, LINE_RED);
  wallLine(ctx, cam, frontOut, LINE_RED);

  // Side-wall out lines (sloping)
  for (const x of [0, W]) {
    poly(ctx, [P(x, frontOut - LINE_W / 2, 0), P(x, backOut - LINE_W / 2, L), P(x, backOut + LINE_W / 2, L), P(x, frontOut + LINE_W / 2, 0)], LINE_RED);
  }

  // Floor
  const fg = ctx.createLinearGradient(0, P(0, 0, 0).y, 0, P(0, 0, L).y);
  fg.addColorStop(0, '#caa06a');
  fg.addColorStop(1, '#e3bd88');
  poly(ctx, [P(0, 0, 0), P(W, 0, 0), P(W, 0, L), P(0, 0, L)], fg);
  ctx.save();
  ctx.globalAlpha = 0.18;
  for (let x = 0.32; x < W; x += 0.32) line(ctx, P(x, 0, 0), P(x, 0, L), '#8a6a3e', 1);
  ctx.restore();

  // Floor lines
  floorLine(ctx, cam, 0, shortLineZ, W, shortLineZ);
  floorLine(ctx, cam, W / 2, shortLineZ, W / 2, L);
  floorLine(ctx, cam, boxSize, shortLineZ, boxSize, shortLineZ + boxSize);
  floorLine(ctx, cam, 0, shortLineZ + boxSize, boxSize, shortLineZ + boxSize);
  floorLine(ctx, cam, W - boxSize, shortLineZ, W - boxSize, shortLineZ + boxSize);
  floorLine(ctx, cam, W - boxSize, shortLineZ + boxSize, W, shortLineZ + boxSize);

  drawTZone(ctx, cam, o);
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
    ctx.globalAlpha = 0.25;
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
  if (!CLUB_TIN) {
    poly(ctx, [P(0, 0), P(W, 0), P(W, tin), P(0, tin)], '#9e2a24');
    wallLine(ctx, cam, tin, '#6d1612');
    return;
  }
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
    const markW = logo ? (markH * logo.naturalWidth) / logo.naturalHeight : 1.5;
    const o = P(cx - markW / 2, y0 + markH);
    const ex = P(cx + markW / 2, y0 + markH);
    const ey = P(cx - markW / 2, y0);
    ctx.save();
    // Unit square (0..1, 0..1) -> the wordmark rectangle on screen.
    ctx.transform(ex.x - o.x, ex.y - o.y, ey.x - o.x, ey.y - o.y, o.x, o.y);
    if (logo) {
      ctx.drawImage(logo, 0, 0, 1, 1);
    } else {
      ctx.scale(1 / 100, 1 / 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px "Source Sans Pro", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillText('DULWICH', 47, 8.5);
      ctx.fillStyle = TIN_YELLOW;
      ctx.textAlign = 'left';
      ctx.fillText('SQUASH', 53, 8.5);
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
