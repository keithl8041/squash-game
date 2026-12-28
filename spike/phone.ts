// ART-011: times a computer match on this device at each quality level, about a minute in all.
import { DemoMatch } from '../src/scenes/demo';
import { Camera } from '../src/engine/camera';
import { figuresReady, setLevel, setRealistic } from '../src/render/figure';

const el = (id: string) => document.getElementById(id)!;
const canvas = el('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: false })!;
const secs = Number(new URLSearchParams(location.search).get('secs') ?? 5);
// Name, level (3 is classic), pixels per css pixel, and whether anything's drawn at all.
const KINDS: [string, number, number, boolean][] = [
  ['nothing', 3, 2, false], ['classic', 3, 2, true], ['flat crowd', 2, 2, true], ['light', 1, 2, true], ['light, softer', 1, 1.5, true], ['full', 0, 2, true],
];
const frame = () => new Promise<number>(requestAnimationFrame);

async function main(): Promise<void> {
  setRealistic(true);
  const t0 = performance.now();
  while (!figuresReady()) await frame();
  const built = performance.now() - t0;
  while (window.innerHeight > window.innerWidth) { el('s').textContent = 'Turn the phone sideways'; await frame(); }
  const got = KINDS.map(() => [] as number[]);
  // There and back, so a phone that's warming up doesn't mark down whichever came last.
  const order = [...KINDS.keys(), ...[...KINDS.keys()].reverse()];
  for (const [n, k] of order.entries()) {
    const [name, level, want, draws] = KINDS[k];
    setLevel(level);
    const dpr = Math.min(window.devicePixelRatio || 1, want);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;
    const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 720) * dpr;
    const cam = new Camera();
    cam.fit(1280, 720, { top: 78, bottom: 14, side: 40 });
    const demo = new (DemoMatch as unknown as new (...a: unknown[]) => { update(dt: number): void; render(c: CanvasRenderingContext2D, a: number): void })(cam, 7);
    el('s').textContent = `${n + 1} of ${order.length}: ${name}`;
    const start = performance.now();
    let was = start;
    let owed = 0;
    while (was - start < secs * 1000) {
      const now = await frame();
      const ms = now - was;
      was = now;
      // The first second and a half is loading and settling.
      if (now - start > Math.min(1500, secs * 300)) got[k].push(ms);
      for (owed = Math.min(owed + ms, 50); owed > 1000 / 120; owed -= 1000 / 120) demo.update(1 / 120);
      if (draws) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#0b0f1a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(scale, 0, 0, scale, (canvas.width - 1280 * scale) / 2, (canvas.height - 720 * scale) / 2);
        demo.render(ctx, 1);
      }
    }
  }
  const rows = KINDS.map(([name], k) => {
    const v = got[k].sort((a, b) => a - b);
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    return `<tr><td>${name}<td>${Math.round(1000 / mean)} fps<td>${Math.round(v[Math.floor(v.length * 0.95)])} ms</tr>`;
  });
  el('t').innerHTML = `<b>Done. Send a screenshot of this.</b><table><tr><th>Graphics<th>Speed<th>Slowest</tr>${rows.join('')}</table>${window.innerWidth} × ${window.innerHeight} at ${window.devicePixelRatio.toFixed(2)}, ready in ${(built / 1000).toFixed(1)} s`;
  el('t').style.display = 'block';
  Object.assign(window, { done: true, info: el('t').innerText });
}
main().catch((e) => { el('s').textContent = String(e); Object.assign(window, { done: true, info: String(e?.stack ?? e) }); });
