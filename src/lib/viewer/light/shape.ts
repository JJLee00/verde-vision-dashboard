// Flat shapes on the ground: [x, z] rings in metres.

import { earcut } from "../gl/geom";
import type { Mesh, V3 } from "./mesh";

export type XZ = [number, number];

/** Twice the signed area. Positive when the ring runs from +x to +z. */
export const area2 = (r: XZ[]) => {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return s;
};
export const areaOf = (r: XZ[]) => Math.abs(area2(r)) / 2;

/** A ring with no doubled corners, and none that only lie along an edge. */
export function tidy(pts: XZ[], near = 0.02, straight = 0.02): XZ[] {
  let r = pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > near;
  });
  for (let pass = 0; pass < 2 && r.length > 3; pass++) {
    const kept = r.filter((p, i) => {
      const a = r[(i + r.length - 1) % r.length];
      const b = r[(i + 1) % r.length];
      const [ux, uz, vx, vz] = [p[0] - a[0], p[1] - a[1], b[0] - p[0], b[1] - p[1]];
      const k = Math.hypot(ux, uz) * Math.hypot(vx, vz) || 1;
      return Math.abs(ux * vz - uz * vx) / k > straight || ux * vx + uz * vz < 0;
    });
    if (kept.length < 3 || kept.length === r.length) break;
    r = kept;
  }
  return r;
}

export function contains(r: XZ[], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = [r[i], r[j]];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** How far a spot is from a ring's edge. */
export function edgeDistance(r: XZ[], x: number, z: number) {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[j];
    const [dx, dz] = [r[i][0] - ax, r[i][1] - az];
    const l = dx * dx + dz * dz || 1e-9;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l));
    const [ex, ez] = [ax + dx * t - x, az + dz * t - z];
    best = Math.min(best, ex * ex + ez * ez);
  }
  return Math.sqrt(best);
}

/** The ring moved out by d (in, when it's negative), mitred; a sharp
 *  corner reaches no further than `limit` times d. */
export function offset(ring: XZ[], d: number, limit = 2.5): XZ[] {
  const s = area2(ring) > 0 ? 1 : -1;
  const n = ring.length;
  const out = (a: XZ, b: XZ): XZ => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(s * (b[1] - a[1])) / l, (-s * (b[0] - a[0])) / l];
  };
  return ring.map((p, i) => {
    const a = out(ring[(i + n - 1) % n], p);
    const b = out(p, ring[(i + 1) % n]);
    const k = 1 / Math.max(1 + a[0] * b[0] + a[1] * b[1], 2 / (limit * limit));
    return [p[0] + (a[0] + b[0]) * k * d, p[1] + (a[1] + b[1]) * k * d];
  });
}

/** The part of a shape no further than `d` along `n`. */
export function within(ring: XZ[], n: readonly number[], d: number): XZ[] {
  const out: XZ[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const [p, q] = [a, b].map((c) => c[0] * n[0] + c[1] * n[1] - d);
    if (p <= 0) out.push(a);
    if (p * q < 0) out.push([a[0] + ((b[0] - a[0]) * p) / (p - q), a[1] + ((b[1] - a[1]) * p) / (p - q)]);
  });
  return out;
}

/** The smallest convex ring round these points. */
export function hull(pts: XZ[]): XZ[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const turn = (o: XZ, a: XZ, b: XZ) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: XZ[]) => {
    const h: XZ[] = [];
    for (const q of list) {
      while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}

/** Fills a ring with triangles no longer than `step` on a side, so light
 *  worked out at their corners has somewhere to fall. An edge is halved by
 *  its own length alone, so neighbours always halve the same ones. */
export function fill(g: Mesh, ring: XZ[], step: number, at: (x: number, z: number) => { p: V3; n: V3; c: V3 }, m: number, a = 0) {
  const ids = new Map<string, number>();
  const pts: XZ[] = [];
  const own: number[] = [];
  const put = (p: XZ) => {
    const k = `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)}`;
    let i = ids.get(k);
    if (i === undefined) {
      const r = at(p[0], p[1]);
      ids.set(k, (i = pts.length));
      pts.push(p);
      own.push(g.v(r.p, r.n, r.c, m, a));
    }
    return i;
  };
  const halves = new Map<number, number>();
  const half = (i: number, j: number) => {
    const [a0, b0] = i < j ? [i, j] : [j, i];
    const k = a0 * 2097152 + b0;
    const seen = halves.get(k);
    if (seen !== undefined) return seen;
    const [p, q] = [pts[a0], pts[b0]];
    const h = Math.hypot(p[0] - q[0], p[1] - q[1]) > step ? put([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]) : -1;
    halves.set(k, h);
    return h;
  };
  const tri = (i: number, j: number, k: number, deep: number) => {
    const [x, y, z] = deep > 12 ? [-1, -1, -1] : [half(i, j), half(j, k), half(k, i)];
    const n = +(x >= 0) + +(y >= 0) + +(z >= 0);
    if (n === 0) g.t(own[i], own[j], own[k]);
    else if (n === 3) {
      tri(i, x, z, deep + 1);
      tri(x, j, y, deep + 1);
      tri(z, y, k, deep + 1);
      tri(x, y, z, deep + 1);
    } else if (n === 1) {
      if (x >= 0) {
        tri(i, x, k, deep + 1);
        tri(x, j, k, deep + 1);
      } else if (y >= 0) {
        tri(j, y, i, deep + 1);
        tri(y, k, i, deep + 1);
      } else {
        tri(k, z, j, deep + 1);
        tri(z, i, j, deep + 1);
      }
    } else if (x < 0) {
      tri(k, z, y, deep + 1);
      tri(z, i, y, deep + 1);
      tri(i, j, y, deep + 1);
    } else if (y < 0) {
      tri(i, x, z, deep + 1);
      tri(x, j, z, deep + 1);
      tri(j, k, z, deep + 1);
    } else {
      tri(j, y, x, deep + 1);
      tri(y, k, x, deep + 1);
      tri(k, i, x, deep + 1);
    }
  };
  const base = ring.map(put);
  const cut = earcut(ring);
  for (let i = 0; i < cut.length; i += 3) tri(base[cut[i]], base[cut[i + 1]], base[cut[i + 2]], 0);
}
