import { COURT } from '../game/court';

export interface Projected {
  x: number;
  y: number;
  /** Screen pixels per world metre at this depth. */
  scale: number;
  depth: number;
}

/** As far back as a player's feet ever get (m from the front wall). */
const PLAY_BACK = 9.5;

/**
 * Pinhole camera in the umpire's chair: high behind the back wall, looking
 * down the court. World: x across court, y up, z away from the front wall.
 */
export class Camera {
  readonly pos = { x: COURT.width / 2, y: 6.8, z: 15.5 };
  private sinP: number;
  private cosP: number;
  focal = 600;
  cx = 640;
  cy = 300;

  constructor(pitch = 0.36) {
    this.sinP = Math.sin(pitch);
    this.cosP = Math.cos(pitch);
  }

  project(x: number, y: number, z: number): Projected {
    const dx = x - this.pos.x;
    const dy = y - this.pos.y;
    const fwd = this.pos.z - z;
    const depth = Math.max(0.05, fwd * this.cosP - dy * this.sinP);
    const up = dy * this.cosP + fwd * this.sinP;
    const scale = this.focal / depth;
    return { x: this.cx + dx * scale, y: this.cy - up * scale, scale, depth };
  }

  /**
   * Zoom in as far as play allows: the front wall's out line at `top`, the
   * floor by the back glass at `bottom` (margins, px). The plaster above the
   * out line and the last few centimetres of floor may run off the screen.
   */
  fit(viewW: number, viewH: number, m: { top: number; bottom: number; side: number }): void {
    const { width: W, frontOut } = COURT;
    this.focal = 1;
    this.cx = 0;
    this.cy = 0;
    const far = this.project(W / 2, frontOut + 0.05, 0);
    const near = this.project(W, 0, PLAY_BACK);
    this.focal = Math.min((viewW / 2 - m.side) / near.x, (viewH - m.top - m.bottom) / (near.y - far.y));
    this.cx = viewW / 2;
    this.cy = m.top - far.y * this.focal;
  }
}
