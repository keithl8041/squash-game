import { describe, expect, it } from 'vitest';
import type { SoundEngine } from '../src/audio/engine';
import { Input } from '../src/engine/input';
import { DRILLS } from '../src/game/drills';
import { DEFAULT_OPTIONS, type Options } from '../src/game/options';
import { DrillOverScene } from '../src/scenes/drillOver';
import { GameOverScene } from '../src/scenes/gameOver';
import { MatchScene } from '../src/scenes/match';
import { SettingsScene } from '../src/scenes/settings';
import { TitleScene } from '../src/scenes/title';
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
    settings: { mode, ballIndex: 1, rung: 0, drill: 0, ...extra },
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

  it('a best-of-3 English match runs to the results screen', () => {
    const a = app('1p', {}, { gamesToWin: 2, scoring: 'english' });
    const s = runScene(a, 900);
    expect(s.sim.match.games[1]).toBe(2);
    expect(a.scene).toBeInstanceOf(GameOverScene);
    a.scene!.render(stubContext(), 0);
  });

  it('tutorial: runs and draws, waiting for the player', () => {
    const s = runScene(app('tutorial'), 10);
    expect(s.controllers.map((c) => c.kind)).toEqual(['human', 'idle']);
  });

  it('a full match ends on the results screen, which draws', () => {
    const a = app('1p');
    // Player 1 only ever serves, so the CPU wins the match.
    runScene(a, 600);
    expect(a.scene).toBeInstanceOf(GameOverScene);
    a.scene!.render(stubContext(), 0);
  });
});
