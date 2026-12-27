import { clamp } from '../engine/math';
import { COURT, sideOutHeight } from './court';
import type { BallType } from './ballTypes';

export const GRAVITY = 9.81;
export const BALL_RADIUS = 0.02;
/** Front and side walls. A constant, so the shot solver can aim exactly. */
export const WALL_RESTITUTION = 0.72;
/** The back glass is deader, and the harder the ball hits it the less it keeps: a drive shouldn't fly back up the court. */
const BACK_SOFT = 0.65;
const BACK_LOSS = 0.022;
const BACK_MIN = 0.4;
const BACK_MAX = 0.6;
/**
 * Light air resistance: the share of its speed a ball loses per second. In
 * proportion to speed (not its square, as in life), so the solver can still aim exactly.
 */
const AIR_DRAG = 0.15;
/** Share of its speed along the floor the ball keeps through a bounce. */
const FLOOR_FRICTION = 0.8;
const ROLL_FRICTION = 1.6;
const BOUNCE_MIN_SPEED = 0.25;
/** The nick: landing this close to a side wall (gap, m), or meeting the wall this low, kills the ball. */
export const NICK_GAP = 0.012;
export const NICK_HEIGHT = 0.045;

export type Surface = 'front' | 'back' | 'left' | 'right' | 'floor' | 'tin' | 'ceiling';

export interface BallEvent {
  surface: Surface;
  /** Touched a wall above its out line, or the ceiling. */
  out: boolean;
  x: number;
  y: number;
  z: number;
  speed: number;
  /** Floor touch in the join of floor and side wall: the ball rolls out dead. */
  nick?: boolean;
}

export interface BallPhysics {
  gravity: number;
  /** Speed lost to the air, per second, as a share of the speed. */
  drag: number;
  floorRestitution: number;
}

export function physicsFor(type: BallType): BallPhysics {
  return { gravity: GRAVITY * type.speed * type.speed, drag: AIR_DRAG * type.speed, floorRestitution: type.floorRestitution };
}

/** Share of its speed the ball keeps off the back wall, hitting it at `speed` (m/s). */
export function backRestitution(speed: number): number {
  return clamp(BACK_SOFT - BACK_LOSS * speed, BACK_MIN, BACK_MAX);
}

/**
 * Walls only flip and damp the normal velocity component, and drag goes with
 * speed, so trajectories stay analytic and the shot solver can aim exactly.
 */
export class Ball {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  px = 0;
  py = 0;
  pz = 0;
  held = false;
  rolling = false;
  /** Hit so hard it skids: its first bounce comes up with no more than this much of its speed. Set after `set`. */
  skid: number | null = null;

  constructor(public phys: BallPhysics) {}

  copy(): Ball {
    const b = new Ball(this.phys);
    Object.assign(b, this);
    return b;
  }

  set(x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): void {
    this.x = this.px = x;
    this.y = this.py = y;
    this.z = this.pz = z;
    this.vx = vx;
    this.vy = vy;
    this.vz = vz;
    this.rolling = false;
    this.skid = null;
  }

  speed(): number {
    return Math.hypot(this.vx, this.vy, this.vz);
  }

  step(dt: number, events: BallEvent[] | null): void {
    this.px = this.x;
    this.py = this.y;
    this.pz = this.z;
    if (this.held) return;

    const r = BALL_RADIUS;
    const { width: W, length: L } = COURT;
    const emit = (surface: Surface, out: boolean, speed: number, nick = false) =>
      events?.push({ surface, out, x: this.x, y: this.y, z: this.z, speed, ...(nick ? { nick } : {}) });
    let lowSideWall = false;

    const slow = Math.exp(-this.phys.drag * dt);
    this.vx *= slow;
    this.vy = this.vy * slow - this.phys.gravity * dt;
    this.vz *= slow;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    if (this.z < r) {
      this.z = r;
      const speed = Math.abs(this.vz);
      if (this.y < COURT.tin) {
        emit('tin', false, speed);
        this.vz = speed * 0.2;
        this.vx *= 0.3;
        this.vy = Math.min(this.vy, 0);
      } else {
        emit('front', this.y > COURT.frontOut, speed);
        this.vz = speed * WALL_RESTITUTION;
      }
    } else if (this.z > L - r) {
      this.z = L - r;
      const speed = Math.abs(this.vz);
      emit('back', this.y > COURT.backOut, speed);
      this.vz = -speed * backRestitution(speed);
    }

    if (this.x < r) {
      this.x = r;
      emit('left', this.y > sideOutHeight(this.z), Math.abs(this.vx));
      this.vx = Math.abs(this.vx) * WALL_RESTITUTION;
      lowSideWall = !this.rolling && this.y < r + NICK_HEIGHT && this.vy < -BOUNCE_MIN_SPEED;
    } else if (this.x > W - r) {
      this.x = W - r;
      emit('right', this.y > sideOutHeight(this.z), Math.abs(this.vx));
      this.vx = -Math.abs(this.vx) * WALL_RESTITUTION;
      lowSideWall = !this.rolling && this.y < r + NICK_HEIGHT && this.vy < -BOUNCE_MIN_SPEED;
    }

    if (this.y > COURT.ceiling - r) {
      this.y = COURT.ceiling - r;
      emit('ceiling', true, Math.abs(this.vy));
      this.vy = -Math.abs(this.vy) * WALL_RESTITUTION;
    }

    const inJoin = this.x - r < NICK_GAP || W - r - this.x < NICK_GAP;
    if ((this.y < r && inJoin && this.vy < -BOUNCE_MIN_SPEED) || lowSideWall) {
      // The nick: caught in the join, it can't bounce; it rolls out along the floor.
      this.y = r;
      emit('floor', false, Math.abs(this.vy), true);
      this.vy = 0;
      this.vx = 0;
      this.vz *= 0.5;
      this.rolling = true;
    } else if (this.y < r) {
      this.y = r;
      if (this.vy < -BOUNCE_MIN_SPEED) {
        emit('floor', false, -this.vy);
        this.vy = -this.vy * Math.min(this.phys.floorRestitution, this.skid ?? 1);
        this.skid = null;
        this.vx *= FLOOR_FRICTION;
        this.vz *= FLOOR_FRICTION;
      } else {
        this.vy = 0;
        // A ball that stops bouncing counts as a final floor touch.
        if (!this.rolling) emit('floor', false, 0);
        this.rolling = true;
        const f = Math.max(0, 1 - ROLL_FRICTION * dt);
        this.vx *= f;
        this.vz *= f;
      }
    } else if (this.y > r + 0.001) {
      this.rolling = false;
    }
  }
}
