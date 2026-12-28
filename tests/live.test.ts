// Live test against a running Worker (`npm run dev:worker`, or a deployed URL):
//   LIVE_URL=http://127.0.0.1:8787 npx vitest run tests/live.test.ts
// Skipped otherwise. Two CPU players connect over real WebSockets and play in real time.
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { CpuControl } from '../src/game/controllers';
import { NO_INTENT } from '../src/game/controls';
import { newRoomCode, type ClientMsg, type MatchConfig, type ServerMsg } from '../src/net/protocol';
import { OnlineSession } from '../src/net/session';

const LIVE = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.LIVE_URL;

/** A WebSocket to the live server, queueing messages like the game's RoomSocket. */
export class LiveSocket {
  inbox: ServerMsg[] = [];
  ws: WebSocket;
  open: Promise<void>;
  constructor(path: string) {
    this.ws = new WebSocket(`${LIVE!.replace(/^http/, 'ws')}${path}`);
    this.ws.addEventListener('message', (e) => this.inbox.push(JSON.parse(String(e.data)) as ServerMsg));
    this.open = new Promise((ok, fail) => {
      this.ws.addEventListener('open', () => ok());
      this.ws.addEventListener('error', () => fail(new Error(`could not connect to ${path}`)));
    });
  }
  send(m: unknown): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }
  take(): ServerMsg[] {
    return this.inbox.splice(0);
  }
}

/** A CPU player on a live connection, driving its own predicting session (in King, whenever it's on). */
export class LivePlayer {
  session: OnlineSession | null = null;
  cpu: CpuControl | null = null;
  private seat = -1;
  rallies = 0;
  constructor(readonly socket: LiveSocket) {}
  step(dt: number): void {
    for (const m of this.socket.take()) {
      if (m.t === 'start') this.session = new OnlineSession(m, (c: ClientMsg) => this.socket.send(c), ['A', 'B'], ['#00f', '#f00']);
      else this.session?.onMessage(m);
    }
    if (!this.session) return;
    const { sim, you } = this.session;
    const seat = sim.king ? sim.king.seats.indexOf(you) : you;
    if (seat !== this.seat) {
      this.seat = seat;
      this.cpu = seat < 0 ? null : new CpuControl(sim, seat as 0 | 1, sim.ballType.cpu, mulberry32(you + 11));
    }
    for (const ev of this.session.update(dt, this.cpu?.think(dt) ?? NO_INTENT)) {
      this.cpu?.onEvent(ev);
      if (ev.type === 'rallyEnd' && !ev.result.replay) this.rallies++;
    }
  }
}

/** Runs players in real time for `seconds`, stepping every few ms like a browser frame loop. */
export async function runLive(players: LivePlayer[], seconds: number): Promise<void> {
  let last = performance.now();
  const end = last + seconds * 1000;
  while (performance.now() < end) {
    await new Promise((r) => setTimeout(r, 8));
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    for (const p of players) p.step(dt);
  }
}

const settings: Omit<MatchConfig, 'seed'> = { ball: 1, gamesToWin: 1, scoring: 'par' };
const q = (role: string) => `?role=${role}&ball=${settings.ball}&games=${settings.gamesToWin}&scoring=${settings.scoring}`;

