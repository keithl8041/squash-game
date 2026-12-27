import { mulberry32, type Rng } from '../engine/math';
import type { SoundId } from './sounds';

/**
 * Placeholder sounds, synthesised from scratch (no audio files). Each call
 * makes one variation: the rng nudges pitch and timing so repeats differ.
 * Output is mono, dry (the engine adds the court's reverb), peak ≤ 0.9.
 */
type Gen = (sr: number, rng: Rng) => Float32Array;

const TAU = Math.PI * 2;

function buf(sr: number, seconds: number): Float32Array {
  return new Float32Array(Math.ceil(sr * seconds));
}

const jit = (rng: Rng, amt: number) => 1 + (rng() * 2 - 1) * amt;

interface ToneOpts {
  f0: number;
  /** Pitch the tone glides to (exponentially, over `decay`). */
  f1?: number;
  /** Amplitude time constant (s). */
  decay: number;
  amp: number;
  start?: number;
  attack?: number;
}

/** Decaying sine with a pitch glide: the body of thuds and knocks. */
function tone(out: Float32Array, sr: number, o: ToneOpts): void {
  const f1 = o.f1 ?? o.f0;
  const start = Math.floor((o.start ?? 0) * sr);
  const attack = o.attack ?? 0.001;
  let phase = 0;
  for (let i = start; i < out.length; i++) {
    const t = (i - start) / sr;
    const env = Math.min(1, t / attack) * Math.exp(-t / o.decay);
    if (env < 1e-4 && t > attack) break;
    const f = f1 + (o.f0 - f1) * Math.exp(-t / (o.decay * 0.6));
    phase += (TAU * f) / sr;
    out[i] += Math.sin(phase) * env * o.amp;
  }
}

interface NoiseOpts {
  amp: number;
  decay: number;
  /** One-pole low-pass amount 0..1 (1 = no filtering). */
  lp: number;
  /** Subtract a low-passed copy to make it high-passed (0 = off). */
  hp?: number;
  start?: number;
  attack?: number;
}

/** Filtered noise burst: clicks, scuffs, skids, the "air" in a hit. */
function noise(out: Float32Array, sr: number, rng: Rng, o: NoiseOpts): void {
  const start = Math.floor((o.start ?? 0) * sr);
  const attack = o.attack ?? 0.0005;
  let lp = 0;
  let hpState = 0;
  for (let i = start; i < out.length; i++) {
    const t = (i - start) / sr;
    const env = Math.min(1, t / attack) * Math.exp(-t / o.decay);
    if (env < 1e-4 && t > attack) break;
    const n = rng() * 2 - 1;
    lp += (n - lp) * o.lp;
    let v = lp;
    if (o.hp) {
      hpState += (v - hpState) * o.hp;
      v -= hpState;
    }
    out[i] += v * env * o.amp;
  }
}

/**
 * Rubber gripping and slipping on a wooden floor: noise ringing at a few
 * related pitches, chopped up unevenly. Breathy, not a whistle.
 */
function rub(out: Float32Array, sr: number, rng: Rng, f0: number, dur: number, amp: number, start = 0): void {
  const s0 = Math.floor(start * sr);
  const n = Math.floor(dur * sr);
  const bands = [[1, 1], [1.52, 0.4], [2.1, 0.15]].map(([k, a]) => ({ k: k * jit(rng, 0.04), a, y1: 0, y2: 0 }));
  const bend = 0.1 + rng() * 0.12;
  const r = Math.exp((-Math.PI * 170) / sr);
  let grip = 1;
  let next = 0;
  let level = 1;
  for (let i = 0; i < n && s0 + i < out.length; i++) {
    const k = i / n;
    if (i >= next) {
      grip = 0.35 + rng() * 0.65;
      next = i + sr * (0.004 + rng() * 0.008);
    }
    level += (grip - level) * 0.01;
    const x = (rng() * 2 - 1) * 0.02;
    const env = Math.min(1, k / 0.15) * Math.pow(1 - k, 1.5);
    // The pitch sags as the foot settles.
    const f = f0 * (1 - bend * k);
    let v = 0;
    for (const b of bands) {
      const y = x + 2 * r * Math.cos((TAU * f * b.k) / sr) * b.y1 - r * r * b.y2;
      b.y2 = b.y1;
      b.y1 = y;
      v += y * b.a;
    }
    out[s0 + i] += v * env * level * amp;
  }
}

