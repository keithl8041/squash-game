import { drawAhead, drawGrounding, realistic, type Person } from './figure';
import { overGlass } from './courtRenderer';
import { festive, lookFor } from './looks';
import { lookOf } from './outfit';
import { racquetFor } from './racquet';
import type { Camera } from '../engine/camera';
import { ellipse, line, text } from '../engine/draw';
import { clamp, lerp } from '../engine/math';
import type { ContactGuess } from './contact';
import { Stepper } from './footwork';
import { drawRig, labelAnchor, stanceFeet, type RigInput, type V3 } from './rig';
import type { Ball } from '../game/ball';
import type { BallType } from '../game/ballTypes';
import { T_POS, distToT } from '../game/court';
import { PLAYER, type Player } from '../game/player';

const BALL_VIS_RADIUS = 0.038;
/** Never smaller than this on screen (px), so it can be followed at the front wall. */
const BALL_MIN_PX = 3;
const FLOOR_SQUASH = 0.5;

export interface PlayerView {
  p: Player;
  label: string;
  showTCue: boolean;
  /** Preparing for a ball on its way: when and where it will be hit. */
  contact?: ContactGuess | null;
  /** The ball, to keep an eye on. */
  watch?: Ball | null;
  /** Not in this rally: never faded to show the ball. */
  waiting?: boolean;
}

/** The last timed preparation per player, so the swing that follows carries on from it. */
const lastPrep = new WeakMap<Player, { anim: object; at: V3 }>();
/** Each player's planted feet, and when (and where) they were last drawn. */
const steppers = new WeakMap<Player, { stepper: Stepper; time: number; x: number; z: number; vx: number; vz: number }>();
/** The body's lean and arm swing follow a change of speed this gently (s). */
const BODY_LAG = 0.09;
/** Moved further than this between frames: placed (a new serve), not walked. */
const TELEPORT = 0.8;

function playerPos(p: Player, alpha: number) {
  return { x: lerp(p.px, p.x, alpha), z: lerp(p.pz, p.z, alpha) };
}

function ballPos(b: Ball, alpha: number) {
  return { x: lerp(b.px, b.x, alpha), y: lerp(b.py, b.y, alpha), z: lerp(b.pz, b.z, alpha) };
}

export function drawShadows(ctx: CanvasRenderingContext2D, cam: Camera, players: readonly Player[], ball: Ball | null, alpha: number): void {
  ctx.save();
  for (const p of players) {
    const { x, z } = playerPos(p, alpha);
    if (drawGrounding(ctx, p)) continue;
    const f = cam.project(x, 0, z);
    ellipse(ctx, f.x, f.y, 0.36 * f.scale, 0.36 * f.scale * FLOOR_SQUASH, 'rgba(40,25,10,0.28)');
  }
  if (!ball) {
    ctx.restore();
    return;
  }
  const b = ballPos(ball, alpha);
  const s = cam.project(b.x, 0, b.z);
  const k = Math.max(0.45, 1 - b.y / 4);
  const r = Math.max(BALL_MIN_PX, BALL_VIS_RADIUS * 1.2 * s.scale) * k;
  ellipse(ctx, s.x, s.y, r, r * FLOOR_SQUASH * 1.4, `rgba(20,12,5,${0.25 + 0.35 * k})`);
  ctx.restore();
}

/** Recovery arrow on the floor from a player back to the T. */
export function drawTArrow(ctx: CanvasRenderingContext2D, cam: Camera, p: Player, alpha: number, time: number): void {
  const { x, z } = playerPos(p, alpha);
  const d = distToT(x, z);
  if (d < 0.9) return;
  const ux = (T_POS.x - x) / d;
  const uz = (T_POS.z - z) / d;
  const start = 0.45;
  const end = d - 0.85;
  if (end <= start) return;
  ctx.save();
  ctx.globalAlpha = 0.55 + 0.2 * Math.sin(time * 9);
  ctx.setLineDash([10, 8]);
  ctx.lineDashOffset = -time * 40;
  const a = cam.project(x + ux * start, 0.01, z + uz * start);
  const b = cam.project(x + ux * end, 0.01, z + uz * end);
  line(ctx, a, b, p.color, 4);
  ctx.setLineDash([]);
  const tip = cam.project(x + ux * (end + 0.25), 0.01, z + uz * (end + 0.25));
  const l = cam.project(x + ux * end - uz * 0.18, 0.01, z + uz * end + ux * 0.18);
  const r = cam.project(x + ux * end + uz * 0.18, 0.01, z + uz * end - ux * 0.18);
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(l.x, l.y);
  ctx.lineTo(r.x, r.y);
  ctx.closePath();
  ctx.fillStyle = p.color;
  ctx.fill();
  ctx.restore();
}

