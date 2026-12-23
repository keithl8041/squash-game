// What players do between shots: reactions to a point, picking the ball up,
// throwing, catching and bouncing it. Each is a pose for a moment in time,
// for a right-hander (left-handers are mirrored), laid over the base pose.
import { clamp, lerp } from '../engine/math';
import { ACT_TIME, type ActKind } from '../game/reactions';
import { lerpPose, type Pose, type RigInput, type V3 } from './rig';

/** Eases in over this long, and out over the last of it (s). */
const IN = 0.16;
const OUT = 0.28;
/** One gesture gives way to the next over this long (s). */
const CROSS = 0.18;

const STAND: Pose = {
  crouch: 0.04,
  lean: 0.06,
  torsoYaw: 0,
  footL: [-0.17, 0, 0.02],
  footR: [0.17, 0, -0.02],
  hand: [0.34, 0.86, -0.14],
  aim: [0.4, 0.4, -0.5],
  face: [1, 0, 0],
  free: [-0.32, 0.84, -0.08],
};

const pose = (p: Partial<Pose>): Pose => ({ ...STAND, ...p });
const smooth = (u: number) => u * u * (3 - 2 * u);
const step = (t: number, from: number, to: number) => smooth(clamp((t - from) / (to - from), 0, 1));

/** The gesture's pose, `t` seconds in. */
export function gesturePose(kind: ActKind, t: number): Pose | null {
  switch (kind) {
    case 'fist': {
      // A quick clench of the free hand by the shoulder, pulled down once.
      const pull = step(t, 0.12, 0.3) * (1 - 0.5 * step(t, 0.4, 0.7));
      return pose({ lean: 0.1 + 0.08 * pull, crouch: 0.06 + 0.05 * pull, free: [-0.3, 1.42 - 0.24 * pull, -0.32] });
    }
    case 'bigFist': {
      // Wound up high, then two hard pumps.
      const pump = 0.5 - 0.5 * Math.cos(2 * Math.PI * clamp((t - 0.15) / 0.42, 0, 2));
      return pose({ crouch: 0.08 + 0.14 * pump, lean: 0.02 + 0.2 * pump, side: -0.08, free: [-0.34, 1.78 - 0.5 * pump, -0.3], hand: [0.42, 1.02, -0.2], aim: [0.62, 1.5, -0.4] });
    }
    case 'headDown':
      return pose({ lean: 0.5, crouch: 0.06, hand: [0.26, 0.78, -0.26], aim: [0.3, 0.25, -0.5], free: [-0.26, 0.78, -0.24] });
    case 'strings': {
      // Racquet up in front, picking at the strings as if they were to blame.
      const pick = 0.03 * Math.sin(t * 15);
      return pose({ lean: 0.24, torsoYaw: 0.1, hand: [0.26, 1.02, -0.3], aim: [-0.12, 1.42, -0.48], face: [0.15, 0.35, 0.9], free: [-0.1 + pick, 1.32, -0.42], look: [0, 1.2, -1] });
    }
    case 'applaud': {
      // Too good: hand against the strings.
      const clap = 0.09 * (0.5 + 0.5 * Math.cos(t * 19));
      return pose({ hand: [0.3, 1.12, -0.34], aim: [0.02, 1.62, -0.44], face: [-0.95, 0, 0.25], free: [-0.02 - clap, 1.44, -0.42], lean: 0.08 });
    }
    case 'argue': {
      // Arms out wide: how is that not mine?
      const beat = 0.06 * Math.sin(clamp(t, 0, 0.9) * 13);
      return pose({ lean: 0.02, hand: [0.62, 1.16 + beat, -0.26], aim: [1.1, 1.3 + beat, -0.5], face: [0, 1, 0], free: [-0.64, 1.18 + beat, -0.28] });
    }
    case 'shrug':
      return pose({ lean: 0.05, side: 0.05, hand: [0.46, 1.04, -0.26], aim: [0.8, 1.35, -0.5], face: [0, 1, 0], free: [-0.48, 1.08, -0.28] });
    case 'slump':
      // Bent over, hands on knees.
      return pose({ crouch: 0.2, lean: 0.85, footL: [-0.22, 0, 0.02], footR: [0.22, 0, -0.02], hand: [0.22, 0.62, -0.26], aim: [0.42, 0.24, -0.62], free: [-0.22, 0.6, -0.26] });
    case 'armsUp': {
      const bob = 0.05 * Math.sin(t * 11);
      return pose({ crouch: 0.02, lean: -0.12, hand: [0.4, 1.86 + bob, -0.1], aim: [0.55, 2.4 + bob, -0.12], face: [0, 0, -1], free: [-0.42, 1.88 + bob, -0.1] });
    }
    case 'despair':
      // Hands on head.
      return pose({ lean: 0.14, crouch: 0.08, elbow: 1.2, hand: [0.17, 1.62, -0.08], aim: [0.3, 2.0, 0.35], face: [1, 0, 0], free: [-0.15, 1.64, -0.08] });
    case 'shake':
      return pose({ lean: 0.12, torsoYaw: 0.25, free: [-0.05, 1.05, -0.4] });
    case 'scoop': {
      // Down with the knees, and up again with the ball.
      const down = 1 - step(t, 0.08, 0.26);
      return pose({ crouch: lerp(0.08, 0.42, down), lean: lerp(0.12, 0.95, down), footL: [-0.2, 0, -0.2], footR: [0.2, 0, 0.22], heelR: 0.08 * down, hand: [0.36, lerp(0.95, 0.6, down), -0.1], aim: [0.5, lerp(0.6, 0.45, down), -0.6], free: [-0.18, lerp(1.0, 0.3, down), -0.42] });
    }
    case 'throw': {
      // Underarm, following through toward them.
      const u = step(t, 0, 0.16);
      return pose({ lean: 0.16, torsoYaw: 0.15 + 0.15 * u, free: [-0.2, lerp(1.0, 1.5, u), lerp(-0.3, -0.5, u)] });
    }
    case 'catch':
      return pose({ lean: 0.1, free: [-0.22, 1.15, -0.42] });
    case 'bounce':
      return pose({ crouch: 0.14, lean: 0.38, footL: [-0.22, 0, 0.02], footR: [0.22, 0, -0.02], look: [0, 0.6, -1] });
    default:
      return null;
  }
}

