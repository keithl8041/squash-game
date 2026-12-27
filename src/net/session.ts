import type { PlayerIntent } from '../game/controls';
import type { MatchSim, SimEvent } from '../game/sim';
import { restore } from '../game/snapshot';
import { createOnlineSim } from './onlineMatch';
import { KING_SLOTS } from '../game/king';
import { IDLE, TICK_RATE, decodeIntent, encodeIntent, serverDecides, serverTells, withoutPresses, type ClientMsg, type ServerMsg, type WireIntent } from './protocol';

const DT = 1 / TICK_RATE;
/** Ticks the client starts ahead of the server. */
const START_LEAD = 8;
/**
 * Inputs go to the server in batches of this many ticks (30 messages a
 * second instead of 120: incoming WebSocket messages are what Cloudflare
 * bills). A shot press is sent at once, so timing never waits for a batch.
 */
export const SEND_EVERY = 4;
/** Wanted margin: our inputs should reach the server this many ticks before it needs them (a batch included). */
const AHEAD_MIN = 2 + SEND_EVERY;
const AHEAD_MAX = 10 + SEND_EVERY;
/** Speed-up / slow-down used to drift toward that margin (barely noticeable). */
const NUDGE = 0.05;
const PING_EVERY = 1;
/** King of the Court: standing about doing nothing, say so only this often (ticks). Messages are what runs out first. */
const IDLE_SEND_EVERY = 60;

/** Corrections are eased in over about this long (s), unless something has moved further than this (m). */
const BODY_SETTLE = 0.1;
const BALL_SETTLE = 0.05;
const BODY_JUMP = 1.5;
const BALL_JUMP = 6;

/** A player or the ball: somewhere on court now, and a step ago. */
type Placed = { x: number; z: number; px: number; pz: number; y?: number; py?: number };

type StartMsg = Extract<ServerMsg, { t: 'start' }>;

/**
 * A player's side of an online match. It runs the match ahead of the server
 * using its own inputs (so moving and hitting feel instant) and a guess at
 * the opponent's (their last known input). Each server snapshot rewinds the
 * sim to the true state and replays our inputs since, so predictions never
 * drift. Rally results come from the server only.
 */
export class OnlineSession {
  readonly sim: MatchSim;
  /** Your seat; in King of the Court, your place. */
  readonly you: number;
  /** Next tick to simulate. */
  tick = 0;
  status: 'playing' | 'left' | 'away' = 'playing';
  /** Round trip to the server (ms), once measured. */
  rtt: number | null = null;
  private acc = 0;
  private rate = 1;
  private history = new Map<number, WireIntent>();
  private unsent: WireIntent[] = [];
  private unsentFrom = 0;
  /** Everyone's last known input. */
  private others: WireIntent[] = [];
  /** King of the Court: the last input the server was told about. */
  private told: WireIntent = IDLE;
  private quiet = 0;
  private serverEvents: SimEvent[] = [];
  private lastSnap = -1;
  /** Presses seen since the last simulated tick (a frame can pass with no tick). */
  private pendingPress = 0;
  private pingIn = 0;
  private clock = 0;
  /** Quick-chat phrases received, for the scene to show. */
  chats: { from: number; id: number }[] = [];
  /** King of the Court: challenges and what came of them, for the scene to deal with. */
  news: Extract<ServerMsg, { t: 'challenged' | 'withdrawn' | 'declined' | 'matched' }>[] = [];
  /** Voice chat setup messages from the other player. */
  rtc: unknown[] = [];
  /** A room made with a code: voice chat is on offer. */
  readonly isPrivate: boolean;

  constructor(
    start: StartMsg,
    private send: (m: ClientMsg) => void,
    names?: readonly [string, string],
    colors?: readonly [string, string],
  ) {
    this.you = start.you;
    this.isPrivate = start.private ?? false;
    this.sim = createOnlineSim(start.config, names, colors);
    this.tick = start.tick;
    this.unsentFrom = this.tick;
    for (let i = 0; i < START_LEAD; i++) this.stepLocal(IDLE);
  }

