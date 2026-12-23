import { clamp, lerp } from '../engine/math';
import type { V3 } from './rig';

/**
 * Planted-foot stepping. Each foot stays put on the floor (in world space)
 * until it falls too far from where the stance wants it, then steps there in
 * an arc, aimed a little ahead of the body so a moving player keeps up. One
 * foot steps at a time. Shuffles, backpedals, the step into a lunge and the
 * push back out of it all come from the stance the pose asks for; the split
 * step is a small hop landing slightly wider.
 */

/**
 * A foot steps once it's this far (m) from where it belongs: small
 * adjustments at rest; at a run it stays planted until it's well behind the
 * hips (a planted foot can only be about 0.45 m from the hips before the leg
 * runs out, so long strides come from time in the air).
 */
const STEP_AT = 0.17;
const STEP_AT_RUN = 0.34;
/** A planted foot this far (m, flat) from the hip must step now, whatever the other is doing: never drag a leg. */
const MUST_STEP = 0.56;
/** Step duration (s): unhurried at rest, quick at a sprint. */
const STEP_SLOW = 0.27;
const STEP_FAST = 0.3;
/** Lift at the top of a step (m): a running knee drives up. */
const LIFT_SLOW = 0.06;
const LIFT_FAST = 0.25;
/** The arms follow the legs with this much lag (s), and swing fully with the feet this far apart (m). */
const GAIT_LAG = 0.045;
const GAIT_SPAN = 0.7;
/** How far ahead a step lands, as a fraction of the distance the body travels during it (about 0.5 m at 4.3 m/s). */
const LEAD = 0.97;
/** At a full run the foot reaches this much further (m), landing in front of the hips rather than under them. */
const REACH_AHEAD = 0.24;
/** At speed, the next step may start once the one in the air is this far through: both feet briefly off the floor, as in running. */
const OVERLAP_RUN = 0.7;
/** How quickly a foot in the air follows a change of course (1/s). */
const RETARGET = 14;
/** Split step: hop height (m) and length (s); the stance lands this much wider. */
const HOP_HEIGHT = 0.07;
const HOP_TIME = 0.2;
const HOP_WIDEN = 0.06;
const FULL_SPEED = 4.8;

interface FootState {
  /** Planted position (world x, z), or the step's start. */
  x: number;
  z: number;
  /** Step in progress: target and progress 0..1. */
  to: [number, number] | null;
  u: number;
  dur: number;
  lift: number;
}

export interface Feet {
  /** Foot positions in body space, y = lift off the floor. */
  L: V3;
  R: V3;
  /** Whole-body hop (m), for the split step. */
  hop: number;
  /** Which foot leads along the run: 1 = right well ahead, -1 = left. The arms swing against it. */
  gait: number;
}

export interface BodyFrame {
  x: number;
  z: number;
  facing: number;
  vx: number;
  vz: number;
}

const toWorld = (b: BodyFrame, l: V3): [number, number] => {
  const c = Math.cos(b.facing);
  const s = Math.sin(b.facing);
  return [b.x + c * l[0] - s * l[2], b.z + s * l[0] + c * l[2]];
};

const toLocal = (b: BodyFrame, x: number, z: number, y: number): V3 => {
  const dx = x - b.x;
  const dz = z - b.z;
  const c = Math.cos(b.facing);
  const s = Math.sin(b.facing);
  return [c * dx + s * dz, y, -s * dx + c * dz];
};

export class Stepper {
  private feet: [FootState, FootState] | null = null;
  private hopT = -1;
  private gait = 0;
  /** Which foot stepped last (so they alternate). */
  private last: 0 | 1 = 1;

  /** Start a split-step hop. */
  splitStep(): void {
    if (this.hopT < 0) this.hopT = 0;
  }

