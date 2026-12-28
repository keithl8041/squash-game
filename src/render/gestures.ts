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
    case 'swap':
      // Both hands to the grip, dead centre: the same in a mirror, so nothing jumps as it changes hands.
      return pose({ lean: 0.1, hipYaw: 0, footL: [-0.17, 0, 0], footR: [0.17, 0, 0], hand: [0, 1.03, -0.34], aim: [0, 1.6, -0.46], face: [0, 0, -1], free: [0, 0.98, -0.34], look: [0, 1.4, -1] });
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
    case 'stretch': {
      // One arm pulled across the chest, held there by the racquet arm.
      const pull = 0.03 * Math.sin(t * 3);
      return pose({ lean: 0.02, torsoYaw: 0.25, hand: [0.06, 1.26, -0.3], aim: [-0.25, 1.75, -0.32], face: [0, 0, -1], free: [0.3 + pull, 1.36, -0.26] });
    }
    case 'lunge': {
      // Calves: a long step forward, hands on the front knee, easing into it.
      const deep = 0.27 + 0.04 * Math.sin(t * 2.4);
      return pose({ crouch: deep, lean: 0.35, footL: [-0.12, 0, -0.46], footR: [0.13, 0, 0.42], heelR: 0.04, hand: [0.05, 0.72, -0.42], aim: [0.4, 0.5, -0.75], free: [-0.16, 0.7, -0.44] });
    }
    case 'glance':
    case 'glanceR': {
      // A look back over the shoulder, left or right: where are they standing?
      const way = kind === 'glance' ? -1 : 1;
      const u = step(t, 0.05, 0.3) * (1 - step(t, 0.6, 0.85));
      return pose({ lean: 0.08, torsoYaw: 0.55 * way * u, hipYaw: 0.12 * way * u, look: [1.4 * way * u, 1.5, lerp(-1, 0.9, u)] });
    }
    case 'check':
      // Racquet up in front, straightening the strings.
      return pose({ lean: 0.2, torsoYaw: 0.1, hand: [0.24, 1.02, -0.32], aim: [-0.1 + 0.03 * Math.sin(t * 16), 1.44, -0.5], face: [0.15, 0.35, 0.9], look: [0, 1.25, -0.8] });
    case 'tapShoe': {
      // Two knocks of the racquet on the side of the shoe.
      const knock = 0.5 + 0.5 * Math.cos(2 * Math.PI * clamp((t - 0.15) / 0.24, 0, 2));
      return pose({ crouch: 0.16, lean: 0.5, side: 0.12, hand: [0.36 + 0.1 * knock, 0.56, -0.12], aim: [0.24 + 0.24 * knock, 0.02, -0.12], face: [1, 0, 0], look: [0.3, 0, -0.5] });
    }
    case 'loosen': {
      // Shoulders rolled one way, then the other.
      const s = Math.sin(2 * Math.PI * clamp(t / 0.85, 0, 1));
      return pose({ lean: 0.02, side: 0.16 * s, torsoYaw: 0.22 * s, hand: [0.4, 0.84 + 0.05 * s, -0.08], aim: [0.55, 0.3, -0.4] });
    }
    case 'drink':
    case 'towel': {
      // Down for it by the back wall, up to the face, and put it back.
      const up = step(t, 0.4, 0.85) * (1 - step(t, 1.75, 2.15));
      const down = step(t, 0, 0.3) * (1 - up);
      const wipe = kind === 'towel' ? 0.1 * Math.sin(t * 11) * up : 0;
      return pose({
        crouch: lerp(0.05, 0.42, down), lean: lerp(kind === 'drink' ? -0.06 : 0.2, 0.95, down),
        footL: [-0.2, 0, -0.2 * down], footR: [0.2, 0, 0.22 * down], heelR: 0.08 * down,
        hand: [0.36, lerp(0.86, 0.6, down), -0.12], aim: [0.5, 0.4, -0.5],
        free: kind === 'drink' ? [lerp(-0.2, -0.05, up), lerp(0.28, 1.72, up), lerp(-0.42, -0.31, up)] : [lerp(-0.2, -0.04, up) + wipe, lerp(0.28, 1.6, up), lerp(-0.42, -0.2, up)],
        look: kind === 'drink' && up > 0.5 ? [0, 2.1, -1] : [0, lerp(0.4, 1.3, up), -1],
      });
    }
    case 'spinRacquet': {
      // Stood on its head and spun, slowing down; then picked up to see which way it landed.
      const a = 22 * (1 - Math.pow(1 - clamp(t / 1.25, 0, 1), 2));
      const up = step(t, 1.3, 1.6);
      return pose({ crouch: lerp(0.2, 0.06, up), lean: lerp(0.42, 0.16, up), hand: [0.16, lerp(0.7, 1.1, up), -0.46], aim: [0.16, lerp(0.02, 1.3, up), lerp(-0.5, -1.0, up)], face: [Math.cos(a), 0, Math.sin(a)], look: [0.16, lerp(0.3, 1, up), -0.8] });
    }
    case 'toes': {
      // Up and down on the toes.
      const up = Math.abs(Math.sin(t * 9));
      return pose({ crouch: 0.17 - 0.09 * up, lean: 0.24, heelL: 0.07 * up, heelR: 0.07 * up, footL: [-0.21, 0, 0], footR: [0.21, 0, 0], hand: [0.28, 1.0, -0.3], aim: [0.06, 1.42, -0.62], face: [0.7, 0, -0.6], free: [-0.18, 1.06, -0.34] });
    }
    case 'twirl': {
      // The grip spun in the fingers, twice round.
      const a = 4 * Math.PI * step(t, 0.12, 0.9);
      return pose({ crouch: 0.08, lean: 0.16, hand: [0.24, 1.0, -0.34], aim: [0.1, 1.5, -0.62], face: [Math.cos(a), 0, Math.sin(a)], free: [-0.12, 1.06, -0.34] });
    }
    case 'tug': {
      // Shorts hitched up at the hip.
      const u = step(t, 0.15, 0.35) * (1 - step(t, 0.45, 0.65));
      return pose({ lean: 0.1, side: -0.06, hand: [0.32, 0.88, -0.2], aim: [0.42, 0.45, -0.6], free: [-0.23, 0.9 + 0.08 * u, 0.0], look: [-0.15, 0.8, -1] });
    }
    case 'brow': {
      // The back of the hand across the forehead.
      const u = step(t, 0.2, 0.75);
      return pose({ lean: 0.08, crouch: 0.05, free: [lerp(0.1, -0.16, u), 1.7, -0.19], look: [0, 1.35, -1] });
    }
    case 'lace': {
      // Down on one knee, both hands at the front shoe.
      const tie = 0.03 * Math.sin(t * 13);
      return pose({ crouch: 0.46, lean: 0.85, footL: [-0.14, 0, -0.3], footR: [0.16, 0, 0.34], heelR: 0.12, hand: [-0.04 + tie, 0.24, -0.42], aim: [0.5, 0.06, -0.62], face: [0, 1, 0], free: [-0.2 - tie, 0.24, -0.42], look: [-0.14, 0.1, -0.4] });
    }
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
    // A left-hander is drawn mirrored, but the receiver is where they are.
    const seen = !inp.lefty ? kind : kind === 'glance' ? 'glanceR' : kind === 'glanceR' ? 'glance' : kind;
    const g = gesturePose(seen, t);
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
