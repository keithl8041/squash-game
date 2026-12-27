import type { MatchSim } from '../game/sim';
import { snapshot } from '../game/snapshot';
import { createOnlineSim } from './onlineMatch';
import { CHAT_GAP_MS, IDLE, QUICK_CHAT, SNAP_EVERY, TICK_RATE, decodeIntent, serverDecides, serverTells, withoutPresses, type ClientMsg, type MatchConfig, type ServerMsg, type WireIntent } from './protocol';

/** A connected player, however the transport works (a WebSocket on Cloudflare, a fake in tests). */
export interface Conn {
  send(data: string): void;
}

/** Inputs older than this many ticks behind the server are dropped from the buffer. */
const KEEP_TICKS = TICK_RATE * 2;
/** The most sim steps one `tick()` call will catch up (a stalled timer shouldn't fast-forward a rally). */
const MAX_CATCH_UP = 12;

interface Seat {
  conn: Conn;
  /** Inputs by tick, as they arrived. */
  inputs: Map<number, WireIntent>;
  /** Presses that arrived too late for their tick: played on the next one. */
  latePress: number;
  last: WireIntent;
  lastTick: number;
  /** When this player's last quick-chat phrase went out (ms). */
  lastChat: number;
}

/**
 * One online match, run by the server: the authoritative sim, fed by both
 * players' inputs by tick. Transport-free: the Durable Object (or a test)
 * passes connections and messages in, and calls `tick()` on a timer.
 */
export class MatchRoom {
  private seats: [Seat | null, Seat | null] = [null, null];
  private config: MatchConfig | null = null;
  private sim: MatchSim | null = null;
  /** Ticks simulated, and the clock time the match started. */
  tickNo = 0;
  private startedAt = 0;
  over = false;
  /** Made with a code (host + guest), not a quick match: voice chat is allowed. */
  private isPrivate = false;

  constructor(
    private now: () => number,
    private seed: () => number = () => Math.floor(Math.random() * 2 ** 31),
  ) {}

  get started(): boolean {
    return this.sim !== null;
  }

  /** The ball level being played (once the host has set the room up). */
  get ball(): number | null {
    return this.config?.ball ?? null;
  }

  /**
   * The host creates the room with its settings; a guest joins it. 'auto'
   * (quick match, both players sent the same code): the first in hosts.
   */
  join(conn: Conn, role: 'host' | 'guest' | 'auto', settings?: Omit<MatchConfig, 'seed'>): boolean {
    const send = (m: ServerMsg) => conn.send(JSON.stringify(m));
    const quick = role === 'auto';
    if (role === 'auto') role = this.seats[0] ? 'guest' : 'host';
    if (role === 'host') {
      if (this.seats[0] || this.seats[1]) return this.refuse(send, 'taken');
      this.config = { seed: this.seed(), ball: settings?.ball ?? 0, gamesToWin: settings?.gamesToWin ?? 1, scoring: settings?.scoring ?? 'par' };
      this.seats[0] = this.seat(conn);
      this.isPrivate = !quick;
      send({ t: 'joined', you: 0 });
      return true;
    }
    if (!this.seats[0] || !this.config) return this.refuse(send, 'noroom');
    if (this.seats[1] || this.started) return this.refuse(send, 'full');
    this.seats[1] = this.seat(conn);
    send({ t: 'joined', you: 1 });
    this.start();
    return true;
  }

  private refuse(send: (m: ServerMsg) => void, reason: 'noroom' | 'full' | 'taken'): false {
    send({ t: 'error', reason });
    return false;
  }

  private seat(conn: Conn): Seat {
    return { conn, inputs: new Map(), latePress: 0, last: IDLE, lastTick: -1, lastChat: -Infinity };
  }

  private start(): void {
    this.sim = createOnlineSim(this.config!);
    this.startedAt = this.now();
    this.tickNo = 0;
    this.seats.forEach((s, i) => this.send(s, { t: 'start', you: i as 0 | 1, config: this.config!, tick: 0, private: this.isPrivate }));
    this.broadcastSnap();
  }

