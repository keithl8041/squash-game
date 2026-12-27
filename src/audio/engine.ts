import { clamp } from '../engine/math';
import { CALL_SPEECH, SOUND_IDS, type SoundId } from './sounds';
import { courtImpulse, synthesize } from './synth';

/**
 * Recordings dropped into src/audio/sfx/ are picked up at build time:
 * `tin.ogg`, `tin-2.ogg`… Any id without a file uses its synthesised placeholder.
 */
const FILES = import.meta.glob('./sfx/*.{ogg,mp3,wav,m4a,webm}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

const SYNTH_VARIANTS = 4;

export interface PlayOpts {
  /** 0..1 (can go a little above 1 for big hits). */
  vol?: number;
  /** Playback rate: pitch and speed together. */
  rate?: number;
  /** -1 left .. 1 right. */
  pan?: number;
  /** 0 near the camera .. 1 at the front wall: quieter and duller further away. */
  depth?: number;
  /** Reverb send, 0..1. */
  wet?: number;
}

function fileId(path: string): { id: string; ext: string } {
  const name = path.split('/').pop()!;
  const dot = name.lastIndexOf('.');
  return { id: name.slice(0, dot).replace(/-\d+$/, ''), ext: name.slice(dot + 1) };
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private send!: GainNode;
  private buffers = new Map<SoundId, AudioBuffer[]>();
  private recorded = new Set<SoundId>();
  private last = new Map<SoundId, number>();
  muted = false;
  volume = 0.8;

  /** Browsers only allow audio after a user gesture: call from a key or click. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(comp);

    const [l, r] = courtImpulse(ctx.sampleRate);
    const ir = ctx.createBuffer(2, l.length, ctx.sampleRate);
    ir.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
    ir.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
    const reverb = ctx.createConvolver();
    reverb.buffer = ir;
    this.send = ctx.createGain();
    this.send.gain.value = 0.55;
    this.send.connect(reverb);
    reverb.connect(this.master);

    for (const id of SOUND_IDS) {
      const variants: AudioBuffer[] = [];
      for (let v = 0; v < SYNTH_VARIANTS; v++) {
        const data = synthesize(id, ctx.sampleRate, 1000 + v * 7919 + id.length);
        const b = ctx.createBuffer(1, data.length, ctx.sampleRate);
        b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
        variants.push(b);
      }
      this.buffers.set(id, variants);
    }
    void this.loadRecordings();
  }

  private async loadRecordings(): Promise<void> {
    const ctx = this.ctx!;
    const byId = new Map<SoundId, string[]>();
    for (const [path, url] of Object.entries(FILES)) {
      const { id } = fileId(path);
      if (!(SOUND_IDS as string[]).includes(id)) {
        console.warn(`[sound] ${path}: no sound called "${id}" (see src/audio/sounds.ts)`);
        continue;
      }
      byId.set(id as SoundId, [...(byId.get(id as SoundId) ?? []), url]);
    }
    for (const [id, urls] of byId) {
      const decoded = await Promise.all(
        urls.map(async (u) => {
          try {
            return await ctx.decodeAudioData(await (await fetch(u)).arrayBuffer());
          } catch (e) {
            console.warn(`[sound] could not decode ${u}`, e);
            return null;
          }
        }),
      );
      const ok = decoded.filter((b): b is AudioBuffer => b !== null);
      if (ok.length) {
        this.buffers.set(id, ok);
        this.recorded.add(id);
      }
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.02);
    if (m && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  toggleMute(): void {
    this.setMuted(!this.muted);
  }

  play(id: SoundId, o: PlayOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    if (!this.recorded.has(id) && CALL_SPEECH[id] && this.speak(CALL_SPEECH[id]!)) return;
    const variants = this.buffers.get(id);
    if (!variants?.length) return;

    // Pick a variation, avoiding an immediate repeat.
    let i = Math.floor(Math.random() * variants.length);
    if (variants.length > 1 && i === this.last.get(id)) i = (i + 1) % variants.length;
    this.last.set(id, i);

    const src = ctx.createBufferSource();
    src.buffer = variants[i];
    src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * 0.03);

    const depth = clamp(o.depth ?? 0, 0, 1);
    const gain = ctx.createGain();
    gain.gain.value = clamp(o.vol ?? 1, 0, 1.5) * (1 - depth * 0.4);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 16000 - depth * 11000;
    const pan = ctx.createStereoPanner();
    pan.pan.value = clamp(o.pan ?? 0, -1, 1);

    src.connect(gain).connect(lp).connect(pan);
    pan.connect(this.master);
    const wet = ctx.createGain();
    wet.gain.value = clamp(o.wet ?? 0.6, 0, 1) * (0.7 + depth * 0.5);
    pan.connect(wet).connect(this.send);
    src.start();
  }

  /** The marker: said after whatever's being said now. */
  say(text: string): void {
    if (this.ctx && !this.muted) this.speak(text, true);
  }

  /** Placeholder referee voice. `after`: wait for the last thing to finish, instead of cutting it off. Returns false if the browser can't speak. */
  private speak(text: string, after = false): boolean {
    if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return false;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    u.pitch = 0.9;
    u.volume = this.volume;
    if (!after) speechSynthesis.cancel();
    speechSynthesis.speak(u);
    return true;
  }
}
