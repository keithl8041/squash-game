import { mulberry32 } from '../engine/math';
import { NO_INTENT } from '../game/controls';
import { CpuControl } from '../game/controllers';
import { KING_SLOTS } from '../game/king';
import { LADDER } from '../game/ladder';
import type { MatchSim } from '../game/sim';
import { snapshot } from '../game/snapshot';
import { createOnlineSim } from './onlineMatch';
import { CHAT_GAP_MS, IDLE, KING_CHAT, SNAP_EVERY, TICK_RATE, decodeIntent, newRoomCode, serverDecides, serverTells, withoutPresses, type ClientMsg, type MatchConfig, type ServerMsg, type WireIntent } from './protocol';
import type { Conn } from './room';

const KEEP_TICKS = TICK_RATE * 2;
const MAX_CATCH_UP = 12;
/** Nothing pressed for this long and you're off: someone else may want the place, and a court left running costs money (ms). */
export const AWAY_MS = 3 * 60_000;
/** A challenge stands this long; then you can try someone else (ms). */
export const CHALLENGE_MS = 15_000;

interface Member {
  conn: Conn;
  inputs: Map<number, WireIntent>;
  latePress: number;
  last: WireIntent;
  /** How far ahead of us their inputs were as the last batch came in (ticks). */
  ahead: number;
  lastChat: number;
  /** When they last pressed anything (ms). */
  active: number;
  challenge: { to: number; ball: number; at: number } | null;
}

/**
 * A King of the Court court, run by the server: people drop in and out, and
 * members play when there aren't enough of them (not on a court made with a
 * code, which is just for `friends`). It's where you wait online,
 * so it also carries challenges: say yes to one and you both get the code of
 * a room for a proper match. Transport-free, like MatchRoom.
 */
export class KingRoom {
  private members = new Map<number, Member>();
  private sim: MatchSim;
  private config: MatchConfig;
  private cpus: ({ n: number; c: CpuControl } | null)[] = [null, null];
  private rng;
  tickNo = 0;
  private startedAt: number;
  over = false;
  readonly started = true;

  constructor(
    private now: () => number,
    seed: () => number = () => Math.floor(Math.random() * 2 ** 31),
    readonly ball = 0,
    /** Told how many people are here, whenever that changes. */
    private changed: (people: number) => void = () => {},
    private code: () => string = () => newRoomCode(),
    friends = false,
  ) {
    this.config = { seed: seed(), ball, gamesToWin: 1, scoring: 'king', ...(friends && { friends }) };
    this.sim = createOnlineSim(this.config);
    this.rng = mulberry32(this.config.seed + 1);
    this.startedAt = now();
  }

  get people(): number {
    return this.members.size;
  }

  get state(): MatchSim {
    return this.sim;
  }

  join(conn: Conn): boolean {
    const you = this.over ? null : this.sim.join();
    if (you === null) {
      conn.send(JSON.stringify({ t: 'error', reason: 'full' } satisfies ServerMsg));
      return false;
    }
    const now = this.now();
    this.members.set(you, { conn, inputs: new Map(), latePress: 0, last: IDLE, ahead: 0, lastChat: -Infinity, active: now, challenge: null });
    this.send(you, { t: 'start', you, config: this.config, tick: this.tickNo });
    this.broadcastSnap();
    this.changed(this.people);
    return true;
  }

  leave(conn: Conn): void {
    const n = this.placeOf(conn);
    if (n === null) return;
    const m = this.members.get(n)!;
    this.members.delete(n);
    this.sim.drop(n);
    // Whoever's waiting on an answer from them (or has been asked by them) isn't any more.
    if (m.challenge) this.send(m.challenge.to, { t: 'withdrawn', from: n });
    for (const [k, o] of this.members) {
      if (o.challenge?.to !== n) continue;
      o.challenge = null;
      this.send(k, { t: 'declined', from: n });
    }
    if (this.members.size === 0) this.over = true;
    this.changed(this.people);
  }

  private placeOf(conn: Conn): number | null {
    for (const [n, m] of this.members) if (m.conn === conn) return n;
    return null;
  }

