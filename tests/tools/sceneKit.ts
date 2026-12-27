// Shared by the scene tests: a stand-in canvas and app, and a match run frame by frame.
import type { SoundEngine } from '../../src/audio/engine';
import { Input } from '../../src/engine/input';
import { DEFAULT_OPTIONS, type Options } from '../../src/game/options';
import { MatchScene } from '../../src/scenes/match';
import type { App, GameMode, Scene } from '../../src/scenes/scene';

/** A 2D context that accepts every call: enough to run the draw code headlessly. */
export function stubContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop() {} };
  const noop = () => {};
  const handler: ProxyHandler<object> = {
    get(target: Record<string, unknown>, key: string) {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 10 });
      if (key.startsWith('create')) return () => gradient;
      return (target[key] = noop);
    },
    set(target: Record<string, unknown>, key: string, v: unknown) {
      target[key] = v;
      return true;
    },
  };
  return new Proxy({}, handler) as CanvasRenderingContext2D;
}

/**
 * A stand-in offscreen canvas, so scenes take the same path as in a browser:
 * the building and the rubber on the walls painted once, not every frame.
 */
class StubCanvas {
  private readonly ctx = stubContext();
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  getContext() {
    return this.ctx;
  }
}
(globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas ??= StubCanvas;

export function app(mode: GameMode, extra: Partial<App['settings']> = {}, options: Partial<Options> = {}) {
  const sound = { play() {}, say() {}, muted: false } as unknown as SoundEngine;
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
    // (Straight into the match, unless a test wants the warm-up.)
    options: { ...DEFAULT_OPTIONS, warmUp: false, ...options },
    scene: null,
    go(next) {
      a.scene = next;
    },
  };
  return a;
}

/** Runs a match scene for a while, drawing every frame, until it hands over to another scene. */
export function runScene(a: ReturnType<typeof app>, seconds: number): MatchScene {
  const scene = new MatchScene(a);
  const ctx = stubContext();
  let i = 0;
  for (let t = 0; t < seconds && !a.scene; t += 1 / 120, i++) {
    // Player 1's soft-shot key about once a second: a throw, then a lob serve, when it's their serve.
    if (i % 240 === 0 || i % 240 === 116) a.tap('Period');
    scene.update(1 / 120);
    a.input.endStep();
    scene.render(ctx, 0.5);
  }
  return scene;
}
