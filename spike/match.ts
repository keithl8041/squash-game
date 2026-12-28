// ART-011: a real match between two computer players, for stills, strips and timings.
// /spike/match.html?t=20&n=1&ball=2  (old=1 for the flat figures, bench=1 for frame times, crop=x,y,w,h, step=s between frames)
import { DemoMatch } from '../src/scenes/demo';
import { Camera } from '../src/engine/camera';
import { figuresReady, setLevel, setRealistic } from '../src/render/figure';
import type { MatchSim } from '../src/game/sim';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => Number(q.get(k) ?? d);
const w = window as unknown as { done?: boolean; shot: () => string; info: unknown };
const canvas = document.getElementById('c') as HTMLCanvasElement;

async function main(): Promise<void> {
  // The same match each time.
  let seed = num('seed', 7);
  Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  setRealistic(!q.get('old'));
  while (!q.get('old') && !figuresReady()) await new Promise((r) => setTimeout(r, 20));
  setLevel(num('level', 0));
  const cam = new Camera();
  cam.fit(1280, 720, { top: 78, bottom: 14, side: 40 });
  const demo = new (DemoMatch as unknown as new (...a: unknown[]) => { update(dt: number): void; render(c: CanvasRenderingContext2D, a: number): void; sim: MatchSim })(cam, num('seed', 7));
  const DT = 1 / 120;
  const k = num('k', 1.5);
  const [cx, cy, cw, ch] = (q.get('crop') ?? '0,0,1280,720').split(',').map(Number);
  const n = num('n', 1);
  const cols = num('cols', n);
  canvas.width = cw * k * cols;
  canvas.height = ch * k * Math.ceil(n / cols);
  const ctx = canvas.getContext('2d')!;
  const work = document.createElement('canvas');
  work.width = 1280 * k;
  work.height = 720 * k;
  const c2 = work.getContext('2d')!;
  c2.setTransform(k, 0, 0, k, 0, 0);
  const paint = () => { c2.fillStyle = '#0b0f1a'; c2.fillRect(0, 0, 1280, 720); demo.render(c2, 1); };
  const t0 = num('t', 20);
  for (let t = 0; t < t0; t += DT) { demo.update(DT); if (t > t0 - num('warm', 1.5) && Math.round(t / DT) % 2 === 0) paint(); }
  if (q.get('bench')) {
    // Straight to the visible canvas, as the game does; `busy` is the page's own work, `frame` the whole thing.
    canvas.width = work.width;
    canvas.height = work.height;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const busy: number[] = [];
    const frame: number[] = [];
    const full: number[] = [];
    let was = performance.now();
    for (let i = 0; i < num('frames', 400); i++) {
      await new Promise(requestAnimationFrame);
      const a = performance.now();
      frame.push(a - was);
      was = a;
      demo.update(DT);
      demo.update(DT);
      const b = performance.now();
      demo.render(ctx, 1);
      busy.push(performance.now() - b);
      // Nothing's finished until something is read back.
      if (q.get('sync')) { ctx.getImageData(0, 0, 1, 1); full.push(performance.now() - b); }
    }
    const stat = (v: number[]) => { const o = v.slice(v.length >> 3).sort((x, y) => x - y); return [0.5, 0.95, 0.99].map((f) => +o[Math.floor(o.length * f)].toFixed(2)); };
    const g = document.createElement('canvas').getContext('webgl2')!;
    const e = g.getExtension('WEBGL_debug_renderer_info');
    w.info = { full: full.length ? stat(full) : null, busy: stat(busy), frame: stat(frame), gpu: e && g.getParameter(e.UNMASKED_RENDERER_WEBGL) };
    w.done = true;
    return;
  }
  for (let i = 0; i < n; i++) {
    paint();
    ctx.drawImage(work, cx * k, cy * k, cw * k, ch * k, (i % cols) * cw * k, Math.floor(i / cols) * ch * k, cw * k, ch * k);
    for (let s = 0; s < num('step', 0.05); s += DT) { demo.update(DT); if (Math.round(s / DT) % 2) paint(); }
  }
  w.info ??= demo.sim.players.map((p) => ({ x: p.x.toFixed(2), z: p.z.toFixed(2) }));
  w.done = true;
}
w.shot = () => canvas.toDataURL('image/png');
void main().catch((e) => { w.info = String(e?.stack ?? e); w.done = true; });
