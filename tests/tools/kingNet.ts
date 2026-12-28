// A King of the Court court with the real server room behind it, and connections with a delay.
import { KingRoom } from '../../src/net/kingRoom';
import type { ClientMsg, ServerMsg } from '../../src/net/protocol';
import type { Conn } from '../../src/net/room';
import type { RoomConnection } from '../../src/net/socket';

export class KingNet {
  now = 0;
  private post: { at: number; go: () => void }[] = [];
  readonly heard: number[] = [];
  readonly room: KingRoom;

  constructor(private delay = 0.04, seed = 7, ball = 0, friends = false) {
    this.room = new KingRoom(() => this.now * 1000, () => seed, ball, (n) => this.heard.push(n), () => 'BCDF', friends);
  }

  later(go: () => void): void {
    this.post.push({ at: this.now + this.delay, go });
  }

  step(dt: number): void {
    this.now += dt;
    while (this.post.length && this.post[0].at <= this.now) this.post.shift()!.go();
    this.room.tick();
  }

  /** Someone joins: their end of the connection. */
  connect(): RoomConnection & { sent: ClientMsg[] } {
    const inbox: ServerMsg[] = [];
    const conn: Conn = { send: (d) => this.later(() => inbox.push(JSON.parse(d) as ServerMsg)) };
    this.room.join(conn);
    const sent: ClientMsg[] = [];
    const { room } = this;
    const link = {
      state: 'open' as 'connecting' | 'open' | 'closed',
      sent,
      send: (m: ClientMsg) => (sent.push(m), this.later(() => room.message(conn, JSON.stringify(m)))),
      take: () => inbox.splice(0),
      close: () => {
        if (link.state !== 'closed') this.later(() => room.leave(conn));
        link.state = 'closed';
      },
    };
    return link;
  }
}
