import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { CpuControl } from '../src/game/controllers';
import { NO_INTENT } from '../src/game/controls';
import { kingAlone } from '../src/game/king';
import { AWAY_MS } from '../src/net/kingRoom';
import type { ServerMsg } from '../src/net/protocol';
import { MatchRoom, type Conn } from '../src/net/room';
import { OnlineSession } from '../src/net/session';
import { MatchScene } from '../src/scenes/match';
import { OnlineScene } from '../src/scenes/online';
import { SetupScene } from '../src/scenes/setup';
import { KingNet } from './tools/kingNet';
import { app, stubContext } from './tools/sceneKit';

const DT = 1 / 120;

/** Someone at home, playing well enough when they're on and wandering about when they're not. */
class Person {
  session: OnlineSession | null = null;
  private cpu: { seat: number; c: CpuControl } | null = null;
  readonly calls: string[] = [];
  hits = 0;
  matched: { code: string; ball: number } | null = null;
  idle = false;
  constructor(readonly link: ReturnType<KingNet['connect']>, private seed: number) {}

  step(t: number): void {
    for (const m of this.link.take()) {
      if (m.t === 'start') this.session = new OnlineSession(m, (c) => this.link.send(c));
      else this.session?.onMessage(m);
    }
    const s = this.session;
    if (!s) return;
    const seat = kingAlone(s.sim.king!) ? -1 : s.sim.king!.seats.indexOf(s.you);
    let intent = this.idle ? NO_INTENT : { ...NO_INTENT, mx: Math.sin(t + this.seed), mz: Math.cos(t * 0.7) };
    if (seat < 0) this.cpu = null;
    else if (!this.idle) {
      if (this.cpu?.seat !== seat) {
        this.cpu = { seat, c: new CpuControl(s.sim, seat as 0 | 1, s.sim.ballType.cpu, mulberry32(this.seed)) };
        s.sim.bodies[s.you].speedMul = 1;
      }
      intent = this.cpu.c.think(DT) as typeof intent;
    }
    for (const e of s.update(DT, intent)) {
      this.cpu?.c.onEvent(e);
      if (e.type === 'strike') this.hits++;
      if (e.type === 'rallyEnd') this.calls.push(e.result.call);
    }
    for (const n of s.news) if (n.t === 'matched') this.matched = n;
  }
}

const play = (net: KingNet, people: Person[], seconds: number, onStep: () => void = () => {}) => {
  for (let i = 0; i < seconds * 120; i++) {
    net.step(DT);
    for (const p of people) p.step(net.now);
    onStep();
  }
};

