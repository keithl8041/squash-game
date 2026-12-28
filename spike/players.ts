// ART-011 test bench: players drawn each way, for pictures and timings.
// Open /spike/players.html?view=turn (or court, faces, strokes, hair) with `npm run dev`.
import { Camera } from '../src/engine/camera';
import { drawFigure, drawFigureShadow, figureFor, figureRenderer, figuresReady, prepareFigures } from '../src/render/figure';
import { MEMBERS, type Look } from '../src/render/looks';
import { RACQUETS } from '../src/render/racquet';
import { drawRig, type RigInput } from '../src/render/rig';
import { drawCourt } from '../src/render/courtRenderer';

const q = new URLSearchParams(location.search);
const view = q.get('view') ?? 'turn';
const canvas = document.getElementById('c') as HTMLCanvasElement;
const w = window as unknown as { done?: boolean; shot: () => string; info: unknown };

/** A camera close to someone, at the height the game's looks down from. */
export function closeCam(cx: number, cy: number, ppm: number, pitch = 0.3): Camera {
  const [s, c] = [Math.sin(pitch), Math.cos(pitch)];
  return { project: (x: number, y: number, z: number) => {
    const depth = 7 - z * c - (y - 0.9) * s;
    const k = (ppm * 7) / depth;
    return { x: cx + x * k, y: cy - ((y - 0.9) * c - z * s) * k, scale: k, depth };
  } } as unknown as Camera;
}
const STAND = { crouch: 0.02, lean: 0.03, torsoYaw: 0, footL: [-0.13, 0, 0] as [number, number, number], footR: [0.13, 0, 0] as [number, number, number], hand: [0.3, 0.95, -0.1] as [number, number, number], aim: [0.3, 0.4, -0.3] as [number, number, number], face: [1, 0, 0] as [number, number, number], free: [-0.27, 0.86, -0.05] as [number, number, number], tuck: 1 };
export const still = (o: Partial<RigInput> = {}): RigInput => ({ x: 0, z: 0, facing: 0, speed: 0, runPhase: 0, anim: null, ...o });

async function main(): Promise<void> {
  prepareFigures();
  const t0 = performance.now();
  while (!figuresReady()) await new Promise((r) => setTimeout(r, 20));
  const built = performance.now() - t0;
  const W = Number(q.get('w') ?? 1600);
  const H = Number(q.get('h') ?? 900);
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = view === 'court' ? '#111' : '#c9ccd0';
  ctx.fillRect(0, 0, W, H);
  const one = (inp: RigInput, look: Look, cam: Camera, shirt = '#3d8bff', i = 0) => {
    const f = figureFor(inp, { shirt, look, racquet: RACQUETS[i % RACQUETS.length] });
    drawFigureShadow(ctx, cam, f);
    drawFigure(ctx, cam, f);
  };
  const look = MEMBERS[Number(q.get('look') ?? 5)];
  if (view === 'turn') {
    for (let i = 0; i < 6; i++) one(still({ facing: (i * Math.PI) / 3 }), MEMBERS[(5 + i * Number(q.get('mix') ?? 0)) % 8], closeCam(150 + i * 260, 470, 380), i % 2 ? '#ff9a3d' : '#3d8bff', i);
  } else if (view === 'faces') {
    MEMBERS.forEach((l, i) => one(still({ pose: STAND, facing: Math.PI + [0.5, -0.5, 0.15, 1.2][i % 4] }), l, closeCam(200 + (i % 4) * 400, 1030 + Math.floor(i / 4) * 450, 1000, 0.1), '#3d8bff', i));
  } else if (view === 'strokes') {
    const kinds = ['drive', 'drop', 'lob', 'boast', 'kill'] as const;
    [[-1, 0.3], [0, 0.0], [1, 0.12]].forEach(([k, t], row) => kinds.forEach((kind, i) => {
      const anim = { kind, side: (i % 2 ? -1 : 1) as 1 | -1, phase: k < 0 ? 'prep' : 'swing', t: k < 0 ? t : 0.06 + t, contactY: 0.8 } as RigInput['anim'];
      one(still({ anim, facing: Number(q.get('face') ?? 0) }), MEMBERS[(i + 1) % 8], closeCam(170 + i * 315, 170 + row * 295, 150), row % 2 ? '#ff9a3d' : '#3d8bff', i);
    }));
  } else if (view === 'court') {
    const cam = new Camera();
    const k = W / 1280;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    cam.fit(1280, 720, { top: 78, bottom: 14, side: 40 });
    drawCourt(ctx, cam, { tColor: null, time: 0 });
    const people: [RigInput, Look, string][] = [
      [still({ x: 1.7, z: 3, speed: 4, vx: 2, vz: -3.4, facing: 0.5, runPhase: 0.4 }), MEMBERS[1], '#ff9a3d'],
      [still({ x: 4.6, z: 5.2, anim: { kind: 'drive', side: 1, phase: 'prep', t: 0.3, contactY: 0.8 } }), MEMBERS[5], '#3d8bff'],
      [still({ x: 2.2, z: 8.4 }), MEMBERS[3], '#ff9a3d'],
    ];
    people.forEach(([inp, l, s], i) => {
      if (q.get('old')) drawRig(ctx, cam, inp, { shirt: s, look: l, racquet: RACQUETS[i] });
      else one(inp, l, cam, s, i);
    });
  }
  w.info = { built, ...figureRenderer()!.size };
  w.done = true;
}
w.shot = () => canvas.toDataURL('image/png');
void main().catch((e) => { w.info = String(e?.stack ?? e); w.done = true; });
