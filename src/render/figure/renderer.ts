import type { Camera } from '../../engine/camera';
import { eyesOf, faceOf, type Face, type Look } from '../looks';
import type { Racquet } from '../racquet';
import { BONES, HAIRLINE, type Piece } from './anatomy';
import type { V3 } from './field';
import { JOBS, STRIDE, type Packed } from './pack';
import { BODY_FS, BODY_FS_LITE, BODY_VS, COURT_FS, COURT_VS, DEPTH_FS, DEPTH_VS, FLOOR_FS, FLOOR_VS } from './shaders';

const shapeOf = ({ look: { build: b }, crowd }: Figure): [number, number, number, number] => [b.belly ?? 0, b.bust ?? 0, b.jowl ?? 0, crowd ? 1 : 0];

/** Who to draw, already posed. */
export interface Figure {
  bones: Float32Array;
  /** World points it reaches, to frame it. */
  reach: V3[];
  x: number;
  z: number;
  look: Look;
  shirt: string;
  /** Stripes, cuffs and sock bands, if not the shirt's own colour. */
  trim?: string;
  shorts: string;
  shoes: string;
  racquet: Racquet;
  held: 'bottle' | 'towel' | null;
  /** Where loose cloth and hair trail to (m). */
  sway: V3;
  /** Mouth open and eyes shut, 0..1. */
  mouth: number;
  blink: number;
  /** In the crowd: a rough body in street clothes (`shorts` is the trousers), no racquet, no shadows, and dimmer light. */
  crowd?: { sleeves: boolean; upper: boolean };
}

/** A piece of the hidden canvas (device px), and the box of the picture it goes in. */
export interface Cell { x: number; y: number; w: number; h: number; box: { x: number; y: number; w: number; h: number }; metre: number }
export interface Drawn { of: number; body: Cell; shadow: Cell | null; reflection: Cell | null }