/**
 * What the rig needs for a player this frame. While preparing with a hit
 * predicted, the swing is timed to meet it; the swing that follows carries on
 * from that timing and contact point.
 */
export function rigInputFor(p: Player, contact: ContactGuess | null, x = p.x, z = p.z, time?: number): RigInput {
  let toContact: number | undefined;
  let contactAt: V3 | undefined;
  let timed = false;
  if (p.anim?.phase === 'prep' && contact) {
    toContact = contact.t;
    contactAt = [contact.x, contact.y, contact.z];
    lastPrep.set(p, { anim: p.anim, at: contactAt });
  } else if (p.anim?.phase === 'swing') {
    const prev = lastPrep.get(p);
    if (prev) {
      timed = true;
      contactAt = prev.at;
    } else if (p.anim.at) contactAt = p.anim.at;
  } else lastPrep.delete(p);
  const vx = p.vx + p.slideVx;
  const vz = p.vz + p.slideVz;
  const inp: RigInput = { x, z, facing: p.facing, speed: Math.hypot(vx, vz), vx, vz, runPhase: p.runPhase, anim: p.anim, dive: p.dive?.t ?? null, lefty: p.lefty || p.swapped, toContact, contactAt, timed, act: p.lefty && p.act?.kind === 'swap' ? null : p.act, handAt: p.handAt ?? p.handWas, handHold: p.handHold, stringsAt: p.stringsAt };
  if (time === undefined || p.dive) {
    steppers.delete(p);
    return inp;
  }
  // Planted feet: step toward where the stance wants them.
  let st = steppers.get(p);
  if (!st || Math.hypot(x - st.x, z - st.z) > TELEPORT || time < st.time) {
    st = { stepper: new Stepper(), time, x, z, vx, vz };
    steppers.set(p, st);
  }
  const dt = clamp(time - st.time, 0, 0.05);
  st.time = time;
  st.x = x;
  st.z = z;
  // The split step off the T: a hop as the opponent hits.
  if (p.burstT >= 0 && p.burstT < 0.05) st.stepper.splitStep();
  const feet = st.stepper.update(dt, { x, z, facing: p.facing, vx, vz }, stanceFeet(inp));
  const e = 1 - Math.exp(-dt / BODY_LAG);
  st.vx += (vx - st.vx) * e;
  st.vz += (vz - st.vz) * e;
  return { ...inp, vx: st.vx, vz: st.vz, speed: Math.hypot(st.vx, st.vz), feet: { L: feet.L, R: feet.R }, hop: feet.hop, gait: feet.gait };
}

/** Is this player standing between us and the ball? Then they're drawn see-through. */
export function hidesBall(cam: Camera, p: Player, ball: Ball, alpha: number): boolean {
  // In their own hand, or being bounced: nothing to see past.
  if (ball.held && (p.handAt || p.stringsAt)) return false;
  const b = ballPos(ball, alpha);
  const { x, z } = playerPos(p, alpha);
  if (z <= b.z) return false;
  const at = cam.project(b.x, b.y, b.z);
  const feet = cam.project(x, 0, z);
  const head = cam.project(x, 1.75, z);
  return Math.abs(at.x - feet.x) < 0.45 * feet.scale && at.y < feet.y && at.y > head.y;
}

function person(v: PlayerView, alpha: number, time: number): Person {
  const p = v.p;
  const { x, z } = playerPos(p, alpha);
  const inp = rigInputFor(p, v.contact ?? null, x, z, time);
  inp.life = { key: p, time, seed: (p.who * 0.37) % 1 };
  if (v.watch) {
    const b = ballPos(v.watch, alpha);
    inp.lookAt = [b.x, b.y, b.z];
  }
  const look = p.outfit ? lookOf(p.outfit, festive(p.who)) : lookFor(p.name, p.who);
  const kit = look.kit ? { ...look.kit, trim: p.color } : { shirt: p.color };
  return { inp, colors: { shadow: false, ...kit, racquet: racquetFor(p.name, p.who, p.outfit?.racquet ?? p.racquet), look } };
}

