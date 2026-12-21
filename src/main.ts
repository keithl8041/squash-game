import { SoundEngine } from './audio/engine';
import { Input } from './engine/input';
import { startLoop } from './engine/loop';
import { VIEW_H, VIEW_W } from './engine/view';
import type { App, Scene } from './scenes/scene';
import { followLastUsed } from './game/controls';
import { LADDER, loadProgress } from './game/ladder';
import { loadOptions } from './game/options';
import { TitleScene } from './scenes/title';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const input = new Input(window);
const sound = new SoundEngine();
// Audio can only start after a user gesture.
for (const ev of ['keydown', 'pointerdown'] as const) window.addEventListener(ev, () => sound.unlock());

let view = { scale: 1, ox: 0, oy: 0, dpr: 1 };

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const scale = Math.min(w / VIEW_W, h / VIEW_H);
  view = { scale, ox: (w - VIEW_W * scale) / 2, oy: (h - VIEW_H * scale) / 2, dpr };
}
window.addEventListener('resize', resize);
resize();

let scene: Scene;
const app: App = {
  input,
  sound,
  settings: { mode: '1p', ballIndex: 0, rung: Math.min(loadProgress().beaten, LADDER.length - 1), drill: 0, devices: ['arrows', 'wasd'], lefty: [false, false] },
  options: loadOptions(),
  go(next) {
    scene = next;
  },
};
sound.volume = app.options.volume / 10;
scene = new TitleScene(app);

// Offline play once loaded (production builds only; dev uses Vite's live reload).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

startLoop(
  (dt) => {
    input.pollPads();
    if (!app.settings.devicesChosen) app.settings.devices = followLastUsed(app.settings.devices, input);
    if (input.wasPressed('KeyM')) sound.toggleMute();
    scene.update(dt);
    input.endStep();
  },
  (alpha) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0f1a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const k = view.dpr * view.scale;
    ctx.setTransform(k, 0, 0, k, view.dpr * view.ox, view.dpr * view.oy);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEW_W, VIEW_H);
    ctx.clip();
    scene.render(ctx, alpha);
    ctx.restore();
  },
);