/** How strongly it shows, `t` seconds in. */
function strength(kind: ActKind, t: number): number {
  return smooth(clamp(t / IN, 0, 1)) * smooth(clamp((ACT_TIME[kind] - t) / OUT, 0, 1));
}

/** Hand to the middle of the strings (m), and how far the racquet tips down when bouncing the ball. */
const TO_STRINGS = 0.48;
const TIP = 0.2;

/** Racquet flat and face down over the ball, hand above and behind it. */
function overBall(p: Pose, s: V3, k: number): Pose {
  const flat = Math.sqrt(TO_STRINGS * TO_STRINGS - TIP * TIP);
  const [dx, dz] = [0.3 - s[0], 0.02 - s[2]];
  const l = Math.hypot(dx, dz) || 1;
  const hand: V3 = [s[0] + (dx / l) * flat, s[1] + TIP, s[2] + (dz / l) * flat];
  return lerpPose(p, { ...p, hand, aim: s, face: [0, -1, 0], elbow: 0, tuck: 0 }, k, 0);
}

/** Lay the gesture, and wherever the hands have to be, over the base pose. */
export function withAct(base: Pose, inp: RigInput): Pose {
  const { act } = inp;
  let p = base;
  // On the move, the legs keep running and the body stays over them.
  const still = 1 - clamp((inp.speed - 0.4) / 1.4, 0, 1);
  const lay = (kind: ActKind, t: number, k: number) => {
    const g = gesturePose(kind, t);
    if (!g || k <= 0) return;
    // A racquet that's waiting for the ball is placed below, not by the pose.
    p = lerpPose(p, { ...g, crouch: lerp(base.crouch, g.crouch, Math.max(still, kind === 'scoop' ? 0.7 : 0)) }, k, k * still);
  };
  if (act) {
    if (act.prev) lay(act.prev.kind, act.prev.t, strength(act.prev.kind, act.prev.t) * (1 - clamp(act.t / CROSS, 0, 1)));
    lay(act.kind, act.t, strength(act.kind, act.t));
    if (act.kind === 'bounce' && inp.stringsLocal) p = overBall(p, inp.stringsLocal, smooth(clamp(act.t / 0.3, 0, 1)));
  }
  const k = smooth(clamp(inp.handHold ?? 0, 0, 1));
  if (k > 0 && inp.handLocal) {
    // Reaching across the body, the shoulders come round with it.
    const h = inp.handLocal;
    const turn = clamp((h[0] + 0.1) * 2, 0, 1);
    p = { ...p, torsoYaw: p.torsoYaw + turn * k, free: [lerp(p.free[0], h[0], k), lerp(p.free[1], h[1], k), lerp(p.free[2], h[2], k)] };
  }
  return p;
}
