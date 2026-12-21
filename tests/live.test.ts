// Live test against a running Worker (`npm run dev:worker`, or a deployed URL):
//   LIVE_URL=http://127.0.0.1:8787 npx vitest run tests/live.test.ts
// Skipped otherwise. Two CPU players connect over real WebSockets and play in real time.
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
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

/** A CPU player on a live connection, driving its own predicting session. */
export class LivePlayer {
  session: OnlineSession | null = null;
  cpu: CpuControl | null = null;
  rallies = 0;
  constructor(readonly socket: LiveSocket) {}
  step(dt: number): void {
    for (const m of this.socket.take()) {
      if (m.t === 'start') {
        this.session = new OnlineSession(m, (c: ClientMsg) => this.socket.send(c), ['A', 'B'], ['#00f', '#f00']);
        this.cpu = new CpuControl(this.session.sim, m.you, BALL_TYPES[m.config.ball].cpu, mulberry32(m.you + 11));
      } else this.session?.onMessage(m);
    }
    if (!this.session || !this.cpu) return;
    for (const ev of this.session.update(dt, this.cpu.think(dt))) {
      this.cpu.onEvent(ev);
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

  it('quick match: counts start empty, two players on the same ball are paired and counted as playing', async () => {
    const watch = new LiveSocket('/api/lobby');
    await watch.open;
    await new Promise((r) => setTimeout(r, 300));
    const counts = () => (watch.take().filter((m) => (m as { t: string }).t === 'counts').at(-1) ?? null) as unknown as { waiting: number[]; playing: number[] } | null;
    const first = counts();
    console.log('lobby on arrival', JSON.stringify(first));
    expect(first?.waiting).toEqual([0, 0, 0, 0]);

    // Two players queue for the yellow ball and get the same code.
    const lobbies = [new LiveSocket('/api/lobby'), new LiveSocket('/api/lobby')];
    await Promise.all(lobbies.map((l) => l.open));
    lobbies[0].send({ t: 'queue', ball: 2 });
    await new Promise((r) => setTimeout(r, 300));
    expect(counts()?.waiting).toEqual([0, 0, 1, 0]);
    lobbies[1].send({ t: 'queue', ball: 2 });
    await new Promise((r) => setTimeout(r, 300));
    const matched = lobbies.map((l) => l.take().find((m) => (m as { t: string }).t === 'matched') as unknown as { code: string; ball: number });
    expect(matched[0]?.code).toBeTruthy();
    expect(matched[1]?.code).toBe(matched[0].code);

    const auto = `?role=auto&ball=2&games=1&scoring=par`;
    const players = matched.map((m) => new LivePlayer(new LiveSocket(`/api/rooms/${m.code}${auto}`)));
    await Promise.all(players.map((p) => p.socket.open));
    await runLive(players, 8);
    expect(players[0].session?.sim.ballType.id).toBe('yellow');
    expect(players.map((p) => p.session!.you).sort()).toEqual([0, 1]);
    const during = counts();
    console.log('lobby during the match', JSON.stringify(during));
    expect(during?.playing).toEqual([0, 0, 2, 0]);

    for (const p of players) p.socket.ws.close();
    await new Promise((r) => setTimeout(r, 800));
    const after = counts();
    console.log('lobby after they left', JSON.stringify(after));
    expect(after?.playing).toEqual([0, 0, 0, 0]);
    for (const l of [...lobbies, watch]) l.ws.close();
  }, 60000);

  it('a wrong code is turned away', async () => {
    const s = new LiveSocket(`/api/rooms/ZZZZ?role=guest`);
    await s.open;
    await new Promise((r) => setTimeout(r, 300));
    expect(s.take()).toContainEqual({ t: 'error', reason: 'noroom' });
  }, 10000);
});
