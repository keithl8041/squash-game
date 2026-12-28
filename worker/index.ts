import { COURT_REPORT_MS, Courts, type CourtEntry } from '../src/net/courts';
import { KingRoom } from '../src/net/kingRoom';
import { isRoomCode, type MatchConfig } from '../src/net/protocol';
import { MatchRoom, type Conn } from '../src/net/room';

interface Env {
  ROOMS: DurableObjectNamespace;
  LOBBY: DurableObjectNamespace;
  ASSETS: Fetcher;
}

/** One place that knows how busy each King of the Court court is. */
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
 * Durable Object, and `/api/rooms/KING3` to that King of the Court court's;
 * `/api/court` says which court to join. Everything else is the game's static
 * files.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const room = url.pathname.match(/^\/api\/rooms\/([A-Z]{4}|KING[1-9]\d{0,5})$/);
    if (room) {
      if (!isRoomCode(room[1]) && !/^KING\d+$/.test(room[1])) return new Response('Unknown room code', { status: 404 });
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(room[1])).fetch(request);
    }
    if (url.pathname === '/api/court') return lobbyOf(env).fetch(new Request(`https://lobby/assign${url.search}`));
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
  return { ball: n('ball', 0, 3, 0), gamesToWin: n('games', 1, 3, 1) as 1 | 2 | 3, scoring: q.get('scoring') === 'english' ? 'english' : q.get('scoring') === 'king' ? 'king' : 'par' };
}

/** One room code = one Durable Object, running at most one match (or King of the Court court) at a time. */
export class GameRoom {
  private room: MatchRoom | KingRoom | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** The public King of the Court court this is, if it is one, and when it last reported in (ms). */
  private court: number | null = null;
  private reportedAt = 0;

  constructor(
    _state: DurableObjectState,
    private env: Env,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const q = url.searchParams;
    const court = url.pathname.match(/KING(\d+)$/);
    this.court = court ? Number(court[1]) : null;
    const role = court ? 'auto' : q.get('role') === 'host' ? 'host' : q.get('role') === 'auto' ? 'auto' : 'guest';
    const settings = role === 'guest' ? undefined : hostSettings(q);
    // A host (or the first of a pair) starts a fresh room when the last match is over, or there's none yet.
    const fresh = !this.room || this.room.over;
    if (role !== 'guest' && fresh) {
      this.room = court || settings!.scoring === 'king'
        ? new KingRoom(() => Date.now(), undefined, court ? 0 : settings!.ball, (n) => this.report(n), undefined, !court)
        : new MatchRoom(() => Date.now());
    }
    const room = this.room && !this.room.over ? this.room : new MatchRoom(() => Date.now());

    const { client, server, conn } = accept();
    // Hosting on a code whose King of the Court is already going: that code is taken.
    const taken = room instanceof KingRoom && role === 'host' && !fresh;
    if (taken) conn.send(JSON.stringify({ t: 'error', reason: 'taken' }));
    if (taken || !(room instanceof KingRoom ? room.join(conn) : room.join(conn, role, settings))) {
      server.close(1000, 'refused');
      return new Response(null, { status: 101, webSocket: client });
    }
    // For an idea of how many play online. (Not the code: anyone with that could walk in.)
    const kind = court ? 'king' : room instanceof KingRoom ? 'king with friends' : 'match';
    console.log({ event: 'join', kind, court: this.court, country: (request as { cf?: { country?: string } }).cf?.country });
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
        if (this.court !== null && Date.now() - this.reportedAt > COURT_REPORT_MS && room instanceof KingRoom) this.report(room.people);
        this.stopIfOver(room);
      }, TICK_MS);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  private stopIfOver(room: MatchRoom | KingRoom): void {
    // (A straggler from the last match mustn't stop the clock on this one.)
    if (!room.over || room !== this.room) return;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Tell the allocator how many are on this court. Best effort. */
  private report(people: number): void {
    if (this.court === null) return;
    this.reportedAt = Date.now();
    lobbyOf(this.env)
      .fetch(new Request('https://lobby/report', { method: 'POST', body: JSON.stringify({ court: this.court, people }) }))
      .catch(() => {});
  }
}

/**
 * Sends newcomers to a King of the Court court (one of these for everyone, but
 * it only hears of comings and goings). What it knows is in storage, so it can
 * sleep in between.
 */
export class GameLobby {
  private courts: Courts | null = null;

  constructor(
    private state: DurableObjectState,
    _env: Env,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const saved = this.courts ? null : await this.state.storage.get<[number, CourtEntry][]>('courts');
    const courts = (this.courts ??= new Courts(Date.now, new Map(saved ?? [])));
    const url = new URL(request.url);
    if (url.pathname === '/report') {
      const { court, people } = (await request.json()) as { court: number; people: number };
      courts.report(court, people);
      await this.state.storage.put('courts', courts.entries);
      return new Response(null, { status: 204 });
    }
    const not = Number(url.searchParams.get('not'));
    const court = courts.assign(Number.isInteger(not) && not > 0 ? not : null);
    await this.state.storage.put('courts', courts.entries);
    return Response.json({ court });
  }
}
