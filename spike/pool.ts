// BAR-002: the pool players, close up, at each thing they do.
// /spike/pool.html?t=20,24.5 for given times, or ?states=chalking,down for the first few of each (each=n).
import { Camera } from '../src/engine/camera';
import { figuresReady, setLevel, setRealistic } from '../src/render/figure';
import { Clubhouse } from '../src/render/clubhouse';
import type { PoolGame } from '../src/render/pool';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => Number(q.get(k) ?? d);
const canvas = document.getElementById('c') as HTMLCanvasElement;

async function main(): Promise<void> {
  setRealistic(!q.get('old'));
  while (!q.get('old') && !figuresReady()) await new Promise((r) => setTimeout(r, 20));
  setLevel(num('level', 0));
  const cam = new Camera();
  cam.fit(1280, 720, { top: 78, bottom: 14, side: 40 });
  const club = new Clubhouse(cam);
  const pool = (club as unknown as { pool: PoolGame }).pool;
  const k = num('k', 4);
  let [cx, cy, cw, ch] = (q.get('crop') ?? '80,250,270,230').split(',').map(Number);
  const cols = num('cols', 3);
  const each = num('each', 1);
  const wants: { label: string; ready: (t: number) => boolean }[] = [];
  for (const t of (q.get('t') ?? '').split(',').filter(Boolean).map(Number)) wants.push({ label: `${t}s`, ready: (now) => now >= t });
  for (const s of (q.get('states') ?? '').split(',').filter(Boolean)) {
    for (let i = 0; i < each; i++) {
      let since = -1;
      let left = false;
      // `mid` seconds into it, and not the same one twice.
      wants.push({ label: s, ready: (now) => {
        const on = s === 'sip' ? pool.players.some((p) => p.sip > 0.9) : s === 'toBar' || s === 'back' ? pool.players.some((p) => p.errand === s && p.dist > 2) : pool.state === s;
        if (!on) { left = true; since = -1; return false; }
        if (i && !left) return false;
        if (since < 0) since = now;
        return now - since >= num('mid', 0.7);
      } });
    }
  }
  canvas.width = cw * k * cols;
  canvas.height = ch * k * Math.ceil(wants.length / cols);
  const ctx = canvas.getContext('2d')!;
  const work = document.createElement('canvas');
  work.width = 1280 * k;
  work.height = 720 * k;
  const c2 = work.getContext('2d')!;
  c2.setTransform(k, 0, 0, k, 0, 0);
  let now = 0;
  const DT = 1 / 60;
  wants.forEach((w, i) => {
    for (; !w.ready(now) && now < 3000; now += DT) club.update(DT);
    // The crowd's drawn in turns: give everyone theirs.
    for (let j = 0; j < 4; j++, now += DT) { club.update(DT); c2.fillStyle = '#0b0f1a'; c2.fillRect(0, 0, 1280, 720); club.draw(c2); }
    // Follow someone: at=on is whoever's at the table, at=off the other one.
    const f = q.get('at');
    const [sx, sy] = [cx, cy];
    if (f) {
      const p = f === 'off' || w.label === 'sip' ? pool.players[1 - pool.turn] : w.label === 'toBar' || w.label === 'back' ? pool.players.find((o) => o.errand === w.label)! : pool.shooter;
      const c = cam.project(p.x, 0.9, p.z);
      [cx, cy] = [c.x - cw / 2, c.y - ch / 2];
    }
    const [x, y] = [(i % cols) * cw * k, Math.floor(i / cols) * ch * k];
    ctx.drawImage(work, cx * k, cy * k, cw * k, ch * k, x, y, cw * k, ch * k);
    [cx, cy] = [sx, sy];
    ctx.fillStyle = '#fff';
    ctx.font = '22px sans-serif';
    ctx.fillText(`${w.label} (${now.toFixed(1)}s)`, x + 10, y + 26);
  });
  document.title = 'done';
}
void main().catch((e) => { document.body.textContent = String(e?.stack ?? e); });
