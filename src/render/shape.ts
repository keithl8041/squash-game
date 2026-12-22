import type { Pt } from '../engine/draw';

/** A closed smooth curve through these points (Catmull-Rom), as points ready to fill. */
export function closedSpline(p: Pt[], steps = 4): Pt[] {
  const n = p.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]];
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      const f = (k: 'x' | 'y') =>
        0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
      out.push({ x: f('x'), y: f('y') });
    }
  }
  return out;
}

/** A limb between two points: rounded ends, with its radius (px) following `radii` from one end to the other. */
export function limb(a: Pt, b: Pt, radii: readonly number[]): Pt[] {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = l > 1e-6 ? (b.x - a.x) / l : 0;
  const uy = l > 1e-6 ? (b.y - a.y) / l : 1;
  const n = radii.length - 1;
  const up: Pt[] = [];
  const down: Pt[] = [];
  radii.forEach((r, i) => {
    const x = a.x + ((b.x - a.x) * i) / n;
    const y = a.y + ((b.y - a.y) * i) / n;
    up.push({ x: x - uy * r, y: y + ux * r });
    down.push({ x: x + uy * r, y: y - ux * r });
  });
  const cap = (c: Pt, r: number, s: 1 | -1): Pt[] =>
    [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9].map((k) => {
      const q = (k * Math.PI) / 2;
      return { x: c.x + s * (ux * Math.cos(q) + uy * Math.sin(q)) * r, y: c.y + s * (uy * Math.cos(q) - ux * Math.sin(q)) * r };
    });
  return [...up, ...cap(b, radii[n], 1), ...down.reverse(), ...cap(a, radii[0], -1)];
}
