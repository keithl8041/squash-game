import { describe, expect, it } from 'vitest';
import { SOUNDS, SOUND_IDS } from '../src/audio/sounds';
import { courtImpulse, synthesize } from '../src/audio/synth';
import brief from '../SOUND_BRIEF.md?raw';

const SR = 48000;

describe('placeholder sounds', () => {
  it('every sound in the list has a synthesised placeholder that is clean and short', () => {
    for (const id of SOUND_IDS) {
      const a = synthesize(id, SR, 1);
      let peak = 0;
      for (const v of a) {
        expect(Number.isFinite(v), id).toBe(true);
        peak = Math.max(peak, Math.abs(v));
      }
      expect(peak, id).toBeGreaterThan(0.1);
      expect(peak, id).toBeLessThanOrEqual(0.9 + 1e-6);
      expect(a.length / SR, id).toBeLessThan(id === 'applause' || id === 'match_won' ? 3 : 1);
    }
  });

  it('variations differ but are repeatable', () => {
    const a = synthesize('racket_hard', SR, 1);
    const b = synthesize('racket_hard', SR, 2);
    expect(a).toEqual(synthesize('racket_hard', SR, 1));
    expect(a).not.toEqual(b);
  });

  it('court reverb is stereo and decays', () => {
    const [l, r] = courtImpulse(SR);
    expect(l.length).toBe(r.length);
    const energy = (x: Float32Array, from: number, to: number) => x.slice(from, to).reduce((s, v) => s + v * v, 0);
    expect(energy(l, 0, SR * 0.1)).toBeGreaterThan(energy(l, SR * 0.5, SR * 0.6) * 20);
  });

  it('every listed sound says what to record', () => {
    for (const id of SOUND_IDS) expect(SOUNDS[id].what.length).toBeGreaterThan(5);
  });
});

describe('SOUND_BRIEF.md', () => {
  it('lists every sound id', () => {
    for (const id of SOUND_IDS) expect(brief, id).toContain(`\`${id}\``);
  });
});
