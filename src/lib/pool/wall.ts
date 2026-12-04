// The line everything in a pool stands against: the outline as it was drawn,
// corners sharp, measured along its length. PoolOutline is the same line
// with a plasterer's corners, for building from; this is the one for
// deciding where on it something goes. Mirrors PoolWall.swift.

import { curveRuns } from "./outline";
import { add, clamp, contains, cross, dist, dist2, dot, len, len2, mul, signedArea, sub, type XZ } from "./geom";

export type WallVertex = { id: string; p: XZ; smooth: boolean };

/** A place on the wall: `n` points into the pool, `t` along it. */
export type WallSpot = { p: XZ; t: XZ; n: XZ; s: number; edge: number };

export type WallCorner = {
  id: string;
  vertex: number;
  s: number;
  p: XZ;
  /** Along the corner's own bisector, and across it. */
  n: XZ;
  t: XZ;
  /** A corner you could stand in, not one that juts into the water. */
  convex: boolean;
  /** How far along `n` a line one metre in from both walls crosses it. */
  miter: number;
};

export const inward = (t: XZ): XZ => [-t[1], t[0]];

export class PoolWall {
  readonly vertices: WallVertex[];
  /** Finely drawn. */
  readonly points: XZ[];
  private readonly edgeOf: number[];
  private readonly hard: boolean[];
  private readonly s: number[];
  private readonly dir: XZ[];
  readonly length: number;
  /** Per edge: where it starts, how long it is, whether it's straight. */
  readonly edgeStart: number[];
  readonly edgeLength: number[];
  readonly straight: boolean[];
  readonly corners: WallCorner[];

  private constructor(v: WallVertex[], pts: XZ[], owner: number[], sharp: boolean[], d: XZ[], run: number[], first: number[]) {
    const n = v.length;
    const m = pts.length;
    this.vertices = v;
    this.points = pts;
    this.edgeOf = owner;
    this.hard = sharp;
    this.dir = d;
    this.s = run;
    this.length = run[m];
    const starts = first.map((f) => run[f]);
    this.edgeStart = starts;
    const stops = [...starts.slice(1), run[m]];
    this.edgeLength = starts.map((a, i) => stops[i] - a);
    this.straight = v.map((_, i) => !v[i].smooth && !v[(i + 1) % n].smooth);

    const found: WallCorner[] = [];
    for (let i = 0; i < m; i++) {
      if (!sharp[i]) continue;
      const a = d[(i + m - 1) % m];
      const b = d[i];
      const c = cross(a, b);
      if (!(Math.abs(Math.atan2(c, dot(a, b))) > 0.42)) continue;
      const na = inward(a);
      const nb = inward(b);
      const bisector = add(na, nb);
      const l = len(bisector);
      if (!(l > 1e-3)) continue;
      const nn = mul(bisector, 1 / l);
      found.push({
        id: v[owner[i]].id, vertex: owner[i], s: run[i], p: pts[i], n: nn, t: [nn[1], -nn[0]],
        convex: c > 0, miter: 1 / Math.max(0.2, dot(nn, na)),
      });
    }
    this.corners = found;
  }

  static make(traced: WallVertex[]): PoolWall | null {
    if (traced.length < 3) return null;
    let v = traced;
    // Wound the same way as PoolOutline, so in is on the same side.
    if (signedArea(v.map((q) => q.p)) < 0) v = [...v].reverse();
    const n = v.length;
    const runs = curveRuns(v.map((q) => q.p), v.map((q) => q.smooth), true, 0.12, 96);
    const pts: XZ[] = [];
    const owner: number[] = [];
    const sharp: boolean[] = [];
    const first = new Array<number>(n).fill(0);
    runs.forEach((run, i) => {
      first[i] = pts.length;
      for (let k = 0; k < run.length - 1; k++) {
        const p = run[k];
        if (k > 0 && pts.length && dist(pts[pts.length - 1], p) < 0.004) continue;
        pts.push(p);
        owner.push(i);
        sharp.push(k === 0 && !v[i].smooth);
      }
    });
    const m = pts.length;
    if (m < 3) return null;
    const run = [0];
    const d: XZ[] = [];
    for (let i = 0; i < m; i++) {
      const e = sub(pts[(i + 1) % m], pts[i]);
      const l = len(e);
      d.push(l > 1e-6 ? mul(e, 1 / l) : [1, 0]);
      run.push(run[i] + l);
    }
    if (!(run[m] > 1)) return null;
    return new PoolWall(v, pts, owner, sharp, d, run, first);
  }

