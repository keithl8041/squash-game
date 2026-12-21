import { Lobby, type LobbyConn, type PlayingEntry } from '../src/net/lobby';
import { isRoomCode, type MatchConfig } from '../src/net/protocol';
import { MatchRoom, type Conn } from '../src/net/room';

interface Env {
  ROOMS: DurableObjectNamespace;
  LOBBY: DurableObjectNamespace;
  ASSETS: Fetcher;
}

/** There's one quick-match lobby for everyone. */
const lobbyOf = (env: Env) => env.LOBBY.get(env.LOBBY.idFromName('main'));

/** Accepts a server-side WebSocket and wraps it as a connection that never throws on send. */
function accept(): { client: WebSocket; server: WebSocket; conn: Conn } {
  const pair = new WebSocketPair();
  const [client, server] = [pair[0], pair[1]];
  server.accept();
  const conn: Conn = {
    send: (data) => {
      try {
        server.send(data);
      } catch {
        // Socket already closed.
      }
    },
  };
  return { client, server, conn };
}

/**
 * The whole site: `/api/rooms/ABCD` (a WebSocket) goes to that room's
 * Durable Object, `/api/lobby` to the quick-match lobby; everything else is
 * the game's static files.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const room = url.pathname.match(/^\/api\/rooms\/([A-Z]{4})$/);
    if (room) {
      if (!isRoomCode(room[1])) return new Response('Unknown room code', { status: 404 });
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(room[1])).fetch(request);
    }
    if (url.pathname === '/api/lobby') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      return lobbyOf(env).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

/** How often the room's clock is checked (ms); the sim itself runs at 120 Hz. */
const TICK_MS = 8;

/** Host settings from the URL, clamped to what the game supports. */
function hostSettings(q: URLSearchParams): Omit<MatchConfig, 'seed'> {
  const n = (k: string, lo: number, hi: number, d: number) => {
    const v = Math.floor(Number(q.get(k)));
    return Number.isFinite(v) && v >= lo && v <= hi ? v : d;
  };
  return { ball: n('ball', 0, 3, 0), gamesToWin: n('games', 1, 3, 1) as 1 | 2 | 3, scoring: q.get('scoring') === 'english' ? 'english' : 'par' };
}

/** One room code = one Durable Object, running at most one match at a time. */
export class GameRoom {
  private room: MatchRoom | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private code = '';
  /** This room's match has been reported to the lobby as started (and not yet ended). */
  private reported = false;

  constructor(
    _state: DurableObjectState,
    private env: Env,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const q = url.searchParams;
    this.code = url.pathname.slice(-4);
    const role = q.get('role') === 'host' ? 'host' : q.get('role') === 'auto' ? 'auto' : 'guest';
    // A host (or the first of a quick-match pair) starts a fresh room when the last match is over, or there's none yet.
    const fresh = !this.room || this.room.over;
    if (role !== 'guest' && fresh) this.room = new MatchRoom(() => Date.now());
    const room = this.room && !this.room.over ? this.room : new MatchRoom(() => Date.now());

    const { client, server, conn } = accept();
    if (!room.join(conn, role, role === 'guest' ? undefined : hostSettings(q))) {
      server.close(1000, 'refused');
      return new Response(null, { status: 101, webSocket: client });
    }
    server.addEventListener('message', (e) => room.message(conn, typeof e.data === 'string' ? e.data : ''));
    const gone = () => {
      room.leave(conn);
      this.stopIfOver(room);
    };
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);
    if (room.started && !this.reported) {
      this.reported = true;
      this.report({ code: this.code, event: 'start', ball: room.ball ?? 0 });
    }
    if (room.started && !this.timer) {
      this.timer = setInterval(() => {
        room.tick();
        this.stopIfOver(room);
      }, TICK_MS);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  private stopIfOver(room: MatchRoom): void {
    if (!room.over) return;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.reported) {
      this.reported = false;
      this.report({ code: this.code, event: 'end' });
    }
  }

  /** Tell the lobby a match started or ended, for its "playing" counts. Best effort. */
  private report(body: { code: string; event: 'start' | 'end'; ball?: number }): void {
    lobbyOf(this.env)
      .fetch(new Request('https://lobby/report', { method: 'POST', body: JSON.stringify(body) }))
      .catch(() => {});
  }
}

/** What each lobby socket remembers while the lobby sleeps: the ball it's queued for, and since when. */
interface LobbyAttachment {
  ball: number | null;
  at: number;
}

/**
 * The quick-match lobby (one for everyone): queues per ball and live counts.
 * It uses WebSocket hibernation, so people sitting on the online screen cost
 * nothing between messages. Asleep, it forgets everything in memory, so each
 * socket carries its queue place and the matches in progress are in storage;
 * `wake()` rebuilds the Lobby from them.
 */
export class GameLobby {
  private lobby: Lobby | null = null;
  private conns = new Map<WebSocket, LobbyConn>();
  private sockets = new Map<LobbyConn, WebSocket>();

  constructor(
    private state: DurableObjectState,
    _env: Env,
  ) {}

  private connOf(ws: WebSocket): LobbyConn {
    let c = this.conns.get(ws);
    if (!c) {
      c = {
        send: (data) => {
          try {
            ws.send(data);
          } catch {
            // Socket already closed.
          }
        },
      };
      this.conns.set(ws, c);
      this.sockets.set(c, ws);
    }
    return c;
  }

  private async wake(): Promise<Lobby> {
    if (this.lobby) return this.lobby;
    const lobby = new Lobby(Date.now, undefined, {
      queued: (conn, ball) => this.sockets.get(conn)?.serializeAttachment({ ball, at: Date.now() } satisfies LobbyAttachment),
      playing: (entries) => void this.state.storage.put('playing', entries),
    });
    const playing = (await this.state.storage.get<[string, PlayingEntry][]>('playing')) ?? [];
    const conns = this.state
      .getWebSockets()
      .map((ws) => ({ ws, a: (ws.deserializeAttachment() as LobbyAttachment | null) ?? { ball: null, at: 0 } }))
      .sort((x, y) => x.a.at - y.a.at)
      .map(({ ws, a }) => ({ conn: this.connOf(ws), ball: a.ball }));
    lobby.restore(playing, conns);
    this.lobby = lobby;
    return lobby;
  }

  async fetch(request: Request): Promise<Response> {
    const lobby = await this.wake();
    const url = new URL(request.url);
    if (url.pathname === '/report' && request.method === 'POST') {
      try {
        const r = (await request.json()) as { code: string; event: 'start' | 'end'; ball?: number };
        if (r.event === 'start') lobby.roomStarted(r.code, r.ball ?? 0);
        else lobby.roomEnded(r.code);
      } catch {
        return new Response('bad report', { status: 400 });
      }
      return new Response(null, { status: 204 });
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ ball: null, at: Date.now() } satisfies LobbyAttachment);
    lobby.connect(this.connOf(server));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const lobby = await this.wake();
    lobby.message(this.connOf(ws), typeof message === 'string' ? message : '');
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const lobby = await this.wake();
    const conn = this.connOf(ws);
    lobby.leave(conn);
    this.conns.delete(ws);
    this.sockets.delete(conn);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}