function normalize(out: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (let i = 0; i < out.length; i++) m = Math.max(m, Math.abs(out[i]));
  if (m > 0) for (let i = 0; i < out.length; i++) out[i] *= peak / m;
  return out;
}

/** Racket strike: string "crack" (noise click) plus a frame knock. */
function racket(sr: number, rng: Rng, crack: number, body: number, decay: number): Float32Array {
  const out = buf(sr, 0.18);
  noise(out, sr, rng, { amp: crack, decay: 0.004 * jit(rng, 0.2), lp: 0.9, hp: 0.05 });
  tone(out, sr, { f0: body * 1.6 * jit(rng, 0.05), f1: body, decay: decay * jit(rng, 0.15), amp: 0.7 });
  tone(out, sr, { f0: body * 2.7 * jit(rng, 0.05), decay: decay * 0.4, amp: 0.25 });
  return normalize(out);
}

/** Ball into a wall: low hollow thud with a slap on top. */
function wall(sr: number, rng: Rng, low: number, slap: number, decay: number, ring = 0): Float32Array {
  const out = buf(sr, 0.3);
  tone(out, sr, { f0: low * 1.9 * jit(rng, 0.06), f1: low * jit(rng, 0.06), decay: decay * jit(rng, 0.15), amp: 0.9 });
  noise(out, sr, rng, { amp: slap, decay: 0.006, lp: 0.35 });
  if (ring) tone(out, sr, { f0: 1350 * jit(rng, 0.05), decay: 0.06, amp: ring });
  return normalize(out);
}

function claps(sr: number, rng: Rng, seconds: number): Float32Array {
  const out = buf(sr, seconds);
  const count = Math.floor(seconds * 55);
  for (let c = 0; c < count; c++) {
    // Applause swells quickly, then thins out.
    const u = rng();
    const t = seconds * (u < 0.25 ? u * 1.2 : 0.3 + Math.pow(rng(), 1.6) * 0.68);
    noise(out, sr, rng, { amp: 0.25 + rng() * 0.3, decay: 0.006 + rng() * 0.006, lp: 0.5 + rng() * 0.3, hp: 0.08, start: t });
  }
  return normalize(out, 0.7);
}

function chime(sr: number, notes: number[], step: number, decay: number): Float32Array {
  const out = buf(sr, step * notes.length + decay * 5);
  notes.forEach((f, i) => {
    tone(out, sr, { f0: f, decay, amp: 0.6, start: i * step, attack: 0.004 });
    tone(out, sr, { f0: f * 2, decay: decay * 0.5, amp: 0.2, start: i * step, attack: 0.004 });
  });
  return normalize(out, 0.6);
}

function blip(sr: number, f: number, dur: number): Float32Array {
  const out = buf(sr, dur + 0.02);
  tone(out, sr, { f0: f, decay: dur * 0.35, amp: 0.6, attack: 0.002 });
  noise(out, sr, mulberry32(1), { amp: 0.1, decay: 0.002, lp: 0.6 });
  return normalize(out, 0.45);
}

