import { Ball } from './ball';
import { Player } from './player';
import type { MatchSim, SimEvent } from './sim';

/** Every Nth sim step is kept (60 Hz is plenty; the renderer interpolates between frames). */
const KEEP_EVERY = 2;
/** Longest stretch kept per rally (frames at 60 Hz). */
const MAX_FRAMES = 60 * 45;

/** After the point ends, this much more is kept (s): the reactions, not the walk to fetch the ball. */
export const KEEP_AFTER = 1;
/** ...and this much of the wait before the serve (frames): someone may bounce the ball for a while. */
const KEEP_WAIT = 60;

/** One moment of a rally: what's drawn, and the sounds that happened since the last frame. */
export interface Frame {
  ball: Ball;
  players: [Player, Player];
  events: SimEvent[];
}

export interface Clip {
  frames: Frame[];
  shots: number;
}

function clonePlayer(p: Player, prev: Player | undefined): Player {
  const c = Object.assign(Object.create(Player.prototype) as Player, p);
  c.anim = p.anim ? { ...p.anim } : null;
  c.dive = p.dive ? { ...p.dive } : null;
  c.act = p.act ? { ...p.act, prev: p.act.prev && { ...p.act.prev } } : null;
  // Interpolate from the previous kept frame, not the previous sim step.
  c.px = prev ? prev.x : p.x;
  c.pz = prev ? prev.z : p.z;
  return c;
}

function cloneBall(b: Ball, prev: Ball | undefined): Ball {
  const c = b.copy();
  c.px = prev ? prev.x : b.x;
  c.py = prev ? prev.y : b.y;
  c.pz = prev ? prev.z : b.z;
  return c;
}

/**
 * Records each rally as a sequence of snapshots, for instant replays. No
 * re-simulation needed: a replay just draws the frames back.
 */
export class RallyRecorder {
  /** The rally with the most shots so far (the "rally of the match"). */
  best: Clip | null = null;
  private current: Clip = { frames: [], shots: 0 };
  private step = 0;
  private pending: SimEvent[] = [];

  /** Call after every sim step with that step's events. */
  record(sim: MatchSim, events: readonly SimEvent[]): void {
    const over = sim.sincePoint > KEEP_AFTER;
    for (const ev of events) {
      if (ev.type === 'serveReady') this.finish();
      else if (ev.type === 'strike') this.current.shots++;
      if (!over && (ev.type === 'strike' || ev.type === 'ball' || ev.type === 'rallyEnd')) this.pending.push(ev);
    }
    if (this.step++ % KEEP_EVERY !== 0 || over) return;
    const waiting = sim.state === 'serve' && sim.toss === null;
    if (waiting && this.current.frames.length >= KEEP_WAIT) this.current.frames.shift();
    if (this.current.frames.length >= MAX_FRAMES) return;
    const last = this.current.frames[this.current.frames.length - 1];
    this.current.frames.push({
      ball: cloneBall(sim.ball, last?.ball),
      players: [clonePlayer(sim.players[0], last?.players[0]), clonePlayer(sim.players[1], last?.players[1])],
      events: this.pending,
    });
    this.pending = [];
  }

  /** Close the rally in progress, keeping it if it's the longest yet. */
  finish(): void {
    const c = this.current;
    if (c.shots > 0 && (!this.best || c.shots >= this.best.shots)) this.best = c;
    this.current = { frames: [], shots: 0 };
  }

  /** The last few seconds of the rally in progress (for a replay at the end of a point). */
  tail(seconds: number): Clip | null {
    const frames = this.current.frames.slice(-Math.round((seconds * 120) / KEEP_EVERY));
    return frames.length > 0 ? { frames, shots: this.current.shots } : null;
  }
}

/** Plays a clip back at a given speed; the scene draws `frame()` with `alpha()`. */
export class ReplayPlayer {
  private t = 0;
  private emitted = -1;

  constructor(
    readonly clip: Clip,
    readonly speed: number,
    readonly title: string,
    /** A few words after the title. */
    readonly sub = '',
  ) {}

  /** Advance; returns the events of the frames passed (for sound). */
  update(dt: number): SimEvent[] {
    this.t += dt * this.speed;
    const i = Math.min(this.index(), this.clip.frames.length - 1);
    const out: SimEvent[] = [];
    for (let k = this.emitted + 1; k <= i; k++) out.push(...this.clip.frames[k].events);
    this.emitted = i;
    return out;
  }

  get done(): boolean {
    return this.index() >= this.clip.frames.length - 1;
  }

  /** How far through (0..1). */
  get progress(): number {
    return Math.min(1, (this.t * 120) / KEEP_EVERY / Math.max(1, this.clip.frames.length - 1));
  }

  /** The frame being drawn: the one we're heading toward, interpolated from the one before by `alpha()`. */
  frame(): Frame {
    return this.clip.frames[Math.min(this.index() + 1, this.clip.frames.length - 1)];
  }

  alpha(): number {
    const f = (this.t * 120) / KEEP_EVERY;
    return this.done ? 1 : f - Math.floor(f);
  }

  private index(): number {
    return Math.floor((this.t * 120) / KEEP_EVERY);
  }
}