describe('King of the Court online', () => {
  it('four people over a slow connection hear the same calls and see the same court; one leaves mid-rally', () => {
    // (The double yellow: on the beginners' ball, good players' rallies go on for half a minute.)
    const net = new KingNet(0.06, 7, 3);
    const people = [0, 1, 2, 3].map((i) => new Person(net.connect(), i + 1));
    play(net, people, 60);
    const sim = net.room.state;
    // Four people, and no members: they've all had their turn and gone.
    expect(sim.king!.who.filter((w) => w === 'human')).toHaveLength(4);
    play(net, people, 30);
    expect(sim.king!.who.filter((w) => w === 'cpu')).toHaveLength(0);
    expect(people[0].calls.length).toBeGreaterThan(8);
    expect(people[0].calls).not.toContain('TOO SLOW');
    for (const p of people) {
      expect(p.calls).toEqual(people[0].calls);
      expect(p.session!.sim.king!.seats).toEqual(sim.king!.seats);
      expect(p.session!.sim.king!.queue).toEqual(sim.king!.queue);
    }

    // Whoever's King goes home in the middle of a rally: a member plays on for them.
    for (let i = 0; i < 120 * 30 && sim.state !== 'rally'; i++) play(net, people, DT);
    const king = sim.king!.seats[sim.match.server];
    const gone = people.find((p) => p.session!.you === king)!;
    gone.link.close();
    const rest = people.filter((p) => p !== gone);
    const before = rest[0].calls.length;
    play(net, rest, 0.2);
    expect(sim.king!.who[king]).toBe('cpu');
    expect(sim.state).toBe('rally');
    play(net, rest, 40);
    expect(rest[0].calls.length).toBeGreaterThan(before + 2);
    expect(sim.king!.who.filter((w) => w === 'cpu')).toHaveLength(0);
    expect(net.heard).toEqual([1, 2, 3, 4, 3]);
  }, 60_000);

  it("everyone hears every hit once, and corrections never show as a jump", () => {
    const net = new KingNet(0.05, 7, 3);
    const people = [0, 1, 2].map((i) => new Person(net.connect(), i + 1));
    play(net, people, 1);
    const jumps = { raw: 0, drawn: 0 };
    const last = new Map<object, { raw: number[]; drawn: number[] }>();
    const before = people.map((p) => p.hits);
    let shots = 0;
    const { state } = net.room;
    const step = state.step.bind(state);
    state.step = (dt, all) => {
      const evs = step(dt, all);
      shots += evs.filter((e) => e.type === 'strike').length;
      return evs;
    };
    play(net, people, 40, () => {
      const s = people[0].session!;
      for (const b of s.sim.bodies) {
        const raw = [b.x, b.z];
        let drawn = raw;
        s.eased(() => (drawn = [b.x, b.z]));
        // Drawing leaves the match as it was.
        expect([b.x, b.z]).toEqual(raw);
        const was = last.get(b);
        if (was) {
          jumps.raw = Math.max(jumps.raw, Math.hypot(raw[0] - was.raw[0], raw[1] - was.raw[1]));
          jumps.drawn = Math.max(jumps.drawn, Math.hypot(drawn[0] - was.drawn[0], drawn[1] - was.drawn[1]));
        }
        last.set(b, { raw, drawn });
      }
    });
    const heard = people.map((p, i) => p.hits - before[i]);
    console.log('hits', shots, 'heard', heard, 'biggest step in a tick: sim', jumps.raw.toFixed(3), 'drawn', jumps.drawn.toFixed(3));
    expect(shots).toBeGreaterThan(8);
    // (One may be on its way at either end.)
    for (const h of heard) expect(Math.abs(h - shots)).toBeLessThanOrEqual(1);
    expect(jumps.raw).toBeGreaterThan(0.15);
    expect(jumps.drawn).toBeLessThan(0.15);
  });

  it('alone, you play the members; a seventh person is turned away; empty, it stops', () => {
    const net = new KingNet();
    const one = new Person(net.connect(), 1);
    play(net, [one], 30);
    expect(one.calls.length).toBeGreaterThan(1);
    expect(net.room.state.king!.who.filter(Boolean)).toHaveLength(3);
    const more = [2, 3, 4, 5, 6].map((i) => new Person(net.connect(), i));
    const late = net.connect();
    net.step(0.1);
    expect(late.take()).toEqual([{ t: 'error', reason: 'full' }]);
    for (const p of [one, ...more]) p.link.close();
    net.step(0.1);
    expect(net.room.over).toBe(true);
  }, 60_000);

  it('with friends there are no members: alone you wait, two play on, and someone leaving never brings one in', () => {
    const net = new KingNet(0.05, 7, 3, true);
    const { state: sim } = net.room;
    const cpus = () => sim.king!.who.filter((w) => w === 'cpu').length;
    const here = () => sim.king!.who.filter((w) => w === 'human').length;
    const agree = (people: Person[]) => {
      play(net, people, 0.3);
      for (const p of people) {
        const { king } = p.session!.sim;
        expect([king!.seats, king!.queue, king!.who, king!.leaving]).toEqual([sim.king!.seats, sim.king!.queue, sim.king!.who, sim.king!.leaving]);
      }
    };
    const always = () => {
      expect(cpus()).toBe(0);
      const on = [...sim.king!.seats, ...sim.king!.queue];
      expect(new Set(on).size).toBe(on.length);
      expect(on.filter((n) => sim.king!.who[n] === 'human')).toHaveLength(here());
      // Nobody serves or rallies against an empty seat.
      if (sim.state !== 'point') expect(sim.king!.seats.map((n) => sim.king!.who[n])).toEqual(['human', 'human']);
    };
    const add = (seed: number) => new Person(net.connect(), seed);

    const a = add(1);
    const been = { x0: 9, x1: 0 };
    play(net, [a], 20, () => {
      always();
      const { x } = sim.bodies[a.session?.you ?? 0];
      Object.assign(been, { x0: Math.min(been.x0, x), x1: Math.max(been.x1, x) });
    });
    expect(sim.state).toBe('point');
    expect(a.calls).toEqual([]);
    // Your feet are your own meanwhile.
    expect(been.x1 - been.x0).toBeGreaterThan(4);

    const b = add(2);
    play(net, [a, b], 40, always);
    expect(a.calls.length).toBeGreaterThan(3);
    expect(a.calls).toEqual(b.calls);
    expect(a.calls).not.toContain('TOO SLOW');
    agree([a, b]);

    const c = add(3);
    play(net, [a, b, c], 30, always);
    expect(a.calls).toEqual(b.calls);
    agree([a, b, c]);

    // The one serving goes in the middle of a rally.
    for (let i = 0; i < 120 * 30 && sim.state !== 'rally'; i++) play(net, [a, b, c], DT);
    const seated = sim.king!.seats[sim.match.server];
    const all = [a, b, c];
    const gone = all.find((p) => p.session!.you === seated)!;
    const king = sim.king!.seats[1 - sim.match.server];
    const rest = all.filter((p) => p !== gone);
    gone.link.close();
    play(net, rest, 0.2, always);
    expect(sim.king!.seats[1 - sim.match.server]).toBe(king);
    let n = rest[0].calls.length;
    play(net, rest, 30, always);
    expect(rest[0].calls.length).toBeGreaterThan(n + 1);
    agree(rest);

    // Then the King, right after a rally: one left, waiting again.
    for (let i = 0; i < 120 * 30 && sim.state !== 'point'; i++) play(net, rest, DT);
    const boss = rest.find((p) => p.session!.you === sim.king!.seats[1 - sim.match.server])!;
    const last = rest.find((p) => p !== boss)!;
    boss.link.close();
    play(net, [last], 0.2);
    n = last.calls.length;
    play(net, [last], 15, always);
    expect(last.calls).toHaveLength(n);
    agree([last]);
    const d = add(4);
    play(net, [last, d], 25, always);
    expect(last.calls.length).toBeGreaterThan(n + 1);
    agree([last, d]);
  }, 90_000);

  it('waiting still costs next to no messages, and wandering off for good gives your place up', () => {
    const net = new KingNet();
    const away = new Person(net.connect(), 1);
    const busy = new Person(net.connect(), 2);
    away.idle = true;
    play(net, [away, busy], 2);
    // (On court it's every batch, 30 a second: the server needs them on time.)
    let waited = 0;
    let sent = 0;
    let was = away.link.sent.length;
    play(net, [away, busy], 40, () => {
      const n = away.link.sent.length;
      if (away.session!.sim.king!.queue.includes(away.session!.you)) {
        waited += DT;
        sent += n - was;
      }
      was = n;
    });
    expect(waited).toBeGreaterThan(5);
    expect(sent / waited).toBeLessThan(5);
    for (let t = 0; t < AWAY_MS / 1000 && net.room.people === 2; t += 1) play(net, [away, busy], 1);
    expect(net.room.people).toBe(1);
    play(net, [away, busy], 0.2);
    expect(away.session!.status).toBe('away');
    expect(busy.session!.status).toBe('playing');
  }, 90_000);

  it('challenges: no, no answer, and yes, which gets you both the same room', () => {
    const net = new KingNet();
    const [a, b, c] = [1, 2, 3].map((i) => new Person(net.connect(), i));
    const all = [a, b, c];
    play(net, all, 0.5);
    const ask = (from: Person, to: Person) => from.session!.challenge(to.session!.you, 2);
    ask(a, b);
    play(net, all, 0.3);
    expect(b.session!.news.splice(0)).toEqual([{ t: 'challenged', from: a.session!.you, ball: 2 }]);
    expect(c.session!.news).toEqual([]);
    b.session!.answer(a.session!.you, false);
    play(net, all, 0.3);
    expect(a.session!.news.splice(0)).toEqual([{ t: 'declined', from: b.session!.you }]);
    // An answer to a question nobody asked does nothing.
    c.session!.answer(a.session!.you, true);
    ask(a, b);
    play(net, all, 0.3);
    b.session!.answer(a.session!.you, true);
    play(net, all, 0.3);
    expect(a.matched).toEqual({ t: 'matched', code: 'BCDF', ball: 2 });
    expect(b.matched).toEqual(a.matched);
    expect(c.matched).toBeNull();
    // They go before you've answered.
    ask(c, a);
    play(net, all, 0.3);
    a.link.close();
    play(net, [b, c], 0.3);
    expect(c.session!.news.at(-1)).toEqual({ t: 'declined', from: a.session!.you });
  });

  it("a challenged pair both join with 'auto': whoever is first hosts, the match starts", () => {
    const room = new MatchRoom(() => 0);
    const sent: ServerMsg[][] = [[], []];
    const conns: Conn[] = [0, 1].map((i) => ({ send: (d: string) => sent[i].push(JSON.parse(d) as ServerMsg) }));
    room.join(conns[1], 'auto', { ball: 2, gamesToWin: 1, scoring: 'par' });
    room.join(conns[0], 'auto', { ball: 2, gamesToWin: 1, scoring: 'par' });
    expect(room.started).toBe(true);
    expect(room.ball).toBe(2);
    expect(sent[1][0]).toEqual({ t: 'joined', you: 0 });
    expect(sent[0][0]).toEqual({ t: 'joined', you: 1 });
  });
});

