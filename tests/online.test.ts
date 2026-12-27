import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { isRoomCode, newRoomCode, type ClientMsg, type ServerMsg } from '../src/net/protocol';
import { MatchRoom, type Conn } from '../src/net/room';
import { OnlineSession } from '../src/net/session';

const DT = 1 / 120;

/** A fake network: each message arrives after a one-way delay (with jitter), in order per link. */
class Net {
  now = 0;
  private queue: { at: number; deliver: () => void }[] = [];
  private lastAt = new Map<string, number>();
  constructor(
    private oneWay: number,
    private jitter: number,
    private rng: () => number,
  ) {}
  send(link: string, deliver: () => void): void {
    const at = Math.max(this.now + this.oneWay + (this.rng() * 2 - 1) * this.jitter, this.lastAt.get(link) ?? 0);
    this.lastAt.set(link, at);
    this.queue.push({ at, deliver });
  }
  advance(dt: number): void {
    this.now += dt;
    const due = this.queue.filter((m) => m.at <= this.now).sort((a, b) => a.at - b.at);
    this.queue = this.queue.filter((m) => m.at > this.now);
    for (const m of due) m.deliver();
  }
}

/** A player on the far end of the network: a CPU driving its own predicted session. */
class Client {
  session: OnlineSession | null = null;
  cpu: CpuControl | null = null;
  inbox: ServerMsg[] = [];
  conn: Conn;
  rallyEnds = 0;
  /** Messages this client sent to the server (they're what Cloudflare bills). */
  sent = 0;
  constructor(
    private net: Net,
    private room: MatchRoom,
    readonly name: string,
  ) {
    this.conn = { send: (data) => net.send(`${name}<`, () => this.receive(JSON.parse(data) as ServerMsg)) };
  }
  private sendToServer = (m: ClientMsg) => (this.sent++, this.net.send(`${this.name}>`, () => this.room.message(this.conn, JSON.stringify(m))));
  private receive(m: ServerMsg): void {
    if (m.t === 'start') {
      this.session = new OnlineSession(m, this.sendToServer, ['A', 'B'], ['#00f', '#f00']);
      const type = BALL_TYPES[m.config.ball];
      this.cpu = new CpuControl(this.session.sim, m.you as 0 | 1, type.cpu, mulberry32(m.you + 5));
    } else this.session?.onMessage(m);
  }
  step(): void {
    if (!this.session || !this.cpu) return;
    for (const ev of this.session.update(DT, this.cpu.think(DT))) {
      this.cpu.onEvent(ev);
      if (ev.type === 'rallyEnd' && !ev.result.replay) this.rallyEnds++;
    }
  }
}

function playOnline(oneWayMs: number, jitterMs: number, onStep: (a: Client, b: Client) => void = () => {}) {
  const net = new Net(oneWayMs / 1000, jitterMs / 1000, mulberry32(3));
  const room = new MatchRoom(() => net.now * 1000, () => 1234);
  const a = new Client(net, room, 'a');
  const b = new Client(net, room, 'b');
  net.send('a>', () => room.join(a.conn, 'host', { ball: 1, gamesToWin: 1, scoring: 'par' }));
  // The guest joins once the host has the room (they need its code first).
  let guestIn = false;
  for (let t = 0; t < 1500 && !room.over; t += DT) {
    if (!guestIn && t > 0.5) {
      guestIn = true;
      net.send('b>', () => room.join(b.conn, 'guest'));
    }
    net.advance(DT);
    a.step();
    b.step();
    room.tick();
    onStep(a, b);
  }
  // Let the last messages land.
  for (let t = 0; t < 1; t += DT) {
    net.advance(DT);
    a.step();
    b.step();
  }
  return { room, a, b };
}

