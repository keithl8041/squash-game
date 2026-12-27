import { describe, expect, it } from 'vitest';
import { Input } from '../src/engine/input';
import { BUTTONS, STICK_R, TouchControls } from '../src/engine/touch';
import { bindingsOf, followLastUsed, readIntent } from '../src/game/controls';
import { MatchRoom, type Conn } from '../src/net/room';
import type { ServerMsg } from '../src/net/protocol';
import { MatchScene } from '../src/scenes/match';
import { OnlineSession } from '../src/net/session';
import { SettingsScene, rowY } from '../src/scenes/settings';
import { SetupScene } from '../src/scenes/setup';
import { TitleScene } from '../src/scenes/title';
import { app, stubContext } from './tools/sceneKit';

function screen() {
  const on: Record<string, (e: unknown) => void> = {};
  const input = new Input({ addEventListener: (t: string, cb: (e: unknown) => void) => (on[t] = cb) } as unknown as Pick<Window, 'addEventListener'>);
  const ev = (id: number, x: number, y: number, pointerType = 'touch') => ({ pointerId: id, clientX: x, clientY: y, pointerType });
  return {
    input,
    down: (id: number, x: number, y: number, type?: string) => on.pointerdown(ev(id, x, y, type)),
    move: (id: number, x: number, y: number) => on.pointermove(ev(id, x, y)),
    up: (id: number) => on.pointerup(ev(id, 0, 0)),
    key: (code: string) => on.keydown({ code, repeat: false, preventDefault() {} }),
  };
}
const spot = (t: TouchControls, b: keyof typeof BUTTONS) => ({ x: t.at.x + BUTTONS[b].dx, y: t.at.y + BUTTONS[b].dy });

describe('thumb controls', () => {
  it('the stick appears wherever the left thumb lands, and trails a thumb that slides far', () => {
    const t = new TouchControls();
    for (const [x, y] of [[100, 600], [420, 300]]) {
      t.down(1, x, y);
      expect(t.vector()).toEqual({ x: 0, y: 0 });
      t.move(1, x + STICK_R, y);
      expect(t.vector()!.x).toBeCloseTo(1);
      // Way past the edge, then back just a little: already going the other way.
      t.move(1, x + 300, y);
      expect(t.vector()!.x).toBeCloseTo(1);
      t.move(1, x + 300 - STICK_R * 2, y);
      expect(t.vector()!.x).toBeCloseTo(-1);
      t.up(1);
      expect(t.vector()).toBeNull();
    }
  });

  it('a gentle push walks', () => {
    const t = new TouchControls();
    t.down(1, 200, 500);
    t.move(1, 200, 500 + STICK_R * 0.4);
    expect(t.vector()!.y).toBeGreaterThan(0.2);
    expect(t.vector()!.y).toBeLessThan(0.6);
  });

  it('the buttons shift toward the thumb, and a tap nowhere near brings them to it', () => {
    const t = new TouchControls();
    const before = spot(t, 'hard');
    t.down(2, before.x - 30, before.y);
    t.up(2);
    expect(spot(t, 'hard').x).toBeLessThan(before.x);
    t.down(2, 900, 420);
    expect(t.isHeld('hard')).toBe(true);
    expect(Math.hypot(spot(t, 'hard').x - 900, spot(t, 'hard').y - 420)).toBeLessThan(1);
  });

  it('never leaves the screen, however you tap', () => {
    const t = new TouchControls();
    t.layout(-139, 1419, 720);
    for (let i = 0; i < 200; i++) {
      t.down(2, 1419 - (i % 7), 719 - (i % 5));
      t.up(2);
    }
    for (const b of ['hard', 'soft', 'dive'] as const) {
      const p = spot(t, b);
      expect(p.x + BUTTONS[b].r).toBeLessThan(1419);
      expect(p.y + BUTTONS[b].r).toBeLessThan(720);
    }
  });

  it('both thumbs at once: move and hit; the dive button presses both shots', () => {
    const s = screen();
    s.input.setPlaying(true);
    const b = bindingsOf('touch');
    s.down(1, 200, 500);
    s.move(1, 200, 420);
    const hard = spot(s.input.controls, 'hard');
    s.down(2, hard.x, hard.y);
    expect(readIntent(s.input, b)).toMatchObject({ hard: true, soft: false, hold: { hard: true, soft: false } });
    expect(readIntent(s.input, b).mz).toBeCloseTo(-1);
    s.input.endStep();
    // Held isn't pressed again.
    expect(readIntent(s.input, b).hard).toBe(false);
    s.up(2);
    expect(readIntent(s.input, b).hold!.hard).toBe(false);
    const dive = spot(s.input.controls, 'dive');
    s.down(2, dive.x, dive.y);
    expect(readIntent(s.input, b)).toMatchObject({ hard: true, soft: true });
    // Pausing lets go of everything.
    s.input.setPlaying(false);
    expect(readIntent(s.input, b)).toMatchObject({ mx: 0, mz: 0, hold: { hard: false, soft: false } });
  });

  it('player 1 is on touch as soon as the screen is touched, and off it with a key', () => {
    const s = screen();
    s.down(1, 10, 10);
    expect(followLastUsed(['arrows', 'wasd'], s.input)).toEqual(['touch', 'wasd']);
    s.input.endStep();
    s.key('ArrowUp');
    expect(followLastUsed(['touch', 'wasd'], s.input)).toEqual(['arrows', 'wasd']);
  });
});

