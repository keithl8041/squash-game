import type { LobbyClientMsg, LobbyServerMsg } from './lobby';
import type { ClientMsg, MatchConfig, ServerMsg } from './protocol';

/** A connection to a room, as the match scene sees it (a WebSocket, or a fake in tests). */
export interface RoomConnection {
  readonly state: 'connecting' | 'open' | 'closed';
  send(m: ClientMsg): void;
  /** Messages received since the last call. */
  take(): ServerMsg[];
  close(): void;
}

/** A WebSocket to a room, with the messages queued until the scene reads them. */
export class RoomSocket implements RoomConnection {
  private ws: WebSocket;
  private inbox: ServerMsg[] = [];
  /** 'closed' once the connection drops (or never opened). */
  state: 'connecting' | 'open' | 'closed' = 'connecting';

  constructor(code: string, role: 'host' | 'guest' | 'auto', settings?: Omit<MatchConfig, 'seed'>) {
    const q = new URLSearchParams({ role });
    if (settings) {
      q.set('ball', String(settings.ball));
      q.set('games', String(settings.gamesToWin));
      q.set('scoring', settings.scoring);
    }
    this.ws = new WebSocket(apiUrl(`/api/rooms/${code}?${q}`));
    this.ws.addEventListener('open', () => (this.state = 'open'));
    this.ws.addEventListener('close', () => (this.state = 'closed'));
    this.ws.addEventListener('error', () => (this.state = 'closed'));
    this.ws.addEventListener('message', (e) => {
      try {
        this.inbox.push(JSON.parse(String(e.data)) as ServerMsg);
      } catch {
        // Ignore anything malformed.
      }
    });
  }

  send(m: ClientMsg): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** Messages received since the last call. */
  take(): ServerMsg[] {
    return this.inbox.splice(0);
  }

  close(): void {
    this.ws.close();
    this.state = 'closed';
  }
}

/** A WebSocket address on this site (wss on https). */
function apiUrl(path: string): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${location.host}${path}`;
}

/** The quick-match lobby: live counts, and a match when one's found. */
export class LobbySocket {
  private ws = new WebSocket(apiUrl('/api/lobby'));
  private inbox: LobbyServerMsg[] = [];
  state: 'connecting' | 'open' | 'closed' = 'connecting';

  constructor() {
    this.ws.addEventListener('open', () => (this.state = 'open'));
    this.ws.addEventListener('close', () => (this.state = 'closed'));
    this.ws.addEventListener('error', () => (this.state = 'closed'));
    this.ws.addEventListener('message', (e) => {
      try {
        this.inbox.push(JSON.parse(String(e.data)) as LobbyServerMsg);
      } catch {
        // Ignore anything malformed.
      }
    });
  }

  send(m: LobbyClientMsg): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  take(): LobbyServerMsg[] {
    return this.inbox.splice(0);
  }

  close(): void {
    this.ws.close();
    this.state = 'closed';
  }
}
