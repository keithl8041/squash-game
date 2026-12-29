import { SoundEngine } from './audio/engine';
import { Input } from './engine/input';
import { startLoop } from './engine/loop';
import { VIEW_H, VIEW_W } from './engine/view';
import { goEasy, keepPace, levelNow, realistic, setRealistic } from './render/figure';
import type { App, Scene } from './scenes/scene';
import { drawTouchControls, drawTurnPhone } from './render/touchOverlay';
import { followLastUsed } from './game/controls';
import { LADDER, loadProgress } from './game/ladder';
import { loadOptions } from './game/options';
import { TitleScene } from './scenes/title';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: false })!;
const input = new Input(window);
const sound = new SoundEngine();
// Audio can only start after a user gesture.
for (const ev of ['keydown', 'pointerdown', 'pointerup', 'touchend'] as const) window.addEventListener(ev, () => sound.unlock());

/** A phone or tablet: start with touch prompts. */
const coarse = window.matchMedia('(pointer: coarse)').matches;
input.touch = coarse;
let view = { scale: 1, ox: 0, oy: 0, dpr: 1 };
/** The link back to psyclone. */
const by = document.getElementById('by') as HTMLAnchorElement;
const BY_H = 28;
const BY_GAP = 6;

function resize(): void {
  // Phones pack in more pixels than the game needs, and drawing them all costs frames.
  const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 2 : Infinity);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const css = getComputedStyle(document.documentElement);
  const safe = (side: string) => parseFloat(css.getPropertyValue(`--safe-${side}`)) || 0;
  // The title keeps a strip under the game for the link. Everything else gets the full height.
  const strip = by.hidden ? 0 : BY_H + BY_GAP * 2 + safe('bottom');
  const scale = Math.min(w / VIEW_W, (h - strip) / VIEW_H);
  const oy = Math.min((h - VIEW_H * scale) / 2, h - strip - VIEW_H * scale);
  view = { scale, ox: (w - VIEW_W * scale) / 2, oy, dpr };
  // Held upright, the "turn your phone" picture fills the screen: keep to the bottom edge.
  by.style.top = `${upright() ? h - strip + BY_GAP : oy + VIEW_H * scale + BY_GAP}px`;
  // The thumb controls may use the side bars, but not what's under a notch or the home bar.
  const inset = (side: string) => safe(side) / scale;
  input.controls.layout(-view.ox / scale + inset('left'), VIEW_W + view.ox / scale - inset('right'), VIEW_H + view.oy / scale - inset('bottom'));
}
input.toView = (x, y) => ({ x: (x - view.ox) / view.scale, y: (y - view.oy) / view.scale });
window.addEventListener('resize', resize);
resize();

// Taps and keys on the link are its own: anywhere else on the title starts the game.
for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend'] as const) by.addEventListener(ev, (e) => e.stopPropagation());
by.addEventListener('keydown', (e) => e.key === 'Enter' && e.stopPropagation());
// Give the keyboard back to the game.
by.addEventListener('click', () => by.blur());

let scene: Scene;
const app: App = {
  input,
  sound,
  settings: { mode: '1p', ballIndex: 0, rung: Math.min(loadProgress().beaten, LADDER.length - 1), drill: 0, devices: [coarse ? 'touch' : 'arrows', 'wasd'], lefty: [false, false] },
  options: loadOptions(),
  go(next) {
    input.clearZones();
    scene = next;
    const hide = !(next instanceof TitleScene);
    if (hide === by.hidden) return;
    by.hidden = hide;
    if (hide) by.blur();
    resize();
  },
};
// Full screen, and locked sideways where the browser allows it. It has to be asked for as a finger lifts.
let wantFullscreen = false;
if (document.fullscreenEnabled) app.fullscreen = () => (wantFullscreen = true);
window.addEventListener('pointerup', () => {
  if (!wantFullscreen) return;
  wantFullscreen = false;
  if (document.fullscreenElement) void document.exitFullscreen();
  else {
    const lock = () => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape');
    document.documentElement.requestFullscreen().then(lock).catch(() => {});
  }
});
// Switched away on a phone: come back to a paused match.
document.addEventListener('visibilitychange', () => document.hidden && input.press('AutoPause'));
window.addEventListener('contextmenu', (e) => input.touch && e.preventDefault());
/** Held upright, on a touch screen. */
function upright(): boolean {
  return input.touch && window.innerHeight > window.innerWidth;
}

sound.volume = app.options.volume / 10;
if (coarse) goEasy();
setRealistic(app.options.graphics === 'real');
scene = new TitleScene(app);

// Offline play once loaded (production builds only; dev uses Vite's live reload).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

/** Open the game with #fps on the end of the address to see how it's running. */
const paces: number[] = [];
function drawPace(ms: number): void {
  paces.push(ms);
  if (paces.length > 120) paces.shift();
  const sorted = [...paces].sort((a, b) => a - b);
  const mean = paces.reduce((a, b) => a + b, 0) / paces.length;
  const how = app.options.graphics !== 'real' || levelNow() > 2 ? 'classic' : !realistic() ? 'loading' : ['full', 'light', 'flat crowd'][levelNow()];
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(window.innerWidth / 2 - 130, 4, 260, 22);
  ctx.fillStyle = '#fff';
  ctx.font = '13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(1000 / mean)} fps · slowest ${Math.round(sorted[Math.floor(sorted.length * 0.95)])} ms · ${how}`, window.innerWidth / 2, 15);
}

let lastFrame = performance.now();
startLoop(
  (dt) => {
    input.pollPads();
    const byTouch = input.touch || app.settings.devices[0] === 'touch';
    if (byTouch || !app.settings.devicesChosen) app.settings.devices = followLastUsed(app.settings.devices, input, app.settings.mode === '2p');
    // Well away from everyone's shot keys: M is next to the comma.
    if (input.wasPressed('Digit0')) sound.toggleMute();
    input.setPlaying(scene.touchPlay === true);
    // Nothing to see until it's turned round, so wait (an online match can't).
    if (!upright() || app.settings.mode === 'online') scene.update(dt);
    input.endStep();
  },
  (alpha) => {
    const now = performance.now();
    keepPace((now - lastFrame) / 1000);
    const took = now - lastFrame;
    lastFrame = now;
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
    if (upright()) {
      input.clearZones();
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      drawTurnPhone(ctx, window.innerWidth, window.innerHeight, performance.now() / 1000);
    } else if (scene.touchPlay && app.settings.devices[0] === 'touch') drawTouchControls(ctx, input.controls);
    if (location.hash === '#fps') drawPace(took);
  },
);