  message(conn: Conn, data: string): void {
    const me = this.placeOf(conn);
    if (me === null) return;
    const m = this.members.get(me)!;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(data) as ClientMsg;
    } catch {
      return;
    }
    const now = this.now();
    if (msg.t === 'ping') this.send(me, { t: 'pong', c: msg.c });
    else if (msg.t === 'timed') this.sim.bodies[me].timed = msg.on === true;
    else if (msg.t === 'chat') {
      if (!Number.isInteger(msg.id) || !KING_CHAT[msg.id] || now - m.lastChat < CHAT_GAP_MS) return;
      m.lastChat = m.active = now;
      this.broadcast({ t: 'chat', from: me, id: msg.id });
    } else if (msg.t === 'challenge') this.challenge(me, m, msg.to, msg.ball);
    else if (msg.t === 'answer') this.answer(me, msg.from, msg.yes === true);
    else if (msg.t === 'in' && Array.isArray(msg.i)) {
      msg.i.forEach((w, k) => {
        const tick = msg.from + k;
        if (tick < this.tickNo) m.latePress |= w[2] & 3;
        else if (tick < this.tickNo + KEEP_TICKS) m.inputs.set(tick, w);
        if (w[0] || w[1] || w[2]) m.active = now;
      });
      m.ahead = msg.from + msg.i.length - 1 - this.tickNo;
    }
  }

  private challenge(me: number, m: Member, to: number, ball: number): void {
    const now = this.now();
    if (to === me || !this.members.has(to) || ![0, 1, 2, 3].includes(ball)) return;
    // One at a time.
    if (m.challenge && now - m.challenge.at < CHALLENGE_MS) return;
    m.challenge = { to, ball, at: now };
    m.active = now;
    this.send(to, { t: 'challenged', from: me, ball });
  }

  private answer(me: number, from: number, yes: boolean): void {
    const asker = this.members.get(from);
    const c = asker?.challenge;
    if (!asker || !c || c.to !== me) return;
    asker.challenge = null;
    this.members.get(me)!.active = this.now();
    if (!yes || this.now() - c.at > CHALLENGE_MS) {
      this.send(from, { t: 'declined', from: me });
      return;
    }
    // Off to a court of their own: they leave this one as they join it.
    const code = this.code();
    for (const n of [from, me]) this.send(n, { t: 'matched', code, ball: c.ball });
  }

  tick(): void {
    if (this.over) return;
    const now = this.now();
    for (const [n, m] of [...this.members]) {
      if (now - m.active <= AWAY_MS) continue;
      this.send(n, { t: 'error', reason: 'away' });
      this.leave(m.conn);
    }
    const due = Math.floor(((now - this.startedAt) / 1000) * TICK_RATE);
    for (let n = 0; this.tickNo < due && n < MAX_CATCH_UP && !this.over; n++) this.stepOnce();
    if (due - this.tickNo > MAX_CATCH_UP) this.startedAt = now - (this.tickNo / TICK_RATE) * 1000;
  }

  private stepOnce(): void {
    const { sim } = this;
    const t = this.tickNo;
    const intents = Array.from({ length: KING_SLOTS }, () => NO_INTENT);
    for (const [n, m] of this.members) {
      const w = m.inputs.get(t) ?? withoutPresses(m.last);
      m.inputs.delete(t);
      m.last = [w[0], w[1], w[2] | m.latePress];
      m.latePress = 0;
      intents[n] = decodeIntent(m.last);
    }
    sim.king!.seats.forEach((n, seat) => {
      if (sim.king!.who[n] !== 'cpu') {
        this.cpus[seat] = null;
        return;
      }
      if (this.cpus[seat]?.n !== n) this.cpus[seat] = { n, c: new CpuControl(sim, seat as 0 | 1, sim.ballType.cpu, this.rng, LADDER[n].style) };
      intents[n] = this.cpus[seat]!.c.think(1 / TICK_RATE);
    });
    const events = sim.step(1 / TICK_RATE, intents);
    this.tickNo++;
    for (const e of events) {
      for (const c of this.cpus) c?.c.onEvent(e);
      if (serverDecides(e) || serverTells(e)) this.broadcast({ t: 'ev', tick: this.tickNo, e });
    }
    if (this.tickNo % SNAP_EVERY === 0) this.broadcastSnap();
  }

  private broadcastSnap(): void {
    const each = <T>(f: (m: Member) => T, none: T) => Array.from({ length: KING_SLOTS }, (_, n) => (this.members.has(n) ? f(this.members.get(n)!) : none));
    this.broadcast({ t: 'snap', tick: this.tickNo, s: snapshot(this.sim), inputs: each((m) => m.last, IDLE), ahead: each((m) => m.ahead, 0) });
  }

  private broadcast(m: ServerMsg): void {
    const data = JSON.stringify(m);
    for (const o of this.members.values()) o.conn.send(data);
  }

  private send(n: number, m: ServerMsg): void {
    this.members.get(n)?.conn.send(JSON.stringify(m));
  }
}