/** Realistic players are all drawn together, before anything that uses them: call it first in a frame, with everyone in it. */
export function readyPlayers(ctx: CanvasRenderingContext2D, cam: Camera, views: readonly PlayerView[], alpha: number, time: number): void {
  if (realistic()) drawAhead(ctx, cam, views.map((v) => person(v, alpha, time)));
}

export function drawPlayer(ctx: CanvasRenderingContext2D, cam: Camera, v: PlayerView, alpha: number, time: number, fade: boolean): void {
  const p = v.p;
  const { x, z } = playerPos(p, alpha);
  const feet = cam.project(x, 0, z);
  const s = feet.scale;
  ctx.save();
  if (fade) ctx.globalAlpha = 0.72;

  if (p.burstT >= 0) drawBurst(ctx, cam, p, x, z);
  if (p.readyTimer > 0 || p.readyReach) {
    const glow = p.readyTimer > 0 ? 0.9 : 0.45;
    ellipse(ctx, feet.x, feet.y, 0.5 * s, 0.5 * s * FLOOR_SQUASH, undefined, `rgba(120,255,170,${glow})`, 3);
  }

  const charge = p.charged();
  if (charge > 0) drawCharge(ctx, cam, x, z, charge, time);

  const { inp, colors } = person(v, alpha, time);
  drawRig(ctx, cam, inp, colors);

  const head = labelAnchor(cam, x, z);
  text(ctx, v.label, head.x, head.y, { size: Math.max(12, 0.16 * s), color: p.color, shadow: true });
  if (v.showTCue) {
    text(ctx, 'BACK TO THE T!', head.x, head.y - 0.25 * s, {
      size: Math.max(13, 0.15 * s),
      color: '#fff',
      shadow: true,
      alpha: 0.65 + 0.35 * Math.sin(time * 10),
    });
  }
  ctx.restore();
}

export function drawBall(ctx: CanvasRenderingContext2D, cam: Camera, ball: Ball, type: BallType, alpha: number, ghost: boolean): void {
  const b = ballPos(ball, alpha);
  const p = cam.project(b.x, b.y, b.z);
  const r = Math.max(BALL_MIN_PX, BALL_VIS_RADIUS * p.scale);
  if (ghost) {
    ellipse(ctx, p.x, p.y, r + 1, r + 1, undefined, 'rgba(255,255,255,0.6)', 1);
    return;
  }
  // A black ball needs a proper white rim to show up against the glass and the dim club behind it.
  if (overGlass(cam, b.x, b.y, b.z)) ellipse(ctx, p.x, p.y, r + 2.2, r + 2.2, '#ffffff');
  ellipse(ctx, p.x, p.y, r, r, '#151515');
  if (realistic()) {
    // Rubber, lit from above.
    ellipse(ctx, p.x - r * 0.12, p.y - r * 0.2, r * 0.72, r * 0.66, 'rgba(255,255,255,0.1)');
    ellipse(ctx, p.x - r * 0.25, p.y - r * 0.42, r * 0.34, r * 0.24, 'rgba(255,255,255,0.28)');
  }
  const dr = Math.max(0.8, r * 0.3);
  if (type.dots === 2) {
    ellipse(ctx, p.x - dr * 1.1, p.y - r * 0.2, dr, dr, type.dotColor);
    ellipse(ctx, p.x + dr * 1.1, p.y - r * 0.2, dr, dr, type.dotColor);
  } else {
    ellipse(ctx, p.x, p.y - r * 0.2, dr, dr, type.dotColor);
  }
}