  /** Play with timing or direction shot control. */
  setTimed(on: boolean): void {
    (this.sim.king ? this.sim.bodies : this.sim.players)[this.you].timed = on;
    this.send({ t: 'timed', on });
  }

  onMessage(m: ServerMsg): void {
    switch (m.t) {
      case 'snap':
        if (m.tick <= this.lastSnap) return;
        this.lastSnap = m.tick;
        this.others = m.inputs;
        this.steer(m.ahead[this.you]);
        this.reconcile(m.tick, m);
        break;
      case 'ev':
        if (!serverTells(m.e) || !this.mine(m.e.player)) this.serverEvents.push(m.e);
        break;
      case 'pong':
        this.rtt = Math.max(0, this.clock * 1000 - m.c);
        break;
      case 'left':
        this.status = 'left';
        break;
      case 'error':
        if (m.reason === 'away') this.status = 'away';
        break;
      case 'challenged':
      case 'withdrawn':
      case 'declined':
      case 'matched':
        this.news.push(m);
        break;
      case 'chat':
        this.chats.push({ from: m.from, id: m.id });
        break;
      case 'rtc':
        this.rtc.push(m.d);
        break;
    }
  }

  /**
   * Advance by `dt` of real time with our current intent; returns the events
   * to present (our predicted strikes and bounces, and the server's calls).
   */
  update(dt: number, intent: PlayerIntent): SimEvent[] {
    this.clock += dt;
    this.settle(dt);
    const out: SimEvent[] = [];
    const w = encodeIntent(intent);
    this.pendingPress |= w[2] & 3;
    this.acc += dt * this.rate;
    while (this.acc >= DT) {
      this.acc -= DT;
      const press: WireIntent = [w[0], w[1], (w[2] & ~3) | this.pendingPress];
      this.pendingPress = 0;
      for (const e of this.stepLocal(press)) if (!serverDecides(e) && !(serverTells(e) && !this.mine(e.player))) out.push(e);
    }
    out.push(...this.serverEvents.splice(0));
    this.flush();
    this.pingIn -= dt;
    if (this.pingIn <= 0) {
      this.pingIn = PING_EVERY;
      this.send({ t: 'ping', c: this.clock * 1000 });
    }
    return out;
  }

  /** Is that seat yours? */
  private mine(seat: number): boolean {
    return (this.sim.king ? this.sim.king.seats[seat] : seat) === this.you;
  }

  // --- Corrections, eased in -----------------------------------------------
  // The sim jumps to the truth; what's drawn slides there over a few frames.

  private slip = new Map<Placed, [number, number, number]>();

  private get placed(): Placed[] {
    return [...(this.sim.king ? this.sim.bodies : this.sim.players), this.sim.ball];
  }

  private settle(dt: number): void {
    for (const [o, d] of this.slip) {
      const keep = Math.exp(-dt / (o === this.sim.ball ? BALL_SETTLE : BODY_SETTLE));
      d.forEach((v, i) => (d[i] = v * keep));
      if (Math.hypot(...d) < 0.002) this.slip.delete(o);
    }
  }

  /** Run `draw` with everything where it should be seen, then put it back. */
  eased(draw: () => void): void {
    const was = [...this.slip].map(([o, [dx, dy, dz]]) => {
      const { x, y, z, px, py, pz } = o;
      Object.assign(o, { x: x + dx, z: z + dz, px: px + dx, pz: pz + dz });
      if (y !== undefined && py !== undefined) Object.assign(o, { y: y + dy, py: py + dy });
      return () => Object.assign(o, y === undefined ? { x, z, px, pz } : { x, y, z, px, py, pz });
    });
    try {
      draw();
    } finally {
      for (const back of was) back();
    }
  }