/** Runs the online screen with sockets that go to `net` (King courts) or nowhere (rooms), and `courts` for what the server says. */
async function onScreen(courts: () => { ok: boolean; court?: number }, body: (k: { a: ReturnType<typeof app>; net: KingNet; urls: string[]; sockets: FakeWs[]; frame: (key?: string, n?: number) => Promise<void> }) => Promise<void>) {
  const net = new KingNet(0.02);
  const urls: string[] = [];
  const sockets: FakeWs[] = [];
  const g = globalThis as unknown as Record<string, unknown>;
  const saved = { WebSocket: g.WebSocket, location: g.location, fetch: g.fetch };
  g.WebSocket = class extends FakeWs {
    static OPEN = 1;
    constructor(url: string) {
      super(url, net);
      urls.push(url);
      sockets.push(this);
    }
  };
  g.location = { protocol: 'http:', host: 'x', search: '' };
  g.fetch = async () => {
    const r = courts();
    return { ok: r.ok, json: async () => ({ court: r.court }) };
  };
  try {
    const a = app('online');
    const ctx = stubContext();
    a.scene = new OnlineScene(a);
    const frame = async (key?: string, n = 1) => {
      for (let i = 0; i < n; i++) {
        if (key && i === 0) a.tap(key);
        net.step(DT);
        for (const s of sockets) s.pump();
        a.scene!.update(DT);
        a.input.endStep();
        if (i % 10 === 0) a.scene!.render(ctx, 0.5);
        if (i < 5) await Promise.resolve();
      }
      await new Promise((r) => setTimeout(r, 0));
    };
    await body({ a, net, urls, sockets, frame });
  } finally {
    Object.assign(g, saved);
  }
}