  leave(conn: Conn): void {
    const i = this.seats.findIndex((s) => s?.conn === conn);
    if (i < 0) return;
    this.seats[i] = null;
    const other = this.seats[1 - i];
    if (other) this.send(other, { t: 'left' });
    this.over = true;
  }

  message(conn: Conn, data: string): void {
    const seat = this.seats.find((s) => s?.conn === conn);
    if (!seat) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(data) as ClientMsg;
    } catch {
      return;
    }
    const me = this.seats.indexOf(seat) as 0 | 1;
    if (msg.t === 'ping') this.send(seat, { t: 'pong', c: msg.c });
    // Part of the player's state, so snapshots tell both sides.
    else if (msg.t === 'timed') {
      if (this.sim) this.sim.players[me].timed = msg.on === true;
    }
    else if (msg.t === 'chat') {
      const now = this.now();
      if (!Number.isInteger(msg.id) || !QUICK_CHAT[msg.id] || now - seat.lastChat < CHAT_GAP_MS) return;
      seat.lastChat = now;
      this.broadcast({ t: 'chat', from: me, id: msg.id });
    } else if (msg.t === 'rtc') {
      // Voice only between friends who shared a code; quick matches are with strangers.
      if (this.isPrivate) this.send(this.seats[1 - me], { t: 'rtc', d: msg.d });
    }
    else if (msg.t === 'in' && Array.isArray(msg.i)) {
      msg.i.forEach((w, k) => {
        const tick = msg.from + k;
        if (tick < this.tickNo) seat.latePress |= w[2] & 3;
        else if (tick < this.tickNo + KEEP_TICKS) seat.inputs.set(tick, w);
        seat.lastTick = Math.max(seat.lastTick, tick);
      });
    }
  }

  /** Call often (e.g. every 16 ms): runs the sim up to real time. */
  tick(): void {
    const sim = this.sim;
    if (!sim || this.over) return;
    const due = Math.floor(((this.now() - this.startedAt) / 1000) * TICK_RATE);
    for (let n = 0; this.tickNo < due && n < MAX_CATCH_UP; n++) this.stepOnce(sim);
    if (due - this.tickNo > MAX_CATCH_UP) this.startedAt = this.now() - (this.tickNo / TICK_RATE) * 1000;
  }

  private stepOnce(sim: MatchSim): void {
    const t = this.tickNo;
    const intents = this.seats.map((s) => {
      if (!s) return decodeIntent(IDLE);
      // No input for this tick yet: keep moving as before, no new presses.
      const w = s.inputs.get(t) ?? withoutPresses(s.last);
      s.inputs.delete(t);
      const applied: WireIntent = [w[0], w[1], w[2] | s.latePress];
      s.latePress = 0;
      s.last = applied;
      return decodeIntent(applied);
    }) as [ReturnType<typeof decodeIntent>, ReturnType<typeof decodeIntent>];
    const events = sim.step(1 / TICK_RATE, intents);
    this.tickNo++;
    for (const e of events) if (serverDecides(e) || serverTells(e)) this.broadcast({ t: 'ev', tick: this.tickNo, e });
    if (this.tickNo % SNAP_EVERY === 0) this.broadcastSnap();
    if (sim.matchOver && sim.stateTimer <= 0) {
      this.broadcastSnap();
      this.over = true;
    }
  }

  private broadcastSnap(): void {
    const sim = this.sim!;
    const ahead = this.seats.map((s) => (s ? s.lastTick - this.tickNo : 0)) as [number, number];
    const inputs = this.seats.map((s) => (s ? s.last : IDLE)) as [WireIntent, WireIntent];
    this.broadcast({ t: 'snap', tick: this.tickNo, s: snapshot(sim), inputs, ahead });
  }

  private broadcast(m: ServerMsg): void {
    for (const s of this.seats) this.send(s, m);
  }

  private send(s: Seat | null, m: ServerMsg): void {
    s?.conn.send(JSON.stringify(m));
  }

  /** For tests and the room's own checks. */
  get state(): MatchSim | null {
    return this.sim;
  }
}
