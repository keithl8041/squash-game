/**
 * Solid shapes described by distance, blended smoothly into one another, and
 * turned into triangle meshes. The players' bodies are modelled this way in
 * code (`anatomy.ts`), so there's no model file to download or license.
 */

export type V3 = [number, number, number];
/** Signed distance (m, roughly) from a point to a surface: negative inside. */
export type Field = (x: number, y: number, z: number) => number;

/** Smooth union: `k` is how far (m) the two melt into each other. */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
export const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function union(k: number, ...f: Field[]): Field {
  return (x, y, z) => {
    let d = f[0](x, y, z);
    for (let i = 1; i < f.length; i++) d = smin(d, f[i](x, y, z), k);
    return d;
  };
}

export function ellipsoid(c: V3, r: V3): Field {
  return (x, y, z) => {
    const [px, py, pz] = [(x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]];
    const k0 = Math.sqrt(px * px + py * py + pz * pz);
    const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
    return k1 < 1e-6 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
  };
}

/** A capsule whose radius runs from ra to rb. */
export function cone(a: V3, b: V3, ra: number, rb: number): Field {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  return (x, y, z) => {
    const t = Math.min(1, Math.max(0, ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / l2));
    return Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t) - (ra + (rb - ra) * t);
  };
}

/** A cross-section of a loft: height, half width, half depth, and where its middle is. */
export type Section = readonly [y: number, a: number, b: number, cx?: number, cz?: number];

/** Smooth interpolation through a table (monotone enough for body shapes). */
function sampler(rows: readonly Section[], col: 1 | 2 | 3 | 4): (y: number) => number {
  const ys = rows.map((r) => r[0]);
  const vs = rows.map((r) => r[col] ?? 0);
  const n = ys.length;
  const slope = vs.map((_, i) => {
    const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
    return (vs[b] - vs[a]) / (ys[b] - ys[a]);
  });
  return (y) => {
    if (y <= ys[0]) return vs[0];
    if (y >= ys[n - 1]) return vs[n - 1];
    let i = 0;
    while (y > ys[i + 1]) i++;
    const h = ys[i + 1] - ys[i];
    const t = (y - ys[i]) / h;
    const [t2, t3] = [t * t, t * t * t];
    return (2 * t3 - 3 * t2 + 1) * vs[i] + (t3 - 2 * t2 + t) * h * slope[i] + (3 * t2 - 2 * t3) * vs[i + 1] + (t3 - t2) * h * slope[i + 1];
  };
}

/** A solid through elliptical cross-sections stacked up the y axis (lowest first), with soft ends. */
export function loft(rows: readonly Section[], end = 0.02): Field {
  const [a, b, cx, cz] = [sampler(rows, 1), sampler(rows, 2), sampler(rows, 3), sampler(rows, 4)];
  const y0 = rows[0][0];
  const y1 = rows[rows.length - 1][0];
  return (x, y, z) => {
    const [ra, rb] = [a(y), b(y)];
    const [px, pz] = [x - cx(y), z - cz(y)];
    const k0 = Math.hypot(px / ra, pz / rb);
    const k1 = Math.hypot(px / (ra * ra), pz / (rb * rb));
    const side = k1 < 1e-6 ? -Math.min(ra, rb) : (k0 * (k0 - 1)) / k1;
    return smax(side, Math.max(y0 - y, y - y1), end);
  };
}

/** Evaluate a field in another frame: origin `o`, with its -y axis along `dir` and x kept near `right`. */
export function along(f: Field, o: V3, dir: V3, right: V3 = [1, 0, 0]): Field {
  const m = frame(dir, right);
  return (x, y, z) => {
    const [px, py, pz] = [x - o[0], y - o[1], z - o[2]];
    return f(px * m[0][0] + py * m[0][1] + pz * m[0][2], px * m[1][0] + py * m[1][1] + pz * m[1][2], px * m[2][0] + py * m[2][1] + pz * m[2][2]);
  };
}