  /**
   * Advance by dt. `want` is where the stance puts each foot (body space,
   * from the pose without any run cycle). Returns the feet to draw.
   */
  update(dt: number, body: BodyFrame, want: [V3, V3]): Feet {
    const speed = Math.hypot(body.vx, body.vz);
    const k = clamp(speed / FULL_SPEED, 0, 1);
    const hopping = this.hopT >= 0;
    const widen = hopping ? HOP_WIDEN * Math.sin(Math.PI * clamp(this.hopT / HOP_TIME, 0, 1)) : 0;
    const targets = want.map((w, i) => toWorld(body, [w[0] + (i === 0 ? -widen : widen), 0, w[2]])) as [[number, number], [number, number]];
    if (!this.feet) {
      this.feet = targets.map(([x, z]) => ({ x, z, to: null, u: 0, dur: STEP_SLOW, lift: 0 })) as [FootState, FootState];
    }
    const feet = this.feet;

    /** Where a foot should come down, `t` from now: where the stance will be by then, and further ahead at a run. */
    const landing = (i: number, t: number): [number, number] => {
      const ahead = t * LEAD + (speed > 0.1 ? (REACH_AHEAD * k) / speed : 0);
      return [targets[i][0] + body.vx * ahead, targets[i][1] + body.vz * ahead];
    };

    // Steps in progress.
    for (const f of feet) {
      if (!f.to) continue;
      f.u += dt / f.dur;
      // Changing course mid-stride: the landing spot follows the body, less and less as the foot comes down.
      const i = f === feet[0] ? 0 : 1;
      const left = Math.max(0, 1 - f.u) * f.dur;
      const go = 1 - Math.exp(-dt * RETARGET * (1 - f.u));
      const to = landing(i, left);
      f.to = [lerp(f.to[0], to[0], go), lerp(f.to[1], to[1], go)];
      if (f.u >= 1) {
        f.x = f.to[0];
        f.z = f.to[1];
        f.to = null;
        f.u = 0;
      }
    }

    // Split step: both feet come off the floor together and land on the (wider) stance.
    let hop = 0;
    if (hopping) {
      this.hopT += dt;
      const u = clamp(this.hopT / HOP_TIME, 0, 1);
      hop = HOP_HEIGHT * Math.sin(Math.PI * u);
      if (u >= 1) {
        this.hopT = -1;
        feet.forEach((f, i) => {
          f.x = targets[i][0];
          f.z = targets[i][1];
          f.to = null;
        });
      }
    } else {
      // Mostly one step at a time; at speed the next may start as the last one comes down.
      const busy = feet.map((f) => (f.to ? f.u : 1));
      const free = (i: number) => !feet[i].to && busy[1 - i] >= lerp(1, OVERLAP_RUN, k);
      const err = feet.map((f, i) => (f.to ? 0 : Math.hypot(f.x - targets[i][0], f.z - targets[i][1])));
      // How far each planted foot is from the body (flat): past MUST_STEP it can't wait its turn.
      const reach = feet.map((f) => (f.to ? 0 : Math.hypot(f.x - body.x, f.z - body.z)));
      const limit = lerp(STEP_AT, STEP_AT_RUN, k);
      const urgent = [0, 1].filter((i) => !feet[i].to && reach[i] > MUST_STEP);
      const pick = urgent.length ? (urgent.length === 2 ? (reach[0] > reach[1] ? 0 : 1) : urgent[0]) : err[0] > err[1] + 0.02 ? 0 : err[1] > err[0] + 0.02 ? 1 : this.last === 0 ? 1 : 0;
      if ((free(pick) && err[pick] > limit) || urgent.includes(pick)) {
        const f = feet[pick];
        f.dur = lerp(STEP_SLOW, STEP_FAST, k);
        f.lift = lerp(LIFT_SLOW, LIFT_FAST, k) * clamp(err[pick] / 0.3, 0.4, 1);
        f.to = landing(pick, f.dur);
        f.u = 0;
        this.last = pick as 0 | 1;
      }
    }

    const out = feet.map((f) => {
      if (!f.to) return toLocal(body, f.x, f.z, 0);
      const e = f.u * f.u * (3 - 2 * f.u);
      return toLocal(body, lerp(f.x, f.to[0], e), lerp(f.z, f.to[1], e), f.lift * Math.sin(Math.PI * f.u));
    });
    // Feet apart along the way the body is going, eased so the arms never snap when a foot lands.
    const c = Math.cos(body.facing);
    const s = Math.sin(body.facing);
    const dx = c * (out[1][0] - out[0][0]) - s * (out[1][2] - out[0][2]);
    const dz = s * (out[1][0] - out[0][0]) + c * (out[1][2] - out[0][2]);
    const lead = speed > 0.3 ? clamp((dx * body.vx + dz * body.vz) / speed / GAIT_SPAN, -1, 1) : 0;
    this.gait += (lead - this.gait) * (1 - Math.exp(-dt / GAIT_LAG));
    return { L: out[0], R: out[1], hop, gait: this.gait };
  }
}