describe('online play', () => {
  it('room codes are four unambiguous letters', () => {
    const c = newRoomCode(mulberry32(1));
    expect(isRoomCode(c)).toBe(true);
    expect(isRoomCode('ABCD')).toBe(false); // A is a vowel
    expect(isRoomCode('BCD')).toBe(false);
  });

  it('a whole match over a typical connection (40 ms each way, jittery): everyone agrees on the result', () => {
    const { room, a, b } = playOnline(40, 15);
    const server = room.state!;
    expect(room.over).toBe(true);
    expect(server.matchOver).toBe(true);
    const total = server.match.scores[0] + server.match.scores[1];
    expect(total).toBeGreaterThanOrEqual(11);
    // Both clients end on the server's score, and saw every point's call.
    for (const c of [a, b]) {
      expect(c.session!.sim.match.scores).toEqual(server.match.scores);
      expect(c.session!.sim.matchOver).toBe(true);
      expect(c.rallyEnds).toBe(total);
    }
  }, 60000);

  it('between points, the ball and players move smoothly on both screens', () => {
    const last = new Map<string, number[]>();
    let steps = 0;
    const jumps: number[] = [];
    playOnline(40, 15, (...clients) => {
      for (const c of clients) {
        const sim = c.session?.sim;
        // Give the server's call (and any correction that comes with it) time to arrive.
        if (!sim || sim.sincePoint < 0.4) {
          last.delete(c.name);
          continue;
        }
        const now = [sim.ball.x, sim.ball.y, sim.ball.z, ...sim.players.flatMap((p) => [p.x, p.z])];
        const was = last.get(c.name);
        last.set(c.name, now);
        if (!was) continue;
        steps++;
        const d = (...i: number[]) => Math.hypot(...i.map((k) => now[k] - was[k]));
        if (d(0, 1, 2) > 0.2 || d(3, 4) > 0.13 || d(5, 6) > 0.13) jumps.push(sim.sincePoint);
      }
    });
    expect(steps).toBeGreaterThan(2000);
    expect(jumps).toEqual([]);
  }, 60000);

  it('sends inputs in batches: about 30 messages a second, not 120', () => {
    const { a, room } = playOnline(40, 15);
    const seconds = room.tickNo / 120;
    const perSecond = a.sent / seconds;
    expect(perSecond).toBeGreaterThan(20);
    expect(perSecond).toBeLessThan(40);
  }, 60000);

  it('still works on a laggy connection (120 ms each way)', () => {
    const { room, a } = playOnline(120, 30);
    expect(room.state!.matchOver).toBe(true);
    expect(a.session!.sim.match.scores).toEqual(room.state!.match.scores);
  }, 60000);

  it('a guest with a wrong code is turned away; a third player finds it full', () => {
    const sent: ServerMsg[] = [];
    const conn = (): Conn => ({ send: (d) => sent.push(JSON.parse(d) as ServerMsg) });
    const empty = new MatchRoom(() => 0);
    expect(empty.join(conn(), 'guest')).toBe(false);
    expect(sent.at(-1)).toEqual({ t: 'error', reason: 'noroom' });
    const room = new MatchRoom(() => 0);
    room.join(conn(), 'host', { ball: 0, gamesToWin: 1, scoring: 'par' });
    room.join(conn(), 'guest');
    expect(room.join(conn(), 'guest')).toBe(false);
    expect(sent.at(-1)).toEqual({ t: 'error', reason: 'full' });
  });

  it('if a player leaves, the other is told', () => {
    const sent: ServerMsg[] = [];
    const host: Conn = { send: (d) => sent.push(JSON.parse(d) as ServerMsg) };
    const guest: Conn = { send: () => {} };
    const room = new MatchRoom(() => 0);
    room.join(host, 'host', { ball: 0, gamesToWin: 1, scoring: 'par' });
    room.join(guest, 'guest');
    room.leave(guest);
    expect(sent.at(-1)).toEqual({ t: 'left' });
    expect(room.over).toBe(true);
  });

  it('quick chat: phrases go to both players, at most one per player every 1.2 s, fixed phrases only', () => {
    let now = 0;
    const room = new MatchRoom(() => now);
    const got: ServerMsg[][] = [[], []];
    const conns: Conn[] = [0, 1].map((i) => ({ send: (d: string) => got[i].push(JSON.parse(d) as ServerMsg) }));
    room.join(conns[0], 'host', { ball: 0, gamesToWin: 1, scoring: 'par' });
    room.join(conns[1], 'guest');
    const chats = (i: number) => got[i].filter((m) => m.t === 'chat');
    room.message(conns[1], JSON.stringify({ t: 'chat', id: 0 }));
    room.message(conns[1], JSON.stringify({ t: 'chat', id: 1 })); // too soon
    room.message(conns[0], JSON.stringify({ t: 'chat', id: 99 })); // not a phrase
    expect(chats(0)).toEqual([{ t: 'chat', from: 1, id: 0 }]);
    expect(chats(1)).toEqual([{ t: 'chat', from: 1, id: 0 }]);
    now = 1300;
    room.message(conns[1], JSON.stringify({ t: 'chat', id: 3 }));
    expect(chats(0).at(-1)).toEqual({ t: 'chat', from: 1, id: 3 });
  });

  it('voice setup only passes between players in a private room, never in a quick match', () => {
    for (const [roles, passes] of [[['host', 'guest'], true], [['auto', 'auto'], false]] as const) {
      const room = new MatchRoom(() => 0);
      const got: ServerMsg[][] = [[], []];
      const conns: Conn[] = [0, 1].map((i) => ({ send: (d: string) => got[i].push(JSON.parse(d) as ServerMsg) }));
      room.join(conns[0], roles[0], { ball: 0, gamesToWin: 1, scoring: 'par' });
      room.join(conns[1], roles[1], { ball: 0, gamesToWin: 1, scoring: 'par' });
      expect(got[0].find((m) => m.t === 'start')).toMatchObject({ private: passes });
      room.message(conns[0], JSON.stringify({ t: 'rtc', d: { sdp: 'offer' } }));
      expect(got[1].some((m) => m.t === 'rtc')).toBe(passes);
      // Never echoed back to the sender.
      expect(got[0].some((m) => m.t === 'rtc')).toBe(false);
    }
  });
});
