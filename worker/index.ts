import { isRoomCode, type MatchConfig } from '../src/net/protocol';
import { MatchRoom, type Conn } from '../src/net/room';

interface Env {
  ROOMS: DurableObjectNamespace;
  ASSETS: Fetcher;
}

/**
 * The whole site: `/api/rooms/ABCD` (a WebSocket) goes to that room's
 * Durable Object; everything else is the game's static files.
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

  constructor(_state: DurableObjectState, _env: Env) {}

  async fetch(request: Request): Promise<Response> {
    const q = new URL(request.url).searchParams;
    const role = q.get('role') === 'host' ? 'host' : 'guest';
    // A host starts a fresh room when the last match is over (or none yet).
    if (role === 'host' && (!this.room || this.room.over)) this.room = new MatchRoom(() => Date.now());
    const room = this.room && !this.room.over ? this.room : new MatchRoom(() => Date.now());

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
    if (!room.join(conn, role, role === 'host' ? hostSettings(q) : undefined)) {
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
    if (room.started && !this.timer) {
      this.timer = setInterval(() => {
        room.tick();
        this.stopIfOver(room);
      }, TICK_MS);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  private stopIfOver(room: MatchRoom): void {
    if (room.over && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
