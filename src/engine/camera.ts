import { COURT } from '../game/court';

export interface Projected {
  x: number;
  y: number;
  /** Screen pixels per world metre at this depth. */
  scale: number;
  depth: number;
}

/**
 * Pinhole camera behind and above the back wall, looking at the front wall
 * and pitched down. World: x across court, y up, z away from the front wall.
 */
export class Camera {
  readonly pos = { x: COURT.width / 2, y: 4.8, z: 14.5 };
  private sinP: number;
  private cosP: number;
  focal = 600;
  cx = 640;
  cy = 300;

  constructor(pitch = 0.27) {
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

  /** Choose focal length and centre so the whole court fits the given box. */
  fit(viewW: number, viewH: number, m: { top: number; bottom: number; side: number }): void {
    const { width: W, length: L, wallHeight: H, backOut } = COURT;
    const pts: [number, number, number][] = [
      [0, 0, L], [W, 0, L], [0, H, 0], [W, H, 0], [0, backOut + 0.35, L], [W, backOut + 0.35, L],
    ];
    this.focal = 1;
    this.cx = 0;
    this.cy = 0;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, y, z] of pts) {
      const p = this.project(x, y, z);
      minU = Math.min(minU, p.x);
      maxU = Math.max(maxU, p.x);
      minV = Math.min(minV, -p.y);
      maxV = Math.max(maxV, -p.y);
    }
    this.focal = Math.min((viewW - 2 * m.side) / (maxU - minU), (viewH - m.top - m.bottom) / (maxV - minV));
    this.cx = viewW / 2 - ((maxU + minU) / 2) * this.focal;
    this.cy = m.top + maxV * this.focal;
  }
}
