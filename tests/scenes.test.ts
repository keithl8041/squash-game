import { describe, expect, it } from 'vitest';
import type { SoundEngine } from '../src/audio/engine';
import { Input } from '../src/engine/input';
import { DRILLS } from '../src/game/drills';
import { DEFAULT_OPTIONS, type Options } from '../src/game/options';
import { DrillOverScene } from '../src/scenes/drillOver';
import { GameOverScene } from '../src/scenes/gameOver';
import { MatchScene } from '../src/scenes/match';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { mulberry32 } from '../src/engine/math';
import type { ClientMsg, ServerMsg } from '../src/net/protocol';
import { MatchRoom, type Conn } from '../src/net/room';
import { OnlineSession } from '../src/net/session';
import type { RoomConnection } from '../src/net/socket';
import { SettingsScene } from '../src/scenes/settings';
import { OnlineScene } from '../src/scenes/online';
import { TitleScene } from '../src/scenes/title';
import { SetupScene } from '../src/scenes/setup';
import { followLastUsed } from '../src/game/controls';
import type { App, GameMode, Scene } from '../src/scenes/scene';

/** A 2D context that accepts every call: enough to run the draw code headlessly. */
function stubContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop() {} };
  const handler: ProxyHandler<object> = {
    get(target: Record<string, unknown>, key: string) {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 10 });
      if (key.startsWith('create')) return () => gradient;
      return () => {};
    },
    set(target: Record<string, unknown>, key: string, v: unknown) {
      target[key] = v;
      return true;
    },
  };
  return new Proxy({}, handler) as CanvasRenderingContext2D;
}

function app(mode: GameMode, extra: Partial<App['settings']> = {}, options: Partial<Options> = {}) {
  const sound = { play() {}, muted: false } as unknown as SoundEngine;
  const listeners: Record<string, (e: unknown) => void> = {};
  const target = { addEventListener: (type: string, cb: (e: unknown) => void) => (listeners[type] = cb) };
  const a: App & { scene: Scene | null; tap(code: string): void } = {
    input: new Input(target as unknown as Pick<Window, 'addEventListener'>),
    /** Press and release a key. */
    tap(code) {
      listeners.keydown?.({ code, repeat: false, preventDefault() {} });
      listeners.keyup?.({ code });
    },
    sound,
    settings: { mode, ballIndex: 1, rung: 0, drill: 0, devices: ['arrows', 'wasd'], lefty: [false, false], ...extra },
    options: { ...DEFAULT_OPTIONS, ...options },
    scene: null,
    go(next) {
      a.scene = next;
    },
  };
  return a;
}

/** Runs a match scene for a while, drawing every frame, until it hands over to another scene. */
function runScene(a: ReturnType<typeof app>, seconds: number): MatchScene {
  const scene = new MatchScene(a);
  const ctx = stubContext();
  let i = 0;
  for (let t = 0; t < seconds && !a.scene; t += 1 / 120, i++) {
    // Player 1's soft-shot key every 2 s: serves when it's their serve.
    if (i % 240 === 0) a.tap('Period');
    scene.update(1 / 120);
    a.input.endStep();
    scene.render(ctx, 0.5);
  }
  return scene;
}

