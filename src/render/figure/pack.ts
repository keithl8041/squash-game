import { BONES, PIECES, REST, buildPiece, mirrored, type Bone, type Part, type Piece } from './anatomy';
import { smoothstep, type V3 } from './field';

/** Bytes a vertex: position 3f, local 4h, normal 4b, bones 4B, weights 4B, material/shade/loose 4B. */
export const STRIDE = 36;

/** A piece ready for the graphics card. */
export interface Packed {
  piece: Piece;
  /** The rough version, for the crowd. */
  far: boolean;
  vertices: ArrayBuffer;
  index: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
}

/** How open the space above a point on the surface is: 0 in a crease, 1 on an open face. */
function openness(p: Part, v: V3, n: V3): number {
  if (!p.field) return 1;
  let sum = 0;
  let of = 0;
  for (const s of [0.008, 0.02, 0.045]) {
    const d = p.field(v[0] + n[0] * s, v[1] + n[1] * s, v[2] + n[2] * s);
    const w = 0.03 / (0.01 + s);
    sum += w * Math.max(0, Math.min(1, d / s));
    of += w;
  }
  return smoothstep(0, 1, 0.12 + 0.88 * (sum / of));
}

/** How much rougher the crowd's bodies are. */
const FAR = 1.65;
/** What the crowd never has on: they've no racquets, and no Father Christmas among them. */
const PLAYERS_ONLY: readonly Piece[] = ['skirt', 'headband', 'santa', 'racquet', 'strings', 'bottle', 'towel', 'afro', 'ponytail', 'bun'];
export const JOBS: readonly [Piece, boolean][] = [...PIECES.map((p) => [p, false] as [Piece, boolean]), ...PIECES.filter((p) => !PLAYERS_ONLY.includes(p)).map((p) => [p, true] as [Piece, boolean])];

export function pack(piece: Piece, far = false): Packed {
  const parts = buildPiece(piece, far ? FAR : 1).flatMap((p) => (p.mirror ? [p, mirrored(p)] : [p]));
  const count = parts.reduce((n, p) => n + p.mesh.pos.length / 3, 0);
  const vertices = new ArrayBuffer(count * STRIDE);
  const d = new DataView(vertices);
  const index: number[] = [];
  let at = 0;
  for (const p of parts) {
    const base = at;
    for (const i of p.mesh.index) index.push(base + i);
    for (let i = 0; i < p.mesh.pos.length; i += 3) {
      const v: V3 = [p.mesh.pos[i], p.mesh.pos[i + 1], p.mesh.pos[i + 2]];
      const n: V3 = [p.mesh.normal[i], p.mesh.normal[i + 1], p.mesh.normal[i + 2]];
      const l = p.local ? p.local(v) : v;
      const o = at * STRIDE;
      v.forEach((c, k) => d.setFloat32(o + k * 4, c, true));
      // In half millimetres or better: the local box is 2 m across.
      l.forEach((c, k) => d.setInt16(o + 12 + k * 2, Math.max(-32767, Math.min(32767, Math.round(c * 16383))), true));
      n.forEach((c, k) => d.setInt8(o + 20 + k, Math.round(Math.max(-1, Math.min(1, c)) * 127)));
      const w = p.rig(v, l).filter(([, k]) => k > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = w.reduce((s, [, k]) => s + k, 0);
      let left = 255;
      w.forEach(([b, k], j) => {
        const q = j === w.length - 1 ? left : Math.min(left, Math.round((k / total) * 255));
        left -= q;
        d.setUint8(o + 24 + j, b);
        d.setUint8(o + 28 + j, q);
      });
      d.setUint8(o + 32, p.mat);
      d.setUint8(o + 33, Math.round(openness(p, v, n) * 255));
      d.setUint8(o + 34, Math.round(Math.max(0, Math.min(1, (p.loose?.(v) ?? 0) / 3)) * 255));
      at++;
    }
  }
  return { piece, far, vertices, index: count > 65535 ? new Uint32Array(index) : new Uint16Array(index) };
}

/** Rest-pose bones undone: what each skinning matrix starts with. */
export const UNREST: readonly Bone[] = Array.from({ length: BONES }, (_, i) => REST[i] ?? REST[0]);
