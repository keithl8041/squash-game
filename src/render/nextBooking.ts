/**
 * The two on the bench have the court after you. When it's nearly time they
 * get up and stand at the glass, and one of them knocks on it. This is only
 * where they are; `scenes/nextOn.ts` decides when, and what they say.
 */

interface Spot { x: number; z: number }

/** Where each sits, and where they stand: just outside the right-hand glass. */
export const BENCH_X = 9.6;
const SEATS: readonly Spot[] = [{ x: BENCH_X, z: 5.2 }, { x: BENCH_X, z: 6.7 }];
const GLASS: readonly Spot[] = [{ x: 7.1, z: 5.4 }, { x: 7.2, z: 6.6 }];
const PACE = 1.3;
/** The second one gets up a moment later (s). */
const AFTER = 0.7;
/** Three raps, and the hand's down again (s). */
export const KNOCK = 0.95;

export class NextBooking {
  readonly people = SEATS.map((s) => ({ ...s, seated: true, walking: false, dist: 0 }));
  /** Since the last knock began, or null. */
  knocking: number | null = null;
  private up = -1;

  /** Up off the bench. `already`: they've been standing there a while. */
  getUp(already = false): void {
    if (this.up >= 0) return;
    this.up = already ? 1e3 : 0;
    if (already) this.people.forEach((p, i) => Object.assign(p, GLASS[i], { seated: false }));
  }

  /** At the glass, both of them. */
  get there(): boolean {
    return this.up >= 0 && this.people.every((p, i) => !p.seated && !p.walking && p.x === GLASS[i].x);
  }

  knock(): void {
    if (this.there) this.knocking = 0;
  }

  update(dt: number): void {
    if (this.knocking !== null && (this.knocking += dt) > KNOCK) this.knocking = null;
    if (this.up < 0) return;
    this.up += dt;
    this.people.forEach((p, i) => {
      if (this.up < i * AFTER) return;
      p.seated = false;
      const [dx, dz] = [GLASS[i].x - p.x, GLASS[i].z - p.z];
      const d = Math.hypot(dx, dz);
      const go = PACE * dt;
      p.walking = d > go;
      if (p.walking) {
        p.x += (dx / d) * go;
        p.z += (dz / d) * go;
        p.dist += go;
      } else Object.assign(p, GLASS[i]);
    });
  }
}
