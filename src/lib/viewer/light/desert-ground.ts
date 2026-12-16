// The painted desert's ground: one free shape the whole place lies on, in
// bands of the desert's own colours that flow out from the house, each its
// own way. It follows the lot without being its outline — the plan has
// that — and reaches out round anything standing past it.

import { clamp, hex, noise, type V3 } from "./mesh";
import { areaOf, area2, contains, edgeDistance, hull, tidy, type XZ } from "./shape";
import { FT, type YardSource } from "./yard";

/** From the outside in. */
const BANDS = ["#a8463c", "#cf5f3f", "#e58a5e", "#f0b083", "#f3c79a", "#f8e2bb"].map(hex);

/** What it's painted round, in metres about the yard's middle. */
export type Place = {
  ring: XZ[];
  /** Whatever stands off the lot: a spot, and how far past the edge it is. */
  past: [x: number, z: number, far: number][];
};
export type Painted = { ring: XZ[]; c: V3 };

/** Plants inside the lot aren't in it, so moving them repaints nothing. */
export function placeOf(s: YardSource, mid: [number, number]): Place {
  const local = (pts: [number, number][]): XZ[] => pts.map(([x, z]) => [(x - mid[0]) * FT, (z - mid[1]) * FT]);
  const rings = [...s.features, ...s.hardscape].map((f) => local(f.pts)).concat(s.pools.map((p) => local(p.stone)));
  const on = rings.flat().concat(local(s.instances.map((i) => [i.x, i.z])));
  const lot = s.boundary.length > 2 ? tidy(local(s.boundary)) : [];
  if (lot.length > 2 && areaOf(lot) > 4) {
    const past: Place["past"] = [];
    const off = (p: XZ) => !contains(lot, p[0], p[1]) && past.push([...p, edgeDistance(lot, p[0], p[1])]);
    on.forEach(off);
    // Along a long side too, not at its corners alone.
    for (const r of rings)
      r.forEach((a, i) => {
        const b = r[(i + 1) % r.length];
        const n = Math.min(40, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
        for (let k = 1; k < n; k++) off([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
      });
    return { ring: lot, past };
  }
  if (on.length < 3 || areaOf(hull(on)) < 4) on.push([-6, -6], [6, -6], [6, 6], [-6, 6]);
  return { ring: hull(on), past: [] };
}

/** The smaller of two distances, run together where they're within `k`. */
const blend = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

/** Where a grid of heights crosses nought, as rings. */
function contour(v: Float32Array, nx: number, nz: number, at: (i: number, j: number) => XZ): XZ[][] {
  const W = nx + 1;
  const next = new Map<number, { to: number; p: XZ }>();
  const cross = (a: number[], b: number[]): [key: number, p: XZ] => {
    const [p, q] = b[1] < a[1] || (b[1] === a[1] && b[0] < a[0]) ? [b, a] : [a, b];
    const [d, e] = [v[p[1] * W + p[0]], v[q[1] * W + q[0]]];
    const t = d / (d - e || 1e-6);
    return [(p[1] * W + p[0]) * 2 + (q[1] > p[1] ? 1 : 0), at(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)];
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const s = c.map(([x, z]) => v[z * W + x] < 0);
      if (s[0] === s[1] && s[1] === s[2] && s[2] === s[3]) continue;
      const outs: [number, XZ][] = [];
      const ins: number[] = [];
      for (let k = 0; k < 4; k++) {
        if (s[k] === s[(k + 1) % 4]) continue;
        const e = cross(c[k], c[(k + 1) % 4]);
        if (s[k]) outs.push(e);
        else ins.push(e[0]);
      }
      outs.forEach((o, k) => next.set(o[0], { to: ins[k], p: o[1] }));
    }
  const rings: XZ[][] = [];
  for (const first of next.keys()) {
    const ring: XZ[] = [];
    for (let k = first, e = next.get(k); e; e = next.get(k)) {
      next.delete(k);
      ring.push(e.p);
      k = e.to;
    }
    if (ring.length > 8) rings.push(ring);
  }
  return rings;
}

/** Rounds a grid off: each spot becomes the mean of those within `r` of it,
 *  across and then down, twice over. */
function soften(v: Float32Array, nx: number, nz: number, r: number) {
  const run = (from: number, step: number, n: number) => {
    const old = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) old[i] = v[from + i * step];
    const at = (i: number) => old[clamp(i, 0, n)];
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i <= n; i++) {
      v[from + i * step] = sum / (2 * r + 1);
      sum += at(i + r + 1) - at(i - r);
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j <= nz; j++) run(j * (nx + 1), 1, nx);
    for (let i = 0; i <= nx; i++) run(i, nx + 1, nz);
  }
}

/** The grid's steps evened out, and the rest drawn as one curve. */
function flowing(r: XZ[]): XZ[] {
  let q = r.filter((_, i) => i % (r.length > 40 ? 3 : 2) === 0);
  const turns = (f: (a: XZ, b: XZ, c: XZ) => XZ[]) => (q = q.flatMap((b, i) => f(q[(i + q.length - 1) % q.length], b, q[(i + 1) % q.length])));
  for (let k = 0; k < 2; k++) turns((a, b, c) => [[b[0] / 2 + (a[0] + c[0]) / 4, b[1] / 2 + (a[1] + c[1]) / 4]]);
  for (let k = 0; k < 3; k++) turns((_, b, c) => [[b[0] * 0.75 + c[0] * 0.25, b[1] * 0.75 + c[1] * 0.25], [b[0] * 0.25 + c[0] * 0.75, b[1] * 0.25 + c[1] * 0.75]]);
  return q;
}

/** The bands, lowest first: each lies on the one before. */
export function paintGround({ ring, past }: Place): Painted[] {
  // A band is as wide as suits the place: `u` is a metre on a usual lot.
  const u = clamp(Math.sqrt(areaOf(ring)) / 30, 0.6, 5);
  const [cx, cz] = ring.reduce((t, p) => [t[0] + p[0] / ring.length, t[1] + p[1] / ring.length], [0, 0]);
  const xs = [...ring, ...past].map((p) => p[0]);
  const zs = [...ring, ...past].map((p) => p[1]);
  const room = 11 * u;
  const [x0, z0, x1, z1] = [Math.min(...xs) - room, Math.min(...zs) - room, Math.max(...xs) + room, Math.max(...zs) + room];
  const S = Math.max(0.14, Math.max(x1 - x0, z1 - z0) / 190);
  const [nx, nz] = [Math.ceil((x1 - x0) / S), Math.ceil((z1 - z0) / S)];

  // How far past the lot's edge each spot is, and how the bands swell there.
  const n = (nx + 1) * (nz + 1);
  const [edge, swell, v] = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const each = (f: (x: number, z: number, k: number) => void) => {
    for (let j = 0, k = 0; j <= nz; j++) for (let i = 0; i <= nx; i++, k++) f(x0 + i * S, z0 + j * S, k);
  };
  each((x, z, k) => {
    let d = (contains(ring, x, z) ? -1 : 1) * edgeDistance(ring, x, z);
    // It grows from nothing as a thing's dragged out over the edge.
    for (const [px, pz, far] of past) d = blend(d, Math.hypot(px - x, pz - z) - Math.min(far, 1.2 * u), Math.min(2 * far, 3 * u) + 1e-3);
    edge[k] = d;
    const a = Math.atan2(z - cz, x - cx);
    swell[k] = Math.sin(a * 2 + 0.6) * 0.5 + Math.sin(a * 3 + 2.2) * 0.5;
  });
  // A lot's corners don't show in it, least of all one that turns inward.
  soften(edge, nx, nz, Math.max(1, Math.round((0.9 * u) / S)));

  return BANDS.flatMap((c, i) => {
    const out = 1 - i / (BANDS.length - 1);
    each((x, z, k) => {
      const wave = noise((x + i * 0.8 * u + 50) / (7 * u), 4 + i * 0.22, (z + 50) / (7 * u));
      v[k] = edge[k] - u * (-5.5 + 9.5 * out + (1.2 + 1.3 * out) * swell[k] + (2.6 - out) * wave);
    });
    const rings = contour(v, nx, nz, (a, b) => [x0 + a * S, z0 + b * S]).filter((r) => areaOf(r) > 3 * Math.min(1, u * u));
    // Only its outsides: a gap in one shows the same colour as no gap.
    const way = Math.sign(rings.reduce((most, r) => (Math.abs(area2(r)) > Math.abs(most) ? area2(r) : most), 0));
    return rings.filter((r) => Math.sign(area2(r)) === way).map((r) => ({ ring: flowing(r), c }));
  });
}