describe.skipIf(!LIVE)('live server', () => {
  it('private room: host and guest connect, play real rallies, and agree on the score', async () => {
    const code = newRoomCode();
    const host = new LivePlayer(new LiveSocket(`/api/rooms/${code}${q('host')}`));
    await host.socket.open;
    await runLive([host], 0.3);
    const guest = new LivePlayer(new LiveSocket(`/api/rooms/${code}${q('guest')}`));
    await guest.socket.open;
    await runLive([host, guest], 25);
    expect(host.session).not.toBeNull();
    expect(guest.session).not.toBeNull();
    expect(host.session!.rtt).not.toBeNull();
    expect(host.rallies).toBeGreaterThan(0);
    // Both sides heard the same calls and show the same score.
    expect(guest.rallies).toBe(host.rallies);
    expect(guest.session!.sim.match.scores).toEqual(host.session!.sim.match.scores);
    console.log('live', code, 'rallies', host.rallies, 'score', host.session!.sim.match.scores, 'rtt', host.session!.rtt);
    host.socket.ws.close();
    guest.socket.ws.close();
  }, 60000);

  it('King of the Court: three people sent to one court hear the same calls; a challenge gets two of them a match', async () => {
    const court = async () => ((await (await fetch(`${LIVE}/api/court`)).json()) as { court: number }).court;
    const first = await court();
    const people: LivePlayer[] = [];
    for (let i = 0; i < 3; i++) {
      const n = i === 0 ? first : await court();
      expect(n).toBe(first);
      const p = new LivePlayer(new LiveSocket(`/api/rooms/KING${n}?role=auto`));
      await p.socket.open;
      people.push(p);
      await runLive(people, 0.4);
    }
    await runLive(people, 25);
    const [a, b, c] = people.map((p) => p.session!);
    expect(new Set([a.you, b.you, c.you]).size).toBe(3);
    expect(people[0].rallies).toBeGreaterThan(0);
    for (const s of [b, c]) {
      expect(s.sim.king!.seats).toEqual(a.sim.king!.seats);
      expect(s.sim.king!.queue).toEqual(a.sim.king!.queue);
    }
    console.log('king court', first, 'rallies', people.map((p) => p.rallies), 'rtt', a.rtt);

    a.challenge(b.you, 2);
    await runLive(people, 0.4);
    expect(b.news.splice(0)).toEqual([{ t: 'challenged', from: a.you, ball: 2 }]);
    b.answer(a.you, true);
    await runLive(people, 0.4);
    const matched = [a, b].map((s) => s.news.find((m) => m.t === 'matched') as { code: string; ball: number });
    expect(matched[0].code).toBe(matched[1].code);
    const pair = matched.map((m) => new LivePlayer(new LiveSocket(`/api/rooms/${m.code}?role=auto&ball=${m.ball}&games=1&scoring=par`)));
    await Promise.all(pair.map((p) => p.socket.open));
    people[0].socket.ws.close();
    people[1].socket.ws.close();
    await runLive([...pair, people[2]], 4);
    expect(pair[0].session?.sim.ballType.id).toBe('yellow');
    expect(pair.map((p) => p.session!.you).sort()).toEqual([0, 1]);
    // One person left on the court: their places have gone back to members.
    expect(c.sim.king!.who.filter((w) => w === 'human')).toHaveLength(1);
    for (const p of [...pair, people[2]]) p.socket.ws.close();
  }, 60000);

  it('King of the Court with a code: only the people who join, and it starts when there are two', async () => {
    const code = newRoomCode();
    const join = async (query: string) => {
      const p = new LivePlayer(new LiveSocket(`/api/rooms/${code}${query}`));
      await p.socket.open;
      return p;
    };
    const host = await join('?role=host&ball=3&games=1&scoring=king');
    await runLive([host], 4);
    expect(host.session!.sim.king!.who.filter((w) => w !== null)).toEqual(['human']);
    expect(host.rallies).toBe(0);
    const guest = await join('?role=guest');
    await runLive([host, guest], 20);
    expect(host.rallies).toBeGreaterThan(0);
    expect(guest.rallies).toBe(host.rallies);
    expect(guest.session!.sim.king!.who.filter((w) => w !== null)).toEqual(['human', 'human']);
    for (const p of [host, guest]) p.socket.ws.close();
  }, 60000);

  it('a wrong code is turned away', async () => {
    const s = new LiveSocket(`/api/rooms/ZZZZ?role=guest`);
    await s.open;
    await new Promise((r) => setTimeout(r, 300));
    expect(s.take()).toContainEqual({ t: 'error', reason: 'noroom' });
  }, 10000);
});
