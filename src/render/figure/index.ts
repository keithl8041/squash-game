import type { Camera } from '../../engine/camera';
import { clamp, lerp } from '../../engine/math';
import { MEMBERS } from '../looks';
import { RACQUETS } from '../racquet';
import { skeletonFor, type RigColors, type RigInput, type Skeleton } from '../rig';
import { PIECES } from './anatomy';
import { boneMatrices } from './bones';
import type { V3 } from './field';
import { pack, type Packed } from './pack';
import { FigureRenderer, type Figure } from './renderer';

let renderer: FigureRenderer | null = null;
let tried = false;

/** Start modelling the bodies in the background. Until they're ready (or without WebGL) people are drawn flat, as before. */
export function prepareFigures(): void {
  if (tried || typeof document === 'undefined') return;
  tried = true;
  try {
    const r = new FigureRenderer();
    renderer = r;
    // Safari copies from a WebGL canvas far faster when it's part of the page.
    Object.assign(r.canvas.style, { position: 'absolute', left: '-9999px', top: '0', pointerEvents: 'none' });
    r.canvas.setAttribute('aria-hidden', 'true');
    document.body?.appendChild(r.canvas);
    r.canvas.addEventListener('webglcontextrestored', () => {
      r.canvas.remove();
      renderer = null;
      tried = false;
      prepareFigures();
    });
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<Packed>) => {
      r.add(e.data);
      if (r.ready) w.terminate();
    };
    // Workers blocked: model a piece at a time here instead.
    w.onerror = () => {
      w.terminate();
      const todo = [...PIECES];
      const next = () => {
        const p = todo.shift();
        if (!p) return;
        r.add(pack(p));
        setTimeout(next, 30);
      };
      next();
    };
    w.postMessage([...PIECES]);
  } catch (e) {
    console.warn("3D players are off:", e);
    renderer = null;
  }
}

export const figuresReady = () => renderer !== null && renderer.ready;
export const figureRenderer = () => renderer;

/** The world points a posed body reaches. */
function reachOf(sk: Skeleton, W: (v: V3) => V3): V3[] {
  const tip = [0, 1, 2].map((i) => sk.handR[i] + sk.racketDir[i] * 0.6) as V3;
  const crown: V3 = [sk.head[0], sk.head[1] + 0.14, sk.head[2]];
  return [crown, sk.head, sk.chest, sk.pelvis, sk.kneeL, sk.kneeR, sk.toeL, sk.toeR, sk.heelL, sk.heelR, sk.elbowL, sk.elbowR, sk.handL, sk.handR, sk.shL, sk.shR, tip].map(W);
}

/** A body in this pose and kit, ready to draw. */
export function figureFor(inp: RigInput, colors: RigColors, sway: V3 = [0, 0, 0], sk = skeletonFor(inp)): Figure {
  const [c, s] = [Math.cos(inp.facing), Math.sin(inp.facing)];
  const hop = inp.hop ?? 0;
  const W = (v: V3): V3 => [inp.x + c * v[0] - s * v[2], v[1] + hop, inp.z + s * v[0] + c * v[2]];
  const look = colors.look ?? MEMBERS[0];
  const racquet = colors.racquet ?? RACQUETS[0];
  const act = inp.act;
  const held = act && (act.kind === 'drink' || act.kind === 'towel') && act.t > 0.3 && act.t < 2.2 ? (act.kind === 'drink' ? 'bottle' : 'towel') : null;
  // A bottle is upright, then tipped up to the mouth.
  const tip = clamp((sk.handL[1] - 1.1) / 0.4, 0, 1);
  const up: V3 = held === 'bottle' ? [0, lerp(1, -0.45, tip), lerp(0, 0.9, tip)] : [0, 1, 0];
  return {
    bones: boneMatrices(sk, { x: inp.x, z: inp.z, facing: inp.facing, hop, lefty: !!inp.lefty }, look.build, held ? { up } : null),
    reach: reachOf(sk, W),
    x: inp.x, z: inp.z, look, racquet, held, sway,
    shirt: colors.shirt,
    shorts: colors.shorts ?? '#23262f',
    shoes: colors.shoes ?? (racquet.accent === '#ffffff' ? racquet.frame : racquet.accent),
  };
}

export function drawFigure(ctx: CanvasRenderingContext2D, cam: Camera, f: Figure): void {
  renderer!.draw(ctx, cam, f);
}
export function drawFigureShadow(ctx: CanvasRenderingContext2D, cam: Camera, f: Figure): void {
  renderer!.drawShadow(ctx, cam, f);
}
