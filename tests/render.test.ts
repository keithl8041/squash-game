// Renders the game to PNG files in renders/ (git-ignored), for reviewing
// animation without a browser. Skipped unless RENDER is set:
//   RENDER=1 npx vitest run tests/render.test.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import type { Camera } from '../src/engine/camera';
import { drawRig, SWING_TIMELINE, type RigInput } from '../src/render/rig';
import type { ShotAnim } from '../src/game/player';
import { SERVES, RALLY_SHOTS, type ShotKind } from '../src/game/shots';
import { asCtx, RasterContext } from './tools/raster';
import { CLIPS, backhandPose, clipPose, type Clip } from '../src/render/clips';
import { mirrorPose } from '../src/render/rig';

const RENDER = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.RENDER;
const OUT = 'renders';

type View = 'behind' | 'side' | 'top';

/** An orthographic stand-in for the game camera, centred on (cx, cy) at `ppm` pixels per metre. */
function orthoCam(view: View, cx: number, cy: number, ppm: number): Camera {
  return {
    project(x: number, y: number, z: number) {
      if (view === 'behind') return { x: cx + x * ppm, y: cy - y * ppm, scale: ppm, depth: 100 - z };
      if (view === 'side') return { x: cx + z * ppm, y: cy - y * ppm, scale: ppm, depth: 100 + x };
      return { x: cx + x * ppm, y: cy + z * ppm, scale: ppm, depth: 100 - y };
    },
  } as unknown as Camera;
}

/** The moments of a shot worth looking at: end of preparation, through contact, to the end of the follow-through. */
const MOMENTS: { label: string; anim: (kind: ShotKind, side: 1 | -1) => ShotAnim }[] = [
  { label: 'prep', anim: (kind, side) => ({ kind, side, phase: 'prep', t: 0.3, contactY: 1 }) },
  { label: 'swing', anim: (kind, side) => ({ kind, side, phase: 'swing', t: SWING_TIMELINE.contact * 0.5, contactY: 0.9 }) },
  { label: 'contact', anim: (kind, side) => ({ kind, side, phase: 'swing', t: SWING_TIMELINE.contact, contactY: 0.9 }) },
  { label: 'follow', anim: (kind, side) => ({ kind, side, phase: 'swing', t: SWING_TIMELINE.follow * 0.6, contactY: 0.9 }) },
  { label: 'end', anim: (kind, side) => ({ kind, side, phase: 'swing', t: SWING_TIMELINE.follow, contactY: 0.9 }) },
];

const ROWS: { kind: ShotKind; side: 1 | -1; lefty?: boolean }[] = [
  ...RALLY_SHOTS.map((kind) => ({ kind, side: 1 as const })),
  { kind: 'drive', side: -1 },
  { kind: 'drop', side: -1 },
  { kind: 'drive', side: 1, lefty: true },
  ...SERVES.map((kind) => ({ kind, side: 1 as const })),
];

function save(name: string, r: RasterContext): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.png`, r.png());
}

/** One player per cell: rows of shots, columns of moments. */
function sheet(view: View, rows = ROWS): RasterContext {
  const cw = 170;
  const ch = view === 'top' ? 170 : 210;
  const r = new RasterContext(cw * MOMENTS.length, ch * rows.length, '#1b2236');
  const ctx = asCtx(r);
  rows.forEach((row, j) => {
    MOMENTS.forEach((m, i) => {
      // Floor line and a body-height guide.
      ctx.fillStyle = (i + j) % 2 ? '#202a42' : '#1d263c';
      ctx.fillRect(i * cw, j * ch, cw, ch);
      const cx = i * cw + cw / 2;
      const cy = view === 'top' ? j * ch + ch / 2 : j * ch + ch - 18;
      if (view !== 'top') {
        ctx.fillStyle = '#556079';
        ctx.fillRect(i * cw + 8, cy, cw - 16, 2);
      }
      const inp: RigInput = { x: 0, z: 0, facing: 0, speed: 0, runPhase: 0, anim: m.anim(row.kind, row.side), lefty: row.lefty };
      drawRig(ctx, orthoCam(view, cx, cy, 90), inp, { shirt: '#3d8bff' });
    });
  });
  return r;
}

/** A clip strip: the stroke at these times (s from contact), behind and side views stacked. */
const CLIP_TIMES = [-0.45, -0.25, -0.15, -0.07, -0.03, 0, 0.03, 0.08, 0.17, 0.3];

function clipSheet(clips: [string, Clip][], backhand = false): RasterContext {
  const cw = 130;
  const ch = 190;
  const views: View[] = ['behind', 'side', 'top'];
  const r = new RasterContext(cw * CLIP_TIMES.length, ch * views.length * clips.length, '#1b2236');
  const ctx = asCtx(r);
  clips.forEach(([, clip], c) => {
    views.forEach((view, v) => {
      const row = c * views.length + v;
      CLIP_TIMES.forEach((t, i) => {
        ctx.fillStyle = (i + row) % 2 ? '#202a42' : '#1d263c';
        ctx.fillRect(i * cw, row * ch, cw, ch);
        if (t === 0) {
          ctx.fillStyle = 'rgba(255,210,58,0.18)';
          ctx.fillRect(i * cw, row * ch, cw, ch);
        }
        const cx = i * cw + cw / 2;
        const cy = view === 'top' ? row * ch + ch / 2 : row * ch + ch - 16;
        const pose = backhand ? backhandPose(mirrorPose(clipPose(clip, t)), t, clip.top) : clipPose(clip, t);
        const inp: RigInput = { x: 0, z: 0, facing: 0, speed: 0, runPhase: 0, anim: null, pose };
        drawRig(ctx, orthoCam(view, cx, cy, 75), inp, { shirt: '#3d8bff' });
      });
    });
  });
  return r;
}

describe.skipIf(!RENDER)('render', () => {
  it('stroke clips: each clip through time, from behind, the side and above', () => {
    for (const [name, clip] of Object.entries(CLIPS)) save(`clip-${name}`, clipSheet([[name, clip]]));
    save('clip-drive-backhand', clipSheet([['drive', CLIPS.drive]], true));
    save('clip-drop-backhand', clipSheet([['drop', CLIPS.drop]], true));
  });

  it('pose sheets: every shot, from behind, the side and above', () => {
    for (const view of ['behind', 'side', 'top'] as View[]) save(`poses-${view}`, sheet(view));
  });
});