class FakeWs {
  readyState = 1;
  sent: unknown[] = [];
  private on: Record<string, ((e: unknown) => void)[]> = {};
  private link: ReturnType<KingNet['connect']> | null = null;
  constructor(readonly url: string, net: KingNet) {
    if (/KING\d|scoring=king/.test(url)) this.link = net.connect();
  }
  addEventListener(type: string, cb: (e: unknown) => void) {
    (this.on[type] ??= []).push(cb);
  }
  send(d: string) {
    this.sent.push(JSON.parse(d));
    this.link?.send(JSON.parse(d));
  }
  close() {
    this.link?.close();
    this.readyState = 3;
  }
  push(m: unknown) {
    for (const cb of this.on.message ?? []) cb({ data: JSON.stringify(m) });
  }
  pump() {
    for (const m of this.link?.take() ?? []) this.push(m);
  }
}

describe('the online screen', () => {
  it('straight on to a court; ESC for the menu; ESC again for setup', () => onScreen(() => ({ ok: true, court: 3 }), async ({ a, net, urls, frame }) => {
    await frame();
    await frame(undefined, 60);
    expect(urls[0]).toContain('/api/rooms/KING3?role=auto');
    expect(net.room.people).toBe(1);
    const online = a.scene as OnlineScene;
    expect(online.touchPlay).toBe(true);
    // Everything there is to press while you're there.
    for (const k of ['KeyC', 'Digit2', 'KeyX', 'KeyX', 'KeyP', 'Period', 'Comma']) await frame(k, 20);
    await frame(undefined, 600);
    await frame('Escape', 20);
    expect(online.touchPlay).toBe(false);
    expect(net.room.people).toBe(0);
    await frame('Escape');
    expect(a.scene).toBeInstanceOf(SetupScene);
  }));

  it('challenge a member: a match against them here, then back', () => onScreen(() => ({ ok: true, court: 1 }), async ({ a, net, frame }) => {
    await frame();
    await frame(undefined, 60);
    await frame('KeyX', 5);
    await frame('Digit1', 5);
    expect(a.scene).toBeInstanceOf(MatchScene);
    const m = a.scene as MatchScene;
    expect(m.online).toBe(false);
    expect(m.sim.king).toBeNull();
    expect(['NEWBIE', 'LOBBER', 'BOASTER']).toContain(m.sim.players[1].name);
    expect(net.room.people).toBe(0);
    await frame('KeyP');
    await frame('KeyQ');
    expect(a.scene).toBeInstanceOf(OnlineScene);
  }));

  it('challenged: Y takes you both off to a room', () => onScreen(() => ({ ok: true, court: 1 }), async ({ a, net, urls, sockets, frame }) => {
    await frame();
    await frame(undefined, 60);
    const you = net.room.state.king!.who.indexOf('human');
    const other = net.connect();
    await frame(undefined, 30);
    other.send({ t: 'challenge', to: you, ball: 2 });
    await frame(undefined, 30);
    await frame('KeyY', 30);
    expect(other.take().some((m) => m.t === 'matched')).toBe(true);
    expect(urls.at(-1)).toMatch(/rooms\/BCDF\?role=auto&ball=2/);
    sockets.at(-1)!.push({ t: 'start', you: 1, config: { seed: 5, ball: 2, gamesToWin: 1, scoring: 'par' }, tick: 0 });
    await frame(undefined, 5);
    expect((a.scene as MatchScene).sim.ballType.id).toBe('yellow');
    expect(net.room.people).toBe(1);
  }));

  it('on a gamepad: Start asks and accepts, Back says not now, and the prompts say so', () => onScreen(() => ({ ok: true, court: 1 }), async ({ a, net, urls, frame }) => {
    a.settings.devices = ['pad', 'arrows'];
    await frame();
    await frame(undefined, 60);
    const inside = a.scene as unknown as { match?: MatchScene };
    const match = Object.values(inside).find((v) => v instanceof MatchScene) as unknown as { chatOpen: number; desk: { open: boolean; draw(c: CanvasRenderingContext2D): void } };
    const said = () => {
      const lines: string[] = [];
      const ctx = stubContext();
      match.desk.draw(new Proxy(ctx, { get: (o, k) => (k === 'fillText' ? (s: string) => lines.push(s) : Reflect.get(o, k)), set: (o, k, v) => Reflect.set(o, k, v) }));
      return lines.join('|');
    };
    expect(said()).toContain('START: challenge');
    await frame('PadStart', 5);
    expect(match.desk.open).toBe(true);
    await frame('PadStart', 5);
    expect(match.desk.open).toBe(false);

    const you = net.room.state.king!.who.indexOf('human');
    const other = net.connect();
    await frame(undefined, 30);
    other.take();
    other.send({ t: 'challenge', to: you, ball: 2 });
    await frame(undefined, 30);
    expect(said()).toContain('START: play');
    await frame('PadBack', 30);
    expect(match.chatOpen).toBe(0);
    expect(other.take().some((m) => m.t === 'declined')).toBe(true);
    other.send({ t: 'challenge', to: you, ball: 2 });
    await frame(undefined, 30);
    await frame('PadStart', 30);
    expect(other.take().some((m) => m.t === 'matched')).toBe(true);
    expect(urls.at(-1)).toContain('rooms/BCDF');
  }));

  it('no server: says so. A private match still gives you a knock-about, and codes for friends', () => onScreen(() => ({ ok: false }), async ({ a, net, urls, frame }) => {
    await frame();
    await frame(undefined, 5);
    const online = a.scene as OnlineScene;
    expect(online.touchPlay).toBe(false);
    await frame('ArrowDown');
    await frame('ArrowDown');
    await frame('Enter', 5);
    expect(urls.at(-1)).toContain('role=host');
    expect(online.touchPlay).toBe(true);
    await frame('Escape', 3);
    // King with friends.
    await frame('ArrowUp');
    await frame('Enter', 40);
    expect(urls.at(-1)).toContain('scoring=king');
    expect(net.room.people).toBe(1);
  }));
});