/** Winding up a power kill: a ring round the feet fills, then glows, with a few sparks coming off it. */
function drawCharge(ctx: CanvasRenderingContext2D, cam: Camera, x: number, z: number, charge: number, time: number): void {
  const c = cam.project(x, 0.005, z);
  const r = 0.55 * c.scale;
  const full = charge >= 1;
  const pulse = 0.5 + 0.5 * Math.sin(time * 16);
  ctx.save();
  ellipse(ctx, c.x, c.y, r, r * FLOOR_SQUASH, full ? `rgba(255,150,40,${0.18 + 0.16 * pulse})` : undefined, 'rgba(0,0,0,0.3)', 5);
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, r, r * FLOOR_SQUASH, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
  ctx.strokeStyle = full ? '#fff1b8' : `rgb(255,${Math.round(215 - 85 * charge)},58)`;
  ctx.lineWidth = full ? 5 + 2 * pulse : 5;
  ctx.stroke();
  if (full) {
    for (let i = 0; i < 6; i++) {
      const u = (time * 1.7 + i / 6) % 1;
      const a = i * 2.4 + Math.floor(time * 1.7 + i / 6) * 1.3;
      const s = cam.project(x + 0.5 * Math.cos(a), 0.1 + 1.1 * u, z + 0.5 * Math.sin(a));
      const d = Math.max(1, 0.028 * s.scale * (1 - u));
      ellipse(ctx, s.x, s.y, d, d * 1.8, `rgba(255,190,70,${0.9 * (1 - u)})`);
    }
  }
  ctx.restore();
}

/** `hot`: a power kill's, in flame colours. */
export function drawTrail(ctx: CanvasRenderingContext2D, cam: Camera, trail: { x: number; y: number; z: number }[], hot = false): void {
  if (trail.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = cam.project(trail[i - 1].x, trail[i - 1].y, trail[i - 1].z);
    const b = cam.project(trail[i].x, trail[i].y, trail[i].z);
    const t = i / trail.length;
    if (hot) line(ctx, a, b, `rgba(255,${Math.round(90 + 130 * t)},40,${0.75 * t})`, Math.max(1.5, BALL_VIS_RADIUS * 2.4 * b.scale * t));
    else line(ctx, a, b, `rgba(255,255,255,${0.5 * t})`, Math.max(1, BALL_VIS_RADIUS * 1.2 * b.scale * t));
  }
  ctx.restore();
}

/** Floor marker where a high ball will first land (strength fades with ball level). */
export function drawLandingMarker(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  at: { x: number; z: number },
  strength: number,
  time: number,
): void {
  if (strength <= 0) return;
  const c = cam.project(at.x, 0.005, at.z);
  const r = 0.28 * c.scale;
  const pulse = 0.5 + 0.5 * Math.sin(time * 12);
  ctx.save();
  ctx.globalAlpha = strength * (0.45 + 0.35 * pulse);
  ellipse(ctx, c.x, c.y, r, r * FLOOR_SQUASH, undefined, 'rgba(60,40,20,0.55)', 5);
  ellipse(ctx, c.x, c.y, r, r * FLOOR_SQUASH, undefined, '#ffffff', 2.5);
  ellipse(ctx, c.x, c.y, r * 0.35, r * 0.35 * FLOOR_SQUASH, 'rgba(255,255,255,0.8)');
  ctx.restore();
}

/** Split-step burst off the T: expanding ring plus speed streaks. */
function drawBurst(ctx: CanvasRenderingContext2D, cam: Camera, p: Player, x: number, z: number): void {
  const k = p.burstT / PLAYER.burstFxTime;
  const feet = cam.project(x, 0, z);
  const s = feet.scale;
  ctx.save();
  ctx.globalAlpha = 1 - k;
  const r = (0.4 + 0.9 * k) * s;
  ellipse(ctx, feet.x, feet.y, r, r * FLOOR_SQUASH, undefined, '#78ffaa', 4);
  const sp = p.speed();
  if (sp > 0.1) {
    const ux = -p.vx / sp;
    const uz = -p.vz / sp;
    for (const [off, h] of [[-0.18, 0.5], [0, 1.0], [0.18, 1.4]]) {
      const a = cam.project(x + ux * 0.35 - uz * off, h, z + uz * 0.35 + ux * off);
      const b = cam.project(x + ux * (0.35 + 0.9 * (1 - k)) - uz * off, h, z + uz * (0.35 + 0.9 * (1 - k)) + ux * off);
      line(ctx, a, b, '#78ffaa', 3);
    }
  }
  ctx.restore();
}
