// The few Cloudflare Workers runtime types this worker uses (instead of a
// dependency on @cloudflare/workers-types).

interface DurableObjectId {}

interface DurableObjectStub {
  fetch(request: Request): Promise<Response>;
}

interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}

interface DurableObjectState {
  readonly id: DurableObjectId;
  readonly storage: DurableObjectStorage;
  /** Hibernation API: the runtime owns the socket and calls webSocketMessage / webSocketClose. */
  acceptWebSocket(ws: WebSocket): void;
  getWebSockets(): WebSocket[];
}

interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

/** The two ends of a server-side WebSocket: [client, server]. */
declare class WebSocketPair {
  0: WebSocket;
  1: WebSocket;
}

interface WebSocket {
  /** Server side: start handling this socket in the Worker. */
  accept(): void;
  /** Hibernation: a little data kept with the socket while the object sleeps. */
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

interface ResponseInit {
  webSocket?: WebSocket | null;
}