const SHADOW = 1024;
/** Half the width of the patch of floor a shadow's drawn on (m). */
const SHADOW_R = 1.45;
/** Half the width of the light's view, and how deep it is (m). */
const LIGHT_R = 1.5;
const LIGHT_DEEP = 6;
/** Toward the light: overhead, a little to the left and on our side. */
const TO_LIGHT: V3 = (() => {
  const v: V3 = [-0.36, 1, 0.3];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();
const MARGIN = 0.17;

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program { p: WebGLProgram; u: Uniforms }

const rgb = (c: string): V3 => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as V3;
const mul = (a: Float32Array, k: number[]) => a.set(k);

/**
 * Draws people in real 3D on a hidden WebGL canvas, seen by the game's own
 * camera, and copies them into the 2D picture. So they sort with everything
 * else, fade, and appear anywhere a flat figure did.
 */
export class FigureRenderer {
  readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly body: Program;
  private readonly lite: Program;
  private readonly noise: WebGLTexture;
  private readonly depth: Program;
  private readonly floor: Program;
  private readonly court: Program;
  private readonly painted = new WeakMap<Camera, { key: string; canvas: HTMLCanvasElement }>();
  private readonly pieces = new Map<string, { vao: WebGLVertexArrayObject; count: number; type: number }>();
  private readonly shadowTex: WebGLTexture;
  private readonly shadowFb: WebGLFramebuffer;
  private readonly quad: WebGLVertexArrayObject;
  private readonly light = new Float32Array(16);
  private readonly view = new Float32Array(16);
  private eye: V3 = [0, 0.5, 1];
  /** How far a metre nearer the camera is, in depth (of clip space). */
  private nearer = 0;
  /** Counts each time the canvas is drawn afresh. */
  private drawn = 0;
  /** Rough models and simple shading for everyone, and no reflections. */
  lean = false;
  /** The most canvas needed lately, and for how many drawings. */
  private peak = { w: 0, h: 0, n: 0 };
  lost = false;

  constructor() {
    const gl = this.canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('No WebGL');
    this.gl = gl;
    this.canvas.width = this.canvas.height = 512;
    this.canvas.addEventListener('webglcontextlost', () => { this.lost = true; });
    this.body = this.program(BODY_VS, BODY_FS);
    this.lite = this.program(BODY_VS, BODY_FS_LITE);
    this.depth = this.program(DEPTH_VS, DEPTH_FS);
    this.floor = this.program(FLOOR_VS, FLOOR_FS);
    this.court = this.program(COURT_VS, COURT_FS);
    this.shadowTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    this.shadowFb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Random numbers; green is red from 37 across and 17 down, so one look gives two layers.
    const [N, r] = [256, new Uint8Array(65536)];
    let seed = 1;
    for (let i = 0; i < r.length; i++) r[i] = (seed = (seed * 48271) % 2147483647) >>> 12;
    const px = new Uint8Array(65536 * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      px[(y * N + x) * 4] = r[y * N + x];
      px[(y * N + x) * 4 + 1] = r[((y + N - 17) % N) * N + ((x + N - 37) % N)];
    }
    this.noise = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.noise);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    this.quad = gl.createVertexArray()!;
    gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  private program(vs: string, fs: string): Program {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const u: Uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(p, i)!.name.replace('[0]', '');
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }

  add(k: Packed): void {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, k.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, k.index, gl.STATIC_DRAW);
    for (let i = 0; i < 6; i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
    gl.vertexAttribPointer(1, 4, gl.SHORT, true, STRIDE, 12);
    gl.vertexAttribPointer(2, 3, gl.BYTE, true, STRIDE, 20);
    gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, STRIDE, 24);
    gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, STRIDE, 28);
    gl.vertexAttribIPointer(5, 4, gl.UNSIGNED_BYTE, STRIDE, 32);
    gl.bindVertexArray(null);
    this.pieces.set(k.far ? `${k.piece}-far` : k.piece, { vao, count: k.index.length, type: k.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT });
  }

  get ready(): boolean {
    return !this.lost && this.pieces.size === JOBS.length;
  }

  private wearing(f: Figure): Piece[] {
    const { look } = f;
    // Big hair goes flat under a hat.
    const hair = look.santa && (look.style === 'curly' || look.style === 'afro') ? 'crop' : look.style;
    const on: Piece[] = ['base', 'shirt', 'shorts', hair];
    if (!f.crowd) on.push('racquet');
    if (look.skirt) on.push('skirt');
    if (look.beard) on.push('beard');
    if (look.glasses) on.push('glasses');
    if (look.headband && !look.santa) on.push('headband');
    if (look.santa) on.push('santa');
    if (f.held) on.push(f.held);
    return on;
  }

  private setFace(u: Record<string, WebGLUniformLocation | null>, f: Face): void {
    this.gl.uniform4f(u.uFaceA, f.jaw, f.chin, f.nose, f.nostrils);
    this.gl.uniform4f(u.uFaceB, f.lips, f.cheeks, f.brow, f.age);
  }

  private drawPieces(names: Piece[], far = false): void {
    const gl = this.gl;
    for (const n of names) {
      const g = this.pieces.get(far ? `${n}-far` : n);
      if (!g?.count) continue;
      gl.bindVertexArray(g.vao);
      gl.drawElements(gl.TRIANGLES, g.count, g.type, 0);
    }
  }

  /** Seen from the light, for the shade a body casts on itself and the floor. */
  private castShadow(f: Figure): void {
    const gl = this.gl;
    const w = TO_LIGHT;
    const rl = Math.hypot(w[2], w[0]);
    const r: V3 = [w[2] / rl, 0, -w[0] / rl];
    const u: V3 = [w[1] * r[2] - w[2] * r[1], w[2] * r[0] - w[0] * r[2], w[0] * r[1] - w[1] * r[0]];
    const c: V3 = [f.x, 0.75, f.z];
    const row = (a: V3, k: number) => [a[0] * k, a[1] * k, a[2] * k, -k * (a[0] * c[0] + a[1] * c[1] + a[2] * c[2])];
    const [a, b, d] = [row(r, 1 / LIGHT_R), row(u, 1 / LIGHT_R), row([-w[0], -w[1], -w[2]], 2 / LIGHT_DEEP)];
    mul(this.light, [a[0], b[0], d[0], 0, a[1], b[1], d[1], 0, a[2], b[2], d[2], 0, a[3], b[3], d[3], 1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.depth.p);
    gl.uniformMatrix4fv(this.depth.u.uView, false, this.light);
    gl.uniform4fv(this.depth.u.uBones, f.bones);
    gl.uniform3fv(this.depth.u.uSway, f.sway);
    gl.uniform4fv(this.depth.u.uShape, shapeOf(f));
    this.setFace(this.depth.u, faceOf(f.look));
    this.drawPieces(this.wearing(f), true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Aim at a box on the screen (px), `k` device pixels to a screen pixel. Works
   * for any straight-line camera, by looking at where it puts four points.
   */
  private aim(cam: Camera, at: V3, box: { x: number; y: number; w: number; h: number }, range = 2.5): void {
    const h = (v: V3) => {
      const p = cam.project(v[0], v[1], v[2]);
      return { x: p.x / p.scale, y: p.y / p.scale, w: 1 / p.scale, d: p.depth };
    };
    const o = h(at);
    const step = [h([at[0] + 1, at[1], at[2]]), h([at[0], at[1] + 1, at[2]]), h([at[0], at[1], at[2] + 1])];
    const row = (k: 'x' | 'y' | 'w' | 'd') => {
      const g = step.map((s) => s[k] - o[k]);
      return [g[0], g[1], g[2], o[k] - g[0] * at[0] - g[1] * at[1] - g[2] * at[2]];
    };
    const [X, Y, W, D] = [row('x'), row('y'), row('w'), row('d')];
    const flat = Math.abs(W[0]) + Math.abs(W[1]) + Math.abs(W[2]) < 1e-9;
    const [near, far] = [Math.max(0.5, o.d - range), o.d + range];
    const m = this.view;
    this.nearer = flat ? 2 / (far - near) : (2 * far * near) / ((far - near) * o.d * o.d);
    for (let i = 0; i < 4; i++) {
      const one = i === 3 ? 1 : 0;
      m[i * 4] = (2 * (X[i] - box.x * W[i])) / box.w - W[i];
      m[i * 4 + 1] = W[i] - (2 * (Y[i] - box.y * W[i])) / box.h;
      // Depth from near to far; with perspective, w is depth over the focal length.
      if (flat) m[i * 4 + 2] = ((2 * D[i] - one * (near + far)) / (far - near)) * o.w;
      else m[i * 4 + 2] = (((far + near) * D[i] - one * 2 * far * near) / (far - near)) * (o.w / o.d);
      m[i * 4 + 3] = W[i];
    }
    // Toward the camera: the way that changes neither x nor y on screen.
    const gx = [0, 1, 2].map((i) => X[i] - (o.x / o.w) * W[i]);
    const gy = [0, 1, 2].map((i) => Y[i] - (o.y / o.w) * W[i]);
    const v: V3 = [gx[1] * gy[2] - gx[2] * gy[1], gx[2] * gy[0] - gx[0] * gy[2], gx[0] * gy[1] - gx[1] * gy[0]];
    const l = Math.hypot(...v) || 1;
    const sign = v[0] * D[0] + v[1] * D[1] + v[2] * D[2] > 0 ? -1 : 1;
    this.eye = [(sign * v[0]) / l, (sign * v[1]) / l, (sign * v[2]) / l];
  }

  /** A clean canvas at least this big. */
  private open(w: number, h: number): void {
    const gl = this.gl;
    this.drawn++;
    // Copying out of it costs by its whole size, not just the part copied: keep it no bigger than it need be.
    const [W, H] = [Math.ceil(w / 128) * 128, Math.ceil(h / 128) * 128];
    const { canvas, peak } = this;
    peak.w = Math.max(peak.w, W);
    peak.h = Math.max(peak.h, H);
    if (canvas.width < W || canvas.height < H) {
      canvas.width = Math.max(canvas.width, W);
      canvas.height = Math.max(canvas.height, H);
    } else if (++peak.n > 120) {
      if (peak.w * peak.h < canvas.width * canvas.height * 0.7) [canvas.width, canvas.height] = [peak.w, peak.h];
      this.peak = { w: 0, h: 0, n: 0 };
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /** Draw into this part of the canvas, counted from the top left as drawImage does. */
  private into(c: Cell): void {
    this.gl.viewport(c.x, this.canvas.height - c.y - c.h, c.w, c.h);
  }

  /** Where these points land on the screen, and a cell to draw them in. */
  private frame(ctx: CanvasRenderingContext2D, cam: Camera, points: V3[], margin: number, detail = 1): Cell {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    let scale = 0;
    for (const v of points) {
      const p = cam.project(v[0], v[1], v[2]);
      const m = margin * p.scale;
      x0 = Math.min(x0, p.x - m);
      y0 = Math.min(y0, p.y - m);
      x1 = Math.max(x1, p.x + m);
      y1 = Math.max(y1, p.y + m);
      scale = Math.max(scale, p.scale);
    }
    const t = ctx.getTransform();
    const dpr = Math.hypot(t.a, t.b) || 1;
    // Never beyond what the canvas can hold (a close-up on a big screen).
    const k = Math.min(dpr * detail, 1600 / Math.max(x1 - x0, y1 - y0));
    const w = Math.ceil((x1 - x0) * k);
    const h = Math.ceil((y1 - y0) * k);
    return { x: 0, y: 0, w, h, box: { x: x0, y: y0, w: w / k, h: h / k }, metre: scale * k };
  }

  /**
   * Draw everybody at once, each with a shadow and a reflection, side by side
   * on the hidden canvas. Copying out of it is the slow part, and is quickest
   * when all the drawing's been done first.
   */
  render(ctx: CanvasRenderingContext2D, cam: Camera, figures: readonly Figure[], ground = true): Drawn[] {
    const R = SHADOW_R;
    const out = figures.map((f) => {
      const c: [number, number] = [f.x - TO_LIGHT[0] * 0.7, f.z - TO_LIGHT[2] * 0.7];
      return {
        of: 0,
        body: this.frame(ctx, cam, f.reach, MARGIN, this.lean ? 0.85 : 1),
        shadow: ground ? this.frame(ctx, cam, [[c[0] - R, 0, c[1] - R], [c[0] + R, 0, c[1] - R], [c[0] - R, 0, c[1] + R], [c[0] + R, 0, c[1] + R]], 0, 0.5) : null,
        reflection: ground && !this.lean ? this.frame(ctx, cam, f.reach.map(([x, y, z]) => [x, -y, z]), MARGIN, 0.22) : null,
      };
    });
    // Shelves: tallest first, a couple of pixels apart.
    const cells = out.flatMap((d) => [d.body, d.shadow, d.reflection]).filter((c): c is Cell => c !== null).sort((a, b) => b.h - a.h);
    const area = cells.reduce((a, c) => a + (c.w + 2) * (c.h + 2), 0);
    const wide = Math.max(Math.ceil(Math.sqrt(area * 1.3) / 128) * 128, ...cells.map((c) => c.w + 2));
    let [x, y, shelf] = [0, 0, 0];
    for (const c of cells) {
      if (x + c.w > wide) [x, y, shelf] = [0, y + shelf + 2, 0];
      [c.x, c.y] = [x, y];
      x += c.w + 2;
      shelf = Math.max(shelf, c.h);
    }
    this.open(wide, y + shelf);
    figures.forEach((f, i) => {
      const d = out[i];
      d.of = this.drawn;
      if (!f.crowd) this.castShadow(f);
      if (d.shadow) this.drawShadow(cam, f, d.shadow);
      if (d.reflection) this.drawBody(cam, f, d.reflection, true);
      this.drawBody(cam, f, d.body, false);
    });
    return out;
  }

  /** Is this still on the canvas? */
  holds(d: Drawn): boolean {
    return d.of === this.drawn && !this.lost;
  }

  copy(ctx: CanvasRenderingContext2D, c: Cell): void {
    ctx.drawImage(this.canvas, c.x, c.y, c.w, c.h, c.box.x, c.box.y, c.box.w, c.box.h);
  }

  private drawShadow(cam: Camera, f: Figure, cell: Cell): void {
    const gl = this.gl;
    this.into(cell);
    this.aim(cam, [f.x, 0, f.z], cell.box);
    const { p, u } = this.floor;
    gl.useProgram(p);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.uniformMatrix4fv(u.uView, false, this.view);
    gl.uniformMatrix4fv(u.uLight, false, this.light);
    gl.uniform4f(u.uArea, f.x - TO_LIGHT[0] * 0.7, f.z - TO_LIGHT[2] * 0.7, SHADOW_R, 0);
    gl.uniform1f(u.uDeep, LIGHT_DEEP);
    gl.uniform1i(u.uDepth, 0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private drawBody(cam: Camera, f: Figure, cell: Cell, mirrored: boolean): void {
    const gl = this.gl;
    this.into(cell);
    this.aim(cam, [f.x, 0.9, f.z], cell.box);
    const rough = !!f.crowd || mirrored || this.lean;
    const { p, u } = rough ? this.lite : this.body;
    gl.useProgram(p);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(u.uDepth, 0);
    if (rough) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.noise);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(u.uNoise, 1);
    }
    gl.uniformMatrix4fv(u.uView, false, this.view);
    gl.uniformMatrix4fv(u.uLight, false, this.light);
    gl.uniform4fv(u.uBones, f.bones);
    gl.uniform3fv(u.uSway, f.sway);
    gl.uniform4fv(u.uShape, shapeOf(f));
    gl.uniform3fv(u.uToLight, TO_LIGHT);
    gl.uniform3fv(u.uEye, this.eye);
    gl.uniform1f(u.uPixel, 1 / cell.metre);
    gl.uniform1f(u.uUp, mirrored ? -1 : 1);
    gl.uniform1f(u.uNearer, this.nearer);
    const { look, racquet } = f;
    const bald = look.style === 'bald';
    gl.uniform1f(u.uSkirt, look.skirt ? 1 : 0);
    gl.uniform1f(u.uKit, f.trim ? 1 : 0);
    const face = faceOf(look);
    this.setFace(u, face);
    gl.uniform1f(u.uBrows, face.brow);
    const [nape, side, temples] = HAIRLINE[look.style];
    // A shaved head still shows where it would grow.
    gl.uniform4f(u.uLine, nape, side, temples, bald ? 0.22 : 0.9);
    gl.uniform1f(u.uFade, look.style === 'crop' ? 1 : 0);
    gl.uniform1f(u.uBeard, look.beard ? 0.85 : 0);
    gl.uniform1f(u.uCurl, look.style === 'curly' || look.style === 'afro' ? 1 : 0);
    gl.uniform1f(u.uStubble, look.beard ? 0 : bald || look.style === 'short' || look.style === 'crop' || look.style === 'curly' ? 0.5 : 0);
    for (const [k, v] of [['uSkin', look.skin], ['uHair', bald && !look.beard ? '#4a3a30' : look.hair], ['uEyes', eyesOf(look)], ['uShirt', f.shirt], ['uTrim', f.trim ?? f.shirt], ['uShorts', f.shorts], ['uShoe', f.shoes], ['uBand', look.headband ?? '#ffffff'], ['uFrame', racquet.frame], ['uAccent', racquet.accent], ['uStrings', racquet.strings], ['uGripA', racquet.grip[0]], ['uGripB', racquet.grip[1]]] as const) gl.uniform3fv(u[k], rgb(v));
    gl.uniform1f(u.uMouth, f.mouth);
    gl.uniform1f(u.uBlink, f.blink);
    gl.uniform1i(u.uUpper, f.crowd?.upper ? 1 : 0);
    gl.uniform1i(u.uCrowd, f.crowd ? (f.crowd.sleeves ? 2 : 1) : 0);
    this.drawPieces(this.wearing(f), rough);
    if (f.crowd || mirrored) return void gl.bindVertexArray(null);
    // Strings last: they're see-through.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    this.drawPieces(['strings']);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  /** The empty floor and front wall, painted once for each size of picture and kept. */
  drawCourt(ctx: CanvasRenderingContext2D, cam: Camera, size: V3): void {
    const t = ctx.getTransform();
    const k = Math.min(Math.hypot(t.a, t.b) || 1, 2);
    const [W, H, L] = size;
    const key = [k.toFixed(3), cam.focal.toFixed(2), cam.cx.toFixed(1), cam.cy.toFixed(1)].join();
    let kept = this.painted.get(cam);
    const at = [cam.project(0, H, 0), cam.project(W, H, 0), cam.project(0, 0, L), cam.project(W, 0, L)];
    const x0 = Math.max(-40, Math.min(...at.map((p) => p.x)));
    const x1 = Math.min(1320, Math.max(...at.map((p) => p.x)));
    const y0 = Math.max(-40, Math.min(...at.map((p) => p.y)));
    const y1 = Math.min(760, Math.max(...at.map((p) => p.y)));
    if (kept?.key !== key) {
      const gl = this.gl;
      const [w, h] = [Math.ceil((x1 - x0) * k), Math.ceil((y1 - y0) * k)];
      this.open(w, h);
      this.into({ x: 0, y: 0, w, h, box: { x: 0, y: 0, w, h }, metre: 1 });
      this.aim(cam, [W / 2, 0, L / 2], { x: x0, y: y0, w: w / k, h: h / k }, 14);
      const { p, u } = this.court;
      gl.useProgram(p);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.uniformMatrix4fv(u.uView, false, this.view);
      gl.uniform3f(u.uCam, cam.pos.x, cam.pos.y, cam.pos.z);
      gl.uniform3f(u.uSize, W, H, L);
      gl.bindVertexArray(this.quad);
      for (const [wall, x, y] of [[1, [W, 0, 0], [0, H, 0]], [0, [W, 0, 0], [0, 0, L]]] as [number, V3, V3][]) {
        gl.uniform1i(u.uWall, wall);
        gl.uniform3f(u.uFrom, 0, 0, 0);
        gl.uniform3fv(u.uAlongX, x);
        gl.uniform3fv(u.uAlongY, y);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      const canvas = kept?.canvas ?? document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d')!.drawImage(this.canvas, 0, 0, w, h, 0, 0, w, h);
      kept = { key, canvas };
      // That was far more than people need.
      this.canvas.width = this.canvas.height = 256;
      this.painted.set(cam, kept);
    }
    ctx.drawImage(kept.canvas, 0, 0, kept.canvas.width, kept.canvas.height, x0, y0, kept.canvas.width / k, kept.canvas.height / k);
  }

  /** Triangles on the graphics card, for the record. */
  get size(): { pieces: number; triangles: number } {
    let t = 0;
    for (const p of this.pieces.values()) t += p.count / 3;
    return { pieces: this.pieces.size, triangles: t };
  }
}

export { BONES };
