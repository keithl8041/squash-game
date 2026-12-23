/** Real singles court dimensions, in metres. */
export const COURT = {
  width: 6.4,
  length: 9.75,
  wallHeight: 5.64,
  /** The club's roof. A ball that touches it is out. */
  ceiling: 6.5,
  frontOut: 4.57,
  backOut: 2.13,
  tin: 0.48,
  serviceLine: 1.78,
  shortLineZ: 5.49,
  boxSize: 1.6,
} as const;

export const T_POS = { x: COURT.width / 2, z: COURT.shortLineZ } as const;

/** Distance from the T within which a player counts as "on the T". */
export const T_RADIUS = 0.8;

/** The side-wall out line slopes from the front out line down to the back out line. */
export function sideOutHeight(z: number): number {
  const t = Math.min(1, Math.max(0, z / COURT.length));
  return COURT.frontOut + (COURT.backOut - COURT.frontOut) * t;
}

/** Standing in this service box? The middle of the body inside its lines means at least one foot is. */
export function inServiceBox(x: number, z: number, right: boolean): boolean {
  const { width: W, shortLineZ, boxSize } = COURT;
  const across = right ? W - x : x;
  return across <= boxSize && z >= shortLineZ && z <= shortLineZ + boxSize;
}

export function distToT(x: number, z: number): number {
  return Math.hypot(x - T_POS.x, z - T_POS.z);
}