  wrapped(q: number): number {
    const r = q % this.length;
    return r < 0 ? r + this.length : r;
  }

  /** The short way round from one place to another, signed. */
  gap(a: number, b: number): number {
    const d = this.wrapped(b - a);
    return d > this.length / 2 ? d - this.length : d;
  }

  /** The direction the wall is drawn in at a point: none at a sharp one. */
  private tangent(i: number): XZ | null {
    if (this.hard[i]) return null;
    const m = this.points.length;
    const sum = add(this.dir[(i + m - 1) % m], this.dir[i]);
    const l = len(sum);
    return l > 1e-4 ? mul(sum, 1 / l) : this.dir[i];
  }

  at(distance: number): WallSpot {
    const q = this.wrapped(distance);
    const m = this.points.length;
    let lo = 0;
    let hi = m - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.s[mid] <= q) lo = mid;
      else hi = mid - 1;
    }
    const a = this.points[lo];
    const b = this.points[(lo + 1) % m];
    const l = this.s[lo + 1] - this.s[lo];
    const f = l > 1e-6 ? clamp((q - this.s[lo]) / l, 0, 1) : 0;
    const t0 = this.tangent(lo) ?? this.dir[lo];
    const t1 = this.tangent((lo + 1) % m) ?? this.dir[lo];
    const mixed = add(t0, mul(sub(t1, t0), f));
    const ml = len(mixed);
    const t = ml > 1e-4 ? mul(mixed, 1 / ml) : this.dir[lo];
    return { p: add(a, mul(sub(b, a), f)), t, n: inward(t), s: q, edge: this.edgeOf[lo] };
  }

  nearest(q: XZ): { s: number; distance: number } {
    let best = Number.MAX_VALUE;
    let at = 0;
    const pts = this.points;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const e = sub(pts[(i + 1) % pts.length], a);
      const l2 = len2(e);
      const f = l2 > 1e-12 ? clamp(dot(sub(q, a), e) / l2, 0, 1) : 0;
      const d = dist2(q, add(a, mul(e, f)));
      if (d < best) {
        best = d;
        at = this.s[i] + (this.s[i + 1] - this.s[i]) * f;
      }
    }
    return { s: this.wrapped(at), distance: Math.sqrt(best) };
  }

  contains(q: XZ): boolean {
    return contains(this.points, q);
  }

  /** The corner at a vertex, if it's one to stand in. */
  cornerAtVertex(i: number): WallCorner | null {
    return this.corners.find((c) => c.vertex === i && c.convex) ?? null;
  }

  corner(id: string | null | undefined): WallCorner | null {
    if (!id) return null;
    return this.corners.find((c) => c.id === id && c.convex) ?? null;
  }

  /** Places between two distances, close enough together to draw through,
   *  and every corner passed on the way. */
  walk(a: number, b: number, step = 0.1): { spot: WallSpot; corner: WallCorner | null }[] {
    const n = Math.max(2, Math.ceil((b - a) / step));
    const stride = (b - a) / n;
    let out: { at: number; corner: WallCorner | null }[] = Array.from({ length: n + 1 }, (_, k) => ({ at: a + stride * k, corner: null }));
    for (const c of this.corners) {
      const d = this.wrapped(c.s - a);
      if (d > 0.005 && d < b - a - 0.005) {
        out = out.filter((o) => !(Math.abs(o.at - a - d) < 0.02));
        out.push({ at: a + d, corner: c });
      }
    }
    // Stable, as Swift's sort is.
    out.sort((x, y) => x.at - y.at);
    return out.map((o) => ({ spot: this.at(o.at), corner: o.corner }));
  }
}

