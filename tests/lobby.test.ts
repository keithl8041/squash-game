import { describe, expect, it } from 'vitest';
import { Lobby, type LobbyConn, type LobbyServerMsg, type PlayingEntry } from '../src/net/lobby';
import { MatchRoom, type Conn } from '../src/net/room';
import type { ServerMsg } from '../src/net/protocol';

function client() {
  const got: LobbyServerMsg[] = [];
  const conn: LobbyConn = { send: (d) => got.push(JSON.parse(d) as LobbyServerMsg) };
  return { conn, got, last: () => got.at(-1)! };
}

describe('quick-match lobby', () => {
  it('shows zero of everything to start with', () => {
    const lobby = new Lobby(() => 0);
    const a = client();
    lobby.connect(a.conn);
    expect(a.last()).toEqual({ t: 'counts', waiting: [0, 0, 0, 0], playing: [0, 0, 0, 0] });
  });

  it('pairs the first two players waiting on the same ball, with one room code', () => {
    let n = 0;
    const lobby = new Lobby(() => 0, () => ['BCDF', 'GHJK'][n++]);
    const [a, b, c] = [client(), client(), client()];
    for (const x of [a, b, c]) lobby.connect(x.conn);
    lobby.message(a.conn, JSON.stringify({ t: 'queue', ball: 2 }));
    expect(c.last()).toMatchObject({ waiting: [0, 0, 1, 0] });
    // A different ball doesn't pair with them.
    lobby.message(c.conn, JSON.stringify({ t: 'queue', ball: 0 }));
    expect(c.last()).toMatchObject({ waiting: [1, 0, 1, 0] });
    lobby.message(b.conn, JSON.stringify({ t: 'queue', ball: 2 }));
    expect(a.got).toContainEqual({ t: 'matched', code: 'BCDF', ball: 2 });
    expect(b.got).toContainEqual({ t: 'matched', code: 'BCDF', ball: 2 });
    expect(c.got.some((m) => m.t === 'matched')).toBe(false);
    expect(c.last()).toMatchObject({ waiting: [1, 0, 0, 0] });
  });

  it('cancelling or leaving takes you out of the queue', () => {
    const lobby = new Lobby(() => 0);
    const [a, b] = [client(), client()];
    lobby.connect(a.conn);
    lobby.connect(b.conn);
    lobby.message(a.conn, JSON.stringify({ t: 'queue', ball: 1 }));
    lobby.message(a.conn, JSON.stringify({ t: 'cancel' }));
    expect(b.last()).toMatchObject({ waiting: [0, 0, 0, 0] });
    lobby.message(a.conn, JSON.stringify({ t: 'queue', ball: 1 }));
    lobby.leave(a.conn);
    expect(b.last()).toMatchObject({ waiting: [0, 0, 0, 0] });
  });

  it('counts players in matches per ball, private rooms included, until they end', () => {
    let now = 0;
    const lobby = new Lobby(() => now);
    const a = client();
    lobby.connect(a.conn);
    lobby.roomStarted('BCDF', 3);
    lobby.roomStarted('GHJK', 3);
    expect(a.last()).toMatchObject({ playing: [0, 0, 0, 4] });
    lobby.roomEnded('BCDF');
    expect(a.last()).toMatchObject({ playing: [0, 0, 0, 2] });
    // A room that never reports its end stops counting after an hour.
    now = 2 * 60 * 60 * 1000;
    expect(lobby.counts().playing).toEqual([0, 0, 0, 0]);
  });

  it("ignores rubbish and balls that don't exist", () => {
    const lobby = new Lobby(() => 0);
    const a = client();
    lobby.connect(a.conn);
    lobby.message(a.conn, 'not json');
    lobby.message(a.conn, JSON.stringify({ t: 'queue', ball: 9 }));
    expect(lobby.counts().waiting).toEqual([0, 0, 0, 0]);
  });

  it("a matched pair both join with 'auto': whoever is first hosts, the match starts", () => {
    const room = new MatchRoom(() => 0);
    const sent: ServerMsg[][] = [[], []];
    const conns: Conn[] = [0, 1].map((i) => ({ send: (d: string) => sent[i].push(JSON.parse(d) as ServerMsg) }));
    room.join(conns[1], 'auto', { ball: 2, gamesToWin: 1, scoring: 'par' });
    room.join(conns[0], 'auto', { ball: 2, gamesToWin: 1, scoring: 'par' });
    expect(room.started).toBe(true);
    expect(room.ball).toBe(2);
    expect(sent[1][0]).toEqual({ t: 'joined', you: 0 });
    expect(sent[0][0]).toEqual({ t: 'joined', you: 1 });
  });

  it('survives hibernation: queue places and matches come back after a wake', () => {
    // What the Durable Object keeps: each socket's queue place, and the matches in storage.
    const place = new Map<LobbyConn, number | null>();
    let saved: [string, PlayingEntry][] = [];
    const hooks = { queued: (c: LobbyConn, b: number | null) => place.set(c, b), playing: (e: [string, PlayingEntry][]) => (saved = e) };
    const before = new Lobby(() => 0, () => 'BCDF', hooks);
    const [a, b, c] = [client(), client(), client()];
    for (const x of [a, b, c]) before.connect(x.conn);
    before.message(a.conn, JSON.stringify({ t: 'queue', ball: 1 }));
    before.roomStarted('GHJK', 3);
    expect(place.get(a.conn)).toBe(1);

    // Asleep: memory gone. Awake: rebuilt from what was kept.
    const after = new Lobby(() => 0, () => 'BCDF', hooks);
    after.restore(saved, [a, b, c].map((x) => ({ conn: x.conn, ball: place.get(x.conn) ?? null })));
    expect(after.counts()).toMatchObject({ waiting: [0, 1, 0, 0], playing: [0, 0, 0, 2] });
    after.message(b.conn, JSON.stringify({ t: 'queue', ball: 1 }));
    expect(a.got).toContainEqual({ t: 'matched', code: 'BCDF', ball: 1 });
    expect(place.get(a.conn)).toBeNull();
  });
});
