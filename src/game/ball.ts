import { COURT, sideOutHeight } from './court';
import type { BallType } from './ballTypes';

export const GRAVITY = 9.81;
export const BALL_RADIUS = 0.02;
export const WALL_RESTITUTION = 0.72;
const FLOOR_FRICTION = 0.86;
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
  floorRestitution: number;
}

export function physicsFor(type: BallType): BallPhysics {
  return { gravity: GRAVITY * type.speed * type.speed, floorRestitution: type.floorRestitution };
}

/**
 * Walls only flip and damp the normal velocity component, so trajectories stay
 * analytic and the shot solver can aim exactly.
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

    this.vy -= this.phys.gravity * dt;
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
      emit('back', this.y > COURT.backOut, Math.abs(this.vz));
      this.vz = -Math.abs(this.vz) * WALL_RESTITUTION;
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
        this.vy = -this.vy * this.phys.floorRestitution;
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
