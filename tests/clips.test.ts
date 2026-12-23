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
const SWINGS: ShotKind[] = ['drive', 'crossDrive', 'kill', 'crossKill', 'boast', 'drop', 'crossDrop', 'hardServe', 'cornerServe'];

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
      // At least the chain's own lead, and still one connected movement.
      expect(peak.chest[1] - peak.hip[1]).toBeGreaterThanOrEqual(CHAIN.hips - CHAIN.chest - 0.003);
      expect(peak.chest[1] - peak.hip[1]).toBeLessThan(0.05);
    }
  });

  it('the follow-through stays compact: the racket never finishes far above the head', () => {
    for (const kind of ['drive', 'crossDrive', 'kill', 'crossKill', 'boast', 'drop', 'hardServe'] as ShotKind[]) {
      const k = buildSkeleton(clipPose(CLIPS[kind], clipEnd(CLIPS[kind])));
      expect(k.racketHead[1], kind).toBeLessThan(k.head[1] + 0.45);
    }
  });

  it('the racket head swings through contact on a curve, not a straight line', () => {
    for (const kind of ['drive', 'crossDrive', 'kill', 'crossKill', 'boast', 'hardServe', 'lob'] as ShotKind[]) {
      const pts: V[] = [];
      for (let t = -0.07; t <= 0.05; t += 0.01) pts.push(buildSkeleton(clipPose(CLIPS[kind], t)).racketHead as V);
      // Furthest the path strays from the straight line between its ends.
      const a = pts[0];
      const b = pts[pts.length - 1];
      const ab = sub(b, a);
      const L = Math.hypot(...ab);
      let bow = 0;
      for (const p of pts) {
        const ap = sub(p, a);
        const along = (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L;
        bow = Math.max(bow, Math.sqrt(Math.max(0, ap[0] ** 2 + ap[1] ** 2 + ap[2] ** 2 - along ** 2)));
      }
      expect(bow, kind).toBeGreaterThan(0.08);
    }
  });
});
