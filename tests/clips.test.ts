import { describe, expect, it } from 'vitest';
import { CHAIN, CLIPS, clipPose, clipEnd, clipStart } from '../src/render/clips';
import { buildSkeleton } from '../src/render/rig';
import type { ShotKind } from '../src/game/shots';

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const angle = (a: V, b: V) => {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return (Math.acos(Math.max(-1, Math.min(1, d / (Math.hypot(...a) * Math.hypot(...b))))) * 180) / Math.PI;
};
/** Wrist angle: between the forearm and the racket shaft (0 = straight on). */
const wrist = (kind: ShotKind, t: number) => {
  const k = buildSkeleton(clipPose(CLIPS[kind], t));
  return angle(sub(k.handR, k.elbowR), k.racketDir);
};
const SWINGS: ShotKind[] = ['drive', 'crossDrive', 'boast', 'drop', 'crossDrop', 'hardServe', 'cornerServe'];

describe('stroke clips', () => {
  it('every clip is in time order and runs from the turn to after contact', () => {
    for (const clip of Object.values(CLIPS)) {
      const ts = clip.keys.map((k) => k.t);
      expect(ts).toEqual([...ts].sort((a, b) => a - b));
      expect(clipStart(clip)).toBeLessThan(clip.top);
      expect(clip.top).toBeLessThan(0);
      expect(clipEnd(clip)).toBeGreaterThan(0.15);
    }
  });

  it('wrist cocked in the backswing and the slot, then released by contact', () => {
    for (const kind of SWINGS) {
      const top = wrist(kind, CLIPS[kind].top);
      const atContact = wrist(kind, 0);
      expect(top, `${kind} top`).toBeGreaterThan(35);
      expect(atContact, `${kind} contact`).toBeLessThan(top + 5);
      expect(atContact, `${kind} contact`).toBeLessThan(95);
    }
  });

  it('kinetic chain: hips turn fastest before the shoulders, and the racket hand fastest after them', () => {
    for (const kind of ['drive', 'crossDrive', 'hardServe'] as ShotKind[]) {
      const clip = CLIPS[kind];
      const dt = 0.002;
      let peak = { hip: [0, 0], chest: [0, 0], hand: [0, 0] };
      for (let t = clip.top; t < 0.05; t += dt) {
        const a = clipPose(clip, t);
        const b = clipPose(clip, t + dt);
        const hip = Math.abs((b.hipYaw ?? 0) - (a.hipYaw ?? 0)) / dt;
        const chest = Math.abs(b.torsoYaw - a.torsoYaw) / dt;
        const hand = Math.hypot(...sub(b.hand as V, a.hand as V)) / dt;
        if (hip > peak.hip[0]) peak = { ...peak, hip: [hip, t] };
        if (chest > peak.chest[0]) peak = { ...peak, chest: [chest, t] };
        if (hand > peak.hand[0]) peak = { ...peak, hand: [hand, t] };
      }
      expect(peak.hip[1], kind).toBeLessThan(peak.chest[1]);
      expect(peak.chest[1], kind).toBeLessThanOrEqual(peak.hand[1]);
      expect(peak.chest[1] - peak.hip[1]).toBeCloseTo(CHAIN.hips - CHAIN.chest, 2);
    }
  });

  it('the follow-through stays compact: the racket never finishes far above the head', () => {
    for (const kind of ['drive', 'crossDrive', 'boast', 'drop', 'hardServe'] as ShotKind[]) {
      const k = buildSkeleton(clipPose(CLIPS[kind], clipEnd(CLIPS[kind])));
      expect(k.racketHead[1], kind).toBeLessThan(k.head[1] + 0.45);
    }
  });
});