describe('tapping the menus', () => {
  /** An app whose input we can tap. */
  function tappable() {
    const s = screen();
    const a = app('1p');
    a.input = s.input;
    s.input.touch = true;
    const show = () => a.scene!.render(stubContext(), 0);
    return { a, s, tap: (x: number, y: number) => { show(); s.down(1, x, y); s.up(1); a.scene!.update(1 / 120); s.input.endStep(); } };
  }

  it('from the title, through setup, into a match, pause and out again', () => {
    const { a, tap } = tappable();
    a.scene = new SetupScene(a);
    // Right side of the ball row: the next ball. Left side: back again.
    tap(900, 230);
    expect(a.settings.ballIndex).toBe(2);
    tap(400, 230);
    expect(a.settings.ballIndex).toBe(1);
    // Nothing there: nothing happens.
    tap(100, 400);
    expect(a.scene).toBeInstanceOf(SetupScene);
    tap(850, 675);
    expect(a.scene).toBeInstanceOf(MatchScene);
    const match = a.scene as unknown as MatchScene;
    expect(match.touchPlay).toBe(true);
    tap(1236, 170);
    expect(match.touchPlay).toBe(false);
    tap(640, 306);
    expect(match.touchPlay).toBe(true);
    tap(1236, 170);
    tap(640, 476);
    expect(a.scene).toBeInstanceOf(SetupScene);
  });

  it('settings: tap a row to change it', () => {
    const { a, tap } = tappable();
    a.scene = new SettingsScene(a, () => new TitleScene(a));
    expect(a.options.shotControl).toBe('timing');
    tap(900, rowY('shotControl'));
    expect(a.options.shotControl).toBe('direction');
    tap(640, 678);
    expect(a.scene).toBeInstanceOf(TitleScene);
  });
});

describe('timing online', () => {
  it('each player\'s choice reaches the server and the other side', () => {
    let now = 0;
    const room = new MatchRoom(() => now, () => 5);
    const sessions: (OnlineSession | undefined)[] = [];
    const conns: Conn[] = [0, 1].map((i) => ({
      send(data: string) {
        const m = JSON.parse(data) as ServerMsg;
        if (m.t === 'start') sessions[i] = new OnlineSession(m, (c) => room.message(conns[i], JSON.stringify(c)), ['A', 'B'], ['#00f', '#f00']);
        else sessions[i]?.onMessage(m);
      },
    }));
    room.join(conns[0], 'host');
    room.join(conns[1], 'guest');
    sessions[0]!.setTimed(true);
    sessions[1]!.setTimed(false);
    for (let i = 0; i < 30; i++) {
      now += 1000 / 120;
      room.tick();
    }
    expect(room.state!.players.map((p) => p.timed)).toEqual([true, false]);
    for (const s of sessions) expect(s!.sim.players.map((p) => p.timed)).toEqual([true, false]);
  });
});
