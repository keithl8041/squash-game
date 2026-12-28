import type { Piece } from './anatomy';
import { pack } from './pack';

// Models the bodies away from the main thread, so nothing stutters while it does.
const port = self as unknown as { onmessage: ((e: MessageEvent<Piece[]>) => void) | null; postMessage(m: unknown, t: Transferable[]): void };
port.onmessage = (e) => {
  for (const piece of e.data) {
    const p = pack(piece);
    port.postMessage(p, [p.vertices, p.index.buffer]);
  }
};