const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
export const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Axes (x, y, z) of a limb pointing along `dir`: y runs back up it, x is as near `right` as it can be. */
export function frame(dir: V3, right: V3): [V3, V3, V3] {
  const y = norm([-dir[0], -dir[1], -dir[2]]);
  const k = right[0] * y[0] + right[1] * y[1] + right[2] * y[2];
  const x = norm([right[0] - y[0] * k, right[1] - y[1] * k, right[2] - y[2] * k]);
  return [x, y, cross3(x, y)];
}

/** Cheap smooth noise in -1..1, for cloth folds and hair. */
export function noise(x: number, y: number, z: number): number {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [fx, fy, fz] = [x - ix, y - iy, z - iz];
  const s = (t: number) => t * t * (3 - 2 * t);
  const h = (a: number, b: number, c: number) => {
    let n = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1;
  };
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const [u, v, w] = [s(fx), s(fy), s(fz)];
  return l(
    l(l(h(ix, iy, iz), h(ix + 1, iy, iz), u), l(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), u), v),
    l(l(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), u), l(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), u), v),
    w,
  );
}

export interface Mesh {
  pos: number[];
  normal: number[];
  index: number[];
}

/** Blocks of this many cells are skipped whole when the surface can't be inside. */
const BLOCK = 6;

/** Surface nets: one vertex per cell the surface passes through, then settled onto the surface. */
export function mesh(f: Field, lo: V3, hi: V3, h: number): Mesh {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / h / BLOCK) * BLOCK + 1);
  const [nx, ny, nz] = n;
  const val = new Float32Array(nx * ny * nz).fill(1);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const reach = (BLOCK / 2) * h * Math.sqrt(3) * 1.5;
  for (let bk = 0; bk < nz; bk += BLOCK) for (let bj = 0; bj < ny; bj += BLOCK) for (let bi = 0; bi < nx; bi += BLOCK) {
    const d = f(lo[0] + (bi + BLOCK / 2) * h, lo[1] + (bj + BLOCK / 2) * h, lo[2] + (bk + BLOCK / 2) * h);
    const far = Math.abs(d) > reach;
    for (let k = bk; k < Math.min(nz, bk + BLOCK); k++) for (let j = bj; j < Math.min(ny, bj + BLOCK); j++) for (let i = bi; i < Math.min(nx, bi + BLOCK); i++) {
      val[at(i, j, k)] = far ? d : f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
    }
  }
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const out: Mesh = { pos: [], normal: [], index: [] };
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) if (val[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let [sx, sy, sz, m] = [0, 0, 0, 0];
    for (let c = 0; c < 8; c++) for (const bit of [1, 2, 4]) {
      if (c & bit) continue;
      const e = c | bit;
      const [va, vb] = [val[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))], val[at(i + (e & 1), j + ((e >> 1) & 1), k + (e >> 2))]];
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      sx += (c & 1) + (bit === 1 ? t : 0);
      sy += ((c >> 1) & 1) + (bit === 2 ? t : 0);
      sz += (c >> 2) + (bit === 4 ? t : 0);
      m++;
    }
    let [x, y, z] = [lo[0] + (i + sx / m) * h, lo[1] + (j + sy / m) * h, lo[2] + (k + sz / m) * h];
    let g: V3 = [0, 1, 0];
    for (let pass = 0; pass < 2; pass++) {
      const e = h * 0.5;
      g = norm([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]);
      if (pass) break;
      const d = Math.max(-h * 0.5, Math.min(h * 0.5, f(x, y, z)));
      x -= g[0] * d;
      y -= g[1] * d;
      z -= g[2] * d;
    }
    cell[at(i, j, k)] = out.pos.length / 3;
    out.pos.push(x, y, z);
    out.normal.push(...g);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) out.index.push(a, c, b, a, d, c);
    else out.index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = val[at(i, j, k)] < 0;
    if (v !== val[at(i + 1, j, k)] < 0) quad(cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], cell[at(i, j, k)], cell[at(i, j - 1, k)], !v);
    if (v !== val[at(i, j + 1, k)] < 0) quad(cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], cell[at(i, j, k)], cell[at(i, j, k - 1)], !v);
    if (v !== val[at(i, j, k + 1)] < 0) quad(cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], cell[at(i, j, k)], cell[at(i - 1, j, k)], !v);
  }
  return out;
}