describe('match scene, every mode, headless', () => {
  it('1 player vs CPU: plays and draws without errors', () => {
    const a = app('1p');
    const s = runScene(a, 30);
    expect(s.controllers.map((c) => c.kind)).toEqual(['human', 'cpu']);
    expect(s.sim.match.scores[0] + s.sim.match.scores[1]).toBeGreaterThan(0);
  });

  it('club ladder uses the rung as the opponent', () => {
    const s = runScene(app('ladder', { rung: 2 }), 5);
    expect(s.sim.players[1].name).toBe('BOASTER');
    expect(s.sim.ballType.id).toBe('red');
  });

  it('2 players: both human', () => {
    const s = runScene(app('2p'), 3);
    expect(s.controllers.map((c) => c.kind)).toEqual(['human', 'human']);
  });

  for (let i = 0; i < DRILLS.length; i++) {
    it(`drill ${DRILLS[i].id}: runs to the results screen`, () => {
      const a = app('drills', { drill: i });
      runScene(a, 70);
      if (DRILLS[i].id === 'ghost') return; // nobody runs to the targets, so it never ends
      expect(a.scene).toBeInstanceOf(DrillOverScene);
      a.scene!.render(stubContext(), 0);
    });
  }

  it.each([1, 2, 3, 2654435761, 3485492253, 4042277144, 360597397, 77, 1234, 98765])('R during the point pause plays a slow-motion replay, then play carries on (seed %i)', (seed) => {
    const a = app('1p');
    a.seed = seed;
    const scene = new MatchScene(a);
    const ctx = stubContext();
    const step = () => {
      scene.update(1 / 120);
      a.input.endStep();
      scene.render(ctx, 0.5);
    };
    for (let i = 0; i < 120 * 60 && scene.sim.state !== 'point'; i++) {
      if (i % 240 === 0) a.tap('Period');
      step();
    }
    expect(scene.sim.state).toBe('point');
    a.tap('KeyR');
    step();
    const replaying = () => (scene as unknown as { replaying: unknown }).replaying;
    expect(replaying()).not.toBeNull();
    const scores = [...scene.sim.match.scores];
    for (let i = 0; i < 120 * 12 && replaying(); i++) step();
    expect(replaying()).toBeNull();
    // The sim was paused during the replay, and resumes into the next serve.
    expect(scene.sim.match.scores).toEqual(scores);
    for (let i = 0; i < 120 * 3 && scene.sim.state === 'point'; i++) step();
    expect(scene.sim.state).toBe('serve');
  });

  it('settings: change an option, it applies to the next match', () => {
    const a = app('1p');
    const settings = new SettingsScene(a, () => new TitleScene(a));
    // Down to "Assist", then right: off.
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight']) {
      a.tap(key);
      settings.update();
      a.input.endStep();
    }
    settings.render(stubContext());
    expect(a.options.assist).toBe('off');
    const s = new MatchScene(a);
    expect(s.sim.players[0].assist).toBe(0);
    expect(s.sim.players[1].assist).toBeGreaterThan(0);
  });

  it('setup: each player picks keyboard or gamepad, and the match uses it', () => {
    const a = app('2p');
    const setup = new SetupScene(a);
    const ctx = stubContext();
    const press = (key: string) => {
      a.tap(key);
      setup.update();
      a.input.endStep();
      setup.render(ctx);
    };
    // Down to player 1's input, then right: WASD is player 2's, so it skips to the gamepad.
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowRight');
    expect(a.settings.devices).toEqual(['pad', 'wasd']);
    const s = new MatchScene(a);
    expect(s.controllers[0].bindings?.()).toMatchObject({ pad: 0, hard: [] });
    expect(s.controllers[1].bindings?.()).toMatchObject({ pad: -1, hard: ['Digit1', 'KeyF'] });
  });

  it('tutorial with a gamepad: player 1 follows the pad they just used, even mid-match', () => {
    const a = app('tutorial');
    const scene = new MatchScene(a);
    expect(scene.controllers[0].bindings?.()).toMatchObject({ pad: -1 });
    // A pad button (as main.ts does each step before the scene updates).
    a.input.pollPads([{ buttons: [{ pressed: true }], axes: [0, 0] }]);
    a.settings.devices = followLastUsed(a.settings.devices, a.input);
    expect(a.settings.devices[0]).toBe('pad');
    expect(scene.controllers[0].bindings?.()).toMatchObject({ pad: 0, hard: [] });
  });

  it('a best-of-3 English match runs to the results screen', () => {
    const a = app('1p', {}, { gamesToWin: 2, scoring: 'english' });
    const s = runScene(a, 900);
    expect(s.sim.match.games[1]).toBe(2);
    expect(a.scene).toBeInstanceOf(GameOverScene);
    a.scene!.render(stubContext(), 0);
  }, 20000);

  it('tutorial: runs and draws, waiting for the player', () => {
    const s = runScene(app('tutorial'), 10);
    expect(s.controllers.map((c) => c.kind)).toEqual(['human', 'idle']);
  });

  it('online: the match screen plays a whole match through a server room, to the results', () => {
    let clock = 0;
    const room = new MatchRoom(() => clock, () => 99);
    // Our side: the scene's connection (messages land at once).
    const inbox: ServerMsg[] = [];
    const conn: Conn = { send: (d) => inbox.push(JSON.parse(d) as ServerMsg) };
    const link: RoomConnection = {
      state: 'open',
      send: (m: ClientMsg) => room.message(conn, JSON.stringify(m)),
      take: () => inbox.splice(0),
      close: () => {},
    };
    // The opponent: a CPU playing through its own predicting session.
    let opp: OnlineSession | null = null;
    let oppCpu: CpuControl | null = null;
    const oppConn: Conn = {
      send: (d) => {
        const m = JSON.parse(d) as ServerMsg;
        if (m.t === 'start') {
          opp = new OnlineSession(m, (c) => room.message(oppConn, JSON.stringify(c)), ['A', 'B'], ['#00f', '#f00']);
          oppCpu = new CpuControl(opp.sim, m.you, BALL_TYPES[1].cpu, mulberry32(4));
        } else opp?.onMessage(m);
      },
    };
    room.join(conn, 'host', { ball: 1, gamesToWin: 1, scoring: 'par' });
    room.join(oppConn, 'guest');
    const start = inbox.find((m) => m.t === 'start') as Extract<ServerMsg, { t: 'start' }>;
    const a = app('online');
    const session = new OnlineSession(start, (m) => link.send(m), ['YOU', 'OPPONENT'], ['#3d8bff', '#ff7a2f']);
    inbox.length = 0;
    const scene = new MatchScene(a, { session, socket: link });
    expect(scene.controllers.map((c) => c.kind)).toEqual(['human', 'remote']);
    const ctx = stubContext();
    let i = 0;
    const oppChats: { from: number; id: number }[] = [];
    for (let t = 0; t < 900 && !a.scene; t += 1 / 120, i++) {
      if (i % 240 === 0) a.tap('Period');
      // Five seconds in: open quick chat (C) and pick "Good game!" (4).
      if (i === 600) a.tap('KeyC');
      if (i === 610) a.tap('Digit4');
      if (opp) oppChats.push(...(opp as OnlineSession).chats.splice(0));
      clock += 1000 / 120;
      scene.update(1 / 120);
      a.input.endStep();
      if (i % 4 === 0) scene.render(ctx, 0.5);
      if (opp && oppCpu) for (const ev of (opp as OnlineSession).update(1 / 120, (oppCpu as CpuControl).think(1 / 120))) (oppCpu as CpuControl).onEvent(ev);
      room.tick();
    }
    expect(room.state!.matchOver).toBe(true);
    expect(scene.sim.match.scores).toEqual(room.state!.match.scores);
    // Quick chat sent from the match screen reached the opponent.
    expect(oppChats).toContainEqual({ from: 0, id: 3 });
    expect(a.scene).toBeInstanceOf(GameOverScene);
    a.scene!.render(stubContext(), 0);
  });

  it('a full match ends on the results screen, which draws', () => {
    const a = app('1p');
    // Player 1 only ever serves, so the CPU wins the match.
    runScene(a, 600);
    expect(a.scene).toBeInstanceOf(GameOverScene);
    a.scene!.render(stubContext(), 0);
  });

  it('online lobby: menu, quick match with counts, queue, matched, into the match', () => {
    // A stand-in browser WebSocket: records what's sent, lets the test push server messages.
    const sockets: FakeWs[] = [];
    class FakeWs {
      static OPEN = 1;
      readyState = 1;
      sent: unknown[] = [];
      private on: Record<string, ((e: unknown) => void)[]> = {};
      constructor(readonly url: string) {
        sockets.push(this);
      }
      addEventListener(type: string, cb: (e: unknown) => void) {
        (this.on[type] ??= []).push(cb);
      }
      send(d: string) {
        this.sent.push(JSON.parse(d));
      }
      close() {}
      push(m: unknown) {
        for (const cb of this.on.message ?? []) cb({ data: JSON.stringify(m) });
      }
    }
    const g = globalThis as unknown as Record<string, unknown>;
    const saved = { WebSocket: g.WebSocket, location: g.location };
    g.WebSocket = FakeWs;
    g.location = { protocol: 'http:', host: 'localhost:8787' };
    try {
      const a = app('online');
      const scene = new OnlineScene(a);
      const ctx = stubContext();
      const frame = (key?: string) => {
        if (key) a.tap(key);
        scene.update();
        a.input.endStep();
        scene.render(ctx);
      };
      const lobby = sockets[0];
      expect(lobby.url).toBe('ws://localhost:8787/api/lobby');
      lobby.push({ t: 'counts', waiting: [0, 0, 0, 0], playing: [0, 0, 0, 0] });
      frame();
      frame('Enter'); // Quick match
      frame('ArrowDown');
      frame('Enter'); // queue for the next ball
      expect(lobby.sent.at(-1)).toMatchObject({ t: 'queue' });
      lobby.push({ t: 'counts', waiting: [0, 0, 1, 0], playing: [0, 0, 0, 0] });
      frame();
      lobby.push({ t: 'matched', code: 'BCDF', ball: (lobby.sent.at(-1) as { ball: number }).ball });
      frame();
      const room = sockets[1];
      expect(room.url).toContain('/api/rooms/BCDF?role=auto');
      room.push({ t: 'joined', you: 1 });
      room.push({ t: 'start', you: 1, config: { seed: 5, ball: 2, gamesToWin: 1, scoring: 'par' }, tick: 0 });
      frame();
      expect(a.scene).toBeInstanceOf(MatchScene);
      (a.scene as MatchScene).render(ctx, 0.5);
      // ESC from the menu goes back to setup; private-room screens draw too.
      const b = app('online');
      const s2 = new OnlineScene(b);
      for (const k of ['ArrowDown', 'Enter']) {
        b.tap(k);
        s2.update();
        b.input.endStep();
        s2.render(ctx);
      }
      expect(sockets.at(-1)!.url).toContain('role=host');
    } finally {
      g.WebSocket = saved.WebSocket;
      g.location = saved.location;
    }
  });
});

describe('title screen', () => {
  it('two CPUs play a demo behind the title, match after match', () => {
    const a = app('1p');
    a.seed = 5;
    const title = new TitleScene(a);
    const ctx = stubContext();
    const demo = (title as unknown as { demo: { sim: { match: { scores: number[] }; matchOver: boolean }; count: number } }).demo;
    let strikes = 0;
    let lastBall = '';
    for (let t = 0; t < 600 && demo.count < 2; t += 1 / 120) {
      title.update(1 / 120);
      a.input.endStep();
      if (Math.round(t * 120) % 12 === 0) title.render(ctx, 0.5);
      const b = (demo.sim as unknown as { ball: { x: number; z: number } }).ball;
      const key = `${b.x.toFixed(1)},${b.z.toFixed(1)}`;
      if (key !== lastBall) strikes++;
      lastBall = key;
    }
    // The ball moves, and the first match finished and a second began.
    expect(strikes).toBeGreaterThan(100);
    expect(demo.count).toBe(2);
    expect(a.scene).toBeNull();
  });
});