const GENERATORS: Record<SoundId, Gen> = {
  racket_hard: (sr, rng) => racket(sr, rng, 1.0, 620, 0.025),
  racket_soft: (sr, rng) => racket(sr, rng, 0.35, 480, 0.018),
  racket_lob: (sr, rng) => racket(sr, rng, 0.5, 430, 0.03),
  racket_volley: (sr, rng) => racket(sr, rng, 0.8, 700, 0.022),
  racket_whiff: (sr, rng) => {
    const out = buf(sr, 0.25);
    // Swish: band of noise that swells and falls.
    noise(out, sr, rng, { amp: 1, decay: 0.07 * jit(rng, 0.2), lp: 0.25, hp: 0.04, attack: 0.08 });
    return normalize(out, 0.5);
  },
  wall_front: (sr, rng) => wall(sr, rng, 140, 0.5, 0.06),
  wall_side: (sr, rng) => wall(sr, rng, 175, 0.4, 0.045),
  nick: (sr, rng) => wall(sr, rng, 120, 0.55, 0.03),
  wall_glass: (sr, rng) => wall(sr, rng, 115, 0.3, 0.05, 0.22),
  floor_bounce: (sr, rng) => {
    const out = buf(sr, 0.15);
    tone(out, sr, { f0: 210 * jit(rng, 0.08), f1: 95, decay: 0.022, amp: 1 });
    noise(out, sr, rng, { amp: 0.25, decay: 0.004, lp: 0.3 });
    return normalize(out);
  },
  tin: (sr, rng) => {
    const out = buf(sr, 0.9);
    // Inharmonic partials: struck sheet metal.
    const partials: [number, number, number][] = [[392, 0.38, 0.7], [1013, 0.26, 0.5], [1694, 0.2, 0.4], [2471, 0.14, 0.3], [3312, 0.09, 0.22]];
    for (const [f, d, a] of partials) tone(out, sr, { f0: f * jit(rng, 0.02), decay: d, amp: a });
    noise(out, sr, rng, { amp: 0.9, decay: 0.012, lp: 0.8, hp: 0.1 });
    tone(out, sr, { f0: 160, f1: 90, decay: 0.05, amp: 0.6 });
    return normalize(out);
  },
  shoe_squeak: (sr, rng) => {
    const out = buf(sr, 0.2);
    // Mostly the sole scuffing the boards, with a little rubber in it.
    tone(out, sr, { f0: 130 * jit(rng, 0.1), f1: 80, decay: 0.012, amp: 0.16 });
    noise(out, sr, rng, { amp: 0.8, decay: 0.03 * jit(rng, 0.3), lp: 0.16, hp: 0.03, attack: 0.008 });
    rub(out, sr, rng, 1050 * jit(rng, 0.18), 0.07 + rng() * 0.05, 0.9, 0.008);
    return normalize(out, 0.5);
  },
  shoe_burst: (sr, rng) => {
    const out = buf(sr, 0.22);
    tone(out, sr, { f0: 120, f1: 70, decay: 0.02, amp: 0.8 });
    tone(out, sr, { f0: 130, f1: 75, decay: 0.02, amp: 0.7, start: 0.045 });
    noise(out, sr, rng, { amp: 0.4, decay: 0.025, lp: 0.16, hp: 0.03, start: 0.045, attack: 0.006 });
    return normalize(out, 0.6);
  },
  shoe_lunge: (sr, rng) => {
    const out = buf(sr, 0.35);
    tone(out, sr, { f0: 110, f1: 60, decay: 0.03, amp: 0.9 });
    noise(out, sr, rng, { amp: 0.6, decay: 0.09, lp: 0.14, hp: 0.02, start: 0.01, attack: 0.02 });
    rub(out, sr, rng, 900 * jit(rng, 0.12), 0.16, 0.3, 0.03);
    return normalize(out, 0.6);
  },
  power_ready: (sr) => chime(sr, [784, 1175], 0.05, 0.09),
  power_hit: (sr, rng) => {
    const out = buf(sr, 0.35);
    tone(out, sr, { f0: 170 * jit(rng, 0.08), f1: 48, decay: 0.09, amp: 1 });
    noise(out, sr, rng, { amp: 0.35, decay: 0.05, lp: 0.3, start: 0, attack: 0.002 });
    return normalize(out, 0.8);
  },
  coin: (sr, rng) => {
    // Two clinks on the way down, then the dial.
    const out = buf(sr, 0.8);
    for (const [at, f, amp] of [[0, 3100, 0.6], [0.09, 2650, 0.45]]) {
      tone(out, sr, { f0: f * jit(rng, 0.03), decay: 0.07, amp, start: at, attack: 0.001 });
      tone(out, sr, { f0: f * 1.52, decay: 0.04, amp: amp * 0.5, start: at, attack: 0.001 });
    }
    for (const at of [0.34, 0.4, 0.46]) noise(out, sr, rng, { amp: 0.3, decay: 0.008, lp: 0.6, hp: 0.1, start: at });
    tone(out, sr, { f0: 190, f1: 110, decay: 0.04, amp: 0.7, start: 0.54 });
    return normalize(out, 0.6);
  },
  lights_clunk: (sr, rng) => {
    const out = buf(sr, 0.5);
    tone(out, sr, { f0: 120 * jit(rng, 0.05), f1: 62, decay: 0.07, amp: 1 });
    noise(out, sr, rng, { amp: 0.5, decay: 0.015, lp: 0.35 });
    return normalize(out, 0.7);
  },
  knock_glass: (sr, rng) => {
    const out = buf(sr, 0.9);
    for (const at of [0.12, 0.32, 0.52]) {
      tone(out, sr, { f0: 410 * jit(rng, 0.03), f1: 330, decay: 0.035, amp: 1, start: at, attack: 0.001 });
      tone(out, sr, { f0: 1260 * jit(rng, 0.03), decay: 0.02, amp: 0.35, start: at, attack: 0.001 });
      noise(out, sr, rng, { amp: 0.3, decay: 0.006, lp: 0.5, start: at });
    }
    return normalize(out, 0.6);
  },
  dive_thud: (sr, rng) => {
    const out = buf(sr, 0.4);
    tone(out, sr, { f0: 90 * jit(rng, 0.1), f1: 45, decay: 0.07, amp: 1 });
    tone(out, sr, { f0: 80, f1: 45, decay: 0.05, amp: 0.6, start: 0.07 });
    noise(out, sr, rng, { amp: 0.4, decay: 0.15, lp: 0.08, start: 0.02, attack: 0.01 });
    return normalize(out, 0.8);
  },
  // Referee calls are spoken by the browser while there's no recording; this
  // blip is only the fallback when speech isn't available.
  call_tin: (sr) => blip(sr, 520, 0.12),
  call_down: (sr) => blip(sr, 440, 0.12),
  call_out: (sr) => blip(sr, 470, 0.12),
  call_not_up: (sr) => blip(sr, 400, 0.12),
  call_fault: (sr) => blip(sr, 360, 0.12),
  call_let: (sr) => blip(sr, 500, 0.12),
  call_stroke: (sr) => blip(sr, 540, 0.12),
  call_no_let: (sr) => blip(sr, 380, 0.12),
  applause: (sr, rng) => claps(sr, rng, 2.4),
  point_won: (sr) => chime(sr, [659, 988], 0.09, 0.14),
  match_won: (sr) => chime(sr, [523, 659, 784, 1047], 0.12, 0.22),
  ui_move: (sr) => blip(sr, 880, 0.05),
  ui_select: (sr) => blip(sr, 1320, 0.07),
  ui_back: (sr) => blip(sr, 560, 0.06),
};

/** Synthesise one variation of a placeholder sound. */
export function synthesize(id: SoundId, sampleRate: number, seed: number): Float32Array {
  return GENERATORS[id](sampleRate, mulberry32(seed));
}

/**
 * The court's reverb: a squash court is a small, hard, very live box. Stereo
 * decaying noise with a few early reflections; about 0.8 s long.
 */
export function courtImpulse(sampleRate: number): [Float32Array, Float32Array] {
  const len = Math.ceil(sampleRate * 0.8);
  const rng = mulberry32(99);
  const ch = (): Float32Array => {
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      out[i] = (rng() * 2 - 1) * Math.exp(-t / 0.16) * 0.5;
    }
    for (const [t, a] of [[0.011, 0.5], [0.019, 0.35], [0.029, 0.28], [0.041, 0.2]]) {
      const j = Math.floor(t * sampleRate * (0.9 + rng() * 0.2));
      out[j] += a * (rng() < 0.5 ? -1 : 1);
    }
    return out;
  };
  return [ch(), ch()];
}