  private stepLocal(mine: WireIntent): SimEvent[] {
    this.history.set(this.tick, mine);
    this.unsent.push(mine);
    const events = this.sim.step(DT, this.intents(mine));
    this.tick++;
    return events;
  }

  private intents(mine: WireIntent): PlayerIntent[] {
    // Anyone else's presses are unknown until the server says; assume they keep moving.
    return Array.from({ length: this.sim.king ? KING_SLOTS : 2 }, (_, n) => decodeIntent(n === this.you ? mine : withoutPresses(this.others[n] ?? IDLE)));
  }

  /** Rewind to the server's state at `tick` and replay our inputs since. */
  private reconcile(tick: number, m: Extract<ServerMsg, { t: 'snap' }>): void {
    const before = this.placed.map((o) => ({ o, x: o.x, y: o.y ?? 0, z: o.z }));
    this.rewind(tick, m);
    for (const { o, x, y, z } of before) {
      const had = this.slip.get(o) ?? [0, 0, 0];
      const d: [number, number, number] = [had[0] + x - o.x, had[1] + y - (o.y ?? 0), had[2] + z - o.z];
      const far = Math.hypot(...d);
      // Too far to have slipped: they've been put somewhere else.
      if (far < 0.002 || far > (o === this.sim.ball ? BALL_JUMP : BODY_JUMP)) this.slip.delete(o);
      else this.slip.set(o, d);
    }
  }

  private rewind(tick: number, m: Extract<ServerMsg, { t: 'snap' }>): void {
    restore(this.sim, m.s);
    for (const t of this.history.keys()) if (t < tick) this.history.delete(t);
    if (tick >= this.tick) {
      // We've fallen behind the server: jump to it.
      this.tick = tick;
      this.unsentFrom = tick;
      this.unsent = [];
      return;
    }
    for (let t = tick; t < this.tick; t++) {
      this.sim.step(DT, this.intents(this.history.get(t) ?? IDLE));
    }
  }

  /** Send a quick-chat phrase. */
  chat(id: number): void {
    this.send({ t: 'chat', id });
  }

  /** King of the Court: ask for a singles match, and answer one. */
  challenge(to: number, ball: number): void {
    this.send({ t: 'challenge', to, ball });
  }

  answer(from: number, yes: boolean): void {
    this.send({ t: 'answer', from, yes });
  }

  /** Send voice chat setup to the other player. */
  signal(d: unknown): void {
    this.send({ t: 'rtc', d });
  }

  /** Keep our inputs arriving a little ahead of when the server needs them. */
  private steer(ahead: number): void {
    this.rate = ahead < AHEAD_MIN ? 1 + NUDGE : ahead > AHEAD_MAX ? 1 - NUDGE : 1;
  }

  /** Send what we have if a batch is full or it holds a press; `force` sends anything. */
  private flush(force = false): void {
    if (this.unsent.length === 0) return;
    const press = this.unsent.some((w) => (w[2] & 3) !== 0);
    if (!force && !press && this.unsent.length < SEND_EVERY) return;
    if (this.sim.king && !force) {
      // The server carries on with the last thing it heard, so no news needs no message.
      // (On court, or with the clock off, it needs to hear.)
      const same = !press && this.rate === 1 && !this.sim.king.seats.includes(this.you) && this.unsent.every((w) => w.every((v, i) => v === this.told[i]));
      this.quiet = same ? this.quiet + this.unsent.length : 0;
      if (same && this.quiet % IDLE_SEND_EVERY >= this.unsent.length) {
        this.unsentFrom += this.unsent.length;
        this.unsent = [];
        return;
      }
    }
    this.told = withoutPresses(this.unsent[this.unsent.length - 1]);
    this.send({ t: 'in', from: this.unsentFrom, i: this.unsent });
    this.unsentFrom += this.unsent.length;
    this.unsent = [];
  }
}
