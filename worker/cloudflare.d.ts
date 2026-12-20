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

interface DurableObjectState {
  readonly id: DurableObjectId;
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
}

interface ResponseInit {
  webSocket?: WebSocket | null;
}
