// A pool outline made ready to build from: curves filled in, square corners
// left square or eased to a plasterer's radius, and at every step along it
// which way is out and how far a piece may be pushed in or out before it
// would fold over itself. Mirrors PoolOutline.swift (and OutlineCurve.swift's
// `runs`, whose curve is the site plan's edgeCurves on purpose).

import { bezierAt, edgeCurves } from "@/lib/site-plan/plan";
import type { PoolEdge } from "./design";
import {
  add, clamp, cross, crosses, dist, dist2, dot, len, len2, mix, mul, norm, signedArea, sub, thinned, vmax, vmin, type XZ,
} from "./geom";

/** Each edge as the points it's drawn through, both ends included: two for a
 *  straight edge, a piece about `step` long along a curve, never more than
 *  `most`. OutlineCurve.runs. */
export function curveRuns(points: XZ[], smooth: boolean[], closed: boolean, step = 0.5, most = 32): XZ[][] {
  return edgeCurves(points, smooth, closed).map((curve, i) => {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!curve) return [a, b];
    const n = Math.min(most, Math.max(4, Math.ceil(dist(a, b) / step)));
    return Array.from({ length: n + 1 }, (_, k) => (k === 0 ? a : k === n ? b : bezierAt(a, curve[0], curve[1], b, k / n)));
  });
}

/** The whole outline with its curves filled in. OutlineCurve.flatten. */
export function curveFlatten(points: XZ[], smooth: boolean[], closed: boolean, step = 0.5, most = 32): XZ[] {
  if (!smooth.some(Boolean)) return points;
  const out = curveRuns(points, smooth, closed, step, most).flatMap((r) => r.slice(0, -1));
  if (!closed && points.length) out.push(points[points.length - 1]);
  return out;
}

export type OutlineCorner = {
  p: XZ;
  smooth: boolean;
  /** Ground here, relative to the pool's level. */
  ground?: number;
};

export type OutlinePoint = {
  p: XZ;
  /** Where the point goes per metre the outline is moved outward. */
  off: XZ;
  /** Outward shading normal. */
  n: XZ;
  ground: number;
  /** Distance along the wall from the first point. */
  s: number;
  cove: number;
  bend: number;
  reach: number;
  seam: boolean;
  square: "out" | "jut" | null;
};

export const COVE_RADIUS = 0.15;
export const SHARP_COVE = 0.02;
export const COPING_OUT = 0.3;
export const OVERHANG = 0.045;
const STEP = 0.15;

const point = (p: XZ, off: XZ, n: XZ, ground: number, extra: Partial<OutlinePoint> = {}): OutlinePoint => ({
  p, off, n, ground, s: 0, cove: COVE_RADIUS, bend: COVE_RADIUS, reach: Number.MAX_VALUE, seam: false, square: null, ...extra,
});

export class PoolOutline {
  /** Closed, wound so that outward is (dz, −dx). */
  readonly points: OutlinePoint[];
  readonly border: number;
  readonly edge: PoolEdge;
  readonly length: number;
  readonly low: XZ;
  readonly high: XZ;

  private constructor(points: OutlinePoint[], border: number, edge: PoolEdge, length: number) {
    this.points = points;
    this.border = border;
    this.edge = edge;
    this.length = length;
    this.low = points.reduce((m, q) => vmin(m, q.p), points[0].p);
    this.high = points.reduce((m, q) => vmax(m, q.p), points[0].p);
  }

  /** null when there's no pool to build: under three corners, no area, or
   *  an outline that crosses itself. */
  static make(traced: OutlineCorner[], border = COPING_OUT, edge: PoolEdge = "smooth"): PoolOutline | null {
    if (traced.length < 3) return null;
    let corners = traced.map((c) => ({ p: c.p, smooth: c.smooth, ground: c.ground ?? 0 }));
    if (signedArea(corners.map((c) => c.p)) < 0) corners = corners.reverse();

    // ── Curves filled in, ground carried along ───────────────
    type Flat = { p: XZ; ground: number; corner: boolean };
    const flat: Flat[] = [];
    const runs = curveRuns(corners.map((c) => c.p), corners.map((c) => c.smooth), true, 0.03, 480);
    runs.forEach((run, i) => {
      const a = corners[i].ground;
      const b = corners[(i + 1) % corners.length].ground;
      const keep = drawn(run);
      for (let k = 0; k < run.length - 1; k++) {
        if (!keep[k]) continue;
        const p = run[k];
        const last = flat[flat.length - 1];
        if (last && dist(last.p, p) < 0.01) continue;
        flat.push({ p, ground: a + ((b - a) * k) / (run.length - 1), corner: k === 0 && !corners[i].smooth });
      }
    });
    while (flat.length > 3 && dist(flat[0].p, flat[flat.length - 1].p) < 0.01) flat.pop();
    const n = flat.length;
    if (n < 3 || !(signedArea(flat.map((f) => f.p)) > 0.2) || crosses(flat.map((f) => f.p))) return null;

    // ── Corners eased, straight walls cut up ─────────────────
    const out = (d: XZ): XZ => [d[1], -d[0]];
    const dir = (i: number) => norm(sub(flat[(i + 1) % n].p, flat[((i % n) + n) % n].p));
    const turn = (i: number) => {
      const a = dir((i - 1 + n) % n);
      const b = dir(i);
      return Math.atan2(cross(a, b), dot(a, b));
    };
    const sharp = (20 * Math.PI) / 180;
    const hard = edge === "sharp";
    const cove = hard ? SHARP_COVE : COVE_RADIUS;

    let made: OutlinePoint[] = [];
    const entry: XZ[] = Array.from({ length: n }, () => [0, 0]);
    const exit: XZ[] = Array.from({ length: n }, () => [0, 0]);
    const arcs: OutlinePoint[][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) {
      const p = flat[i].p;
      const g = flat[i].ground;
      const t = turn(i);
      const a = dir((i - 1 + n) % n);
      const b = dir(i);
      const before = dist(flat[(i - 1 + n) % n].p, p);
      const after = dist(flat[(i + 1) % n].p, p);
      entry[i] = p;
      exit[i] = p;
      if (hard && flat[i].corner && t > sharp) {
        // Outside corner, left square: one point for each wall.
        const bisector = norm(add(out(a), out(b)));
        const off = mul(bisector, 1 / Math.max(0.2, dot(bisector, out(a))));
        arcs[i] = [point(p, off, out(a), g, { seam: true, square: "out" }), point(p, off, out(b), g)];
      } else if (t > sharp && !hard) {
        // Outside corner: an arc.
        const want = COVE_RADIUS * Math.tan(t / 2);
        const cut = Math.min(want, 0.45 * Math.min(before, after));
        const r = cut / Math.tan(t / 2);
        const c = sub(sub(p, mul(a, cut)), mul(out(a), r));
        const pieces = Math.max(2, Math.ceil((t / (Math.PI / 2)) * 12));
        const start = Math.atan2(out(a)[1], out(a)[0]);
        for (let k = 0; k <= pieces; k++) {
          const th = start + (t * k) / pieces;
          const o: XZ = k === 0 ? out(a) : k === pieces ? out(b) : [Math.cos(th), Math.sin(th)];
          const fits = Math.min(COVE_RADIUS, Math.max(r, 0.01));
          arcs[i].push(point(add(c, mul(o, r)), o, o, g, { cove: fits, bend: fits, seam: t > 1 && k === Math.trunc(pieces / 2) }));
        }
        entry[i] = sub(p, mul(a, cut));
        exit[i] = add(p, mul(b, cut));
      } else {
        // Along a curve, or a corner turning into the pool. Both walls'
        // offsets meet on the bisector, so nothing folds.
        const bisector = norm(add(out(a), out(b)));
        const off = mul(bisector, 1 / Math.max(0.2, dot(bisector, out(a))));
        if (t < -sharp && (flat[i].corner || !hard)) {
          arcs[i] = [point(p, off, out(a), g, { seam: true, square: "jut" }), point(p, off, out(b), g)];
        } else {
          const q = point(p, off, bisector, g);
          const k = t / (0.5 * (before + after));
          if (k > 0) q.bend = Math.min(COVE_RADIUS, 1 / k);
          if (k < 0) q.reach = Math.min(border, -0.85 / k);
          arcs[i] = [q];
        }
      }
    }
    for (let i = 0; i < n; i++) {
      made = made.concat(arcs[i]);
      const j = (i + 1) % n;
      const from = exit[i];
      const to = entry[j];
      const run = dist(from, to);
      const pieces = Math.ceil(run / STEP);
      // A straight wall between two eased corners is dead straight: its
      // points take the wall's own normal, not a blend of their neighbours'.
      if (pieces <= 1) continue;
      const gA = flat[i].ground;
      const gB = flat[j].ground;
      const nrm = out(dir(i));
      const fromPoint = arcs[i][arcs[i].length - 1];
      const toPoint = arcs[j][0];
      for (let k = 1; k < pieces; k++) {
        const t = k / pieces;
        const straight = len(sub(fromPoint.n, nrm)) < 1e-3 && len(sub(toPoint.n, nrm)) < 1e-3;
        const nm = straight ? nrm : norm(mix(fromPoint.n, toPoint.n, t));
        let off = mix(fromPoint.off, toPoint.off, t);
        if (hard) {
          // Straight out, so stones are cut square everywhere but the mitre
          // itself. Just short of a corner that juts in, as far as it.
          const d = dir(i);
          const a = dot(fromPoint.off, d);
          const b = dot(toPoint.off, d);
          const before = arcs[i].length > 1 ? Math.max(0, a - (run * t) / border) : a * (1 - t);
          const after = arcs[j].length > 1 ? Math.min(0, b + (run * (1 - t)) / border) : b * t;
          off = add(nrm, mul(d, before + after));
        }
        made.push(point(mix(from, to, t), off, nm, gA + (gB - gA) * t));
      }
    }
    // The cove is the trowel's where edges are hard, and never more than fits.
    for (const q of made) if (hard || q.bend < q.cove) q.cove = Math.min(cove, q.bend);

    // ── Along it ─────────────────────────────────────────────
    for (const q of made) q.reach = Math.min(q.reach, border);
    let s = 0;
    made.forEach((q, i) => {
      if (i > 0) s += dist(q.p, made[i - 1].p);
      q.s = s;
    });
    const total = s + dist(made[made.length - 1].p, made[0].p);

    // A limit at one point eases off either side of it, so a piece narrows
    // into a tight bend rather than jumping.
    const m = made.length;
    for (const [walk, back] of [
      [Array.from({ length: m * 2 }, (_, w) => w), -1],
      [Array.from({ length: m * 2 }, (_, w) => m * 2 - 1 - w), 1],
    ] as [number[], number][]) {
      for (const w of walk) {
        const i = w % m;
        const h = (i + back + m) % m;
        const gap = dist(made[i].p, made[h].p);
        made[i].reach = Math.min(made[i].reach, made[h].reach + gap * 0.5);
      }
    }
    return new PoolOutline(made, border, edge, total);
  }

  /** A point moved `d` outward (negative is in), held back where it would fold. */
  at(q: OutlinePoint, d: number): XZ {
    if (d > 0) return add(q.p, mul(q.off, (d * q.reach) / this.border));
    return add(q.p, mul(q.off, Math.max(d, -Math.min(OVERHANG, q.bend * 0.6))));
  }

  /** The line the coping's outer edge runs on, thinned. What a patio laid
   *  around the pool is cut back to. */
  footprint(d: number): XZ[] {
    return thinned(this.points.map((q) => this.at(q, d)), 0.004);
  }

  /** The nearest spot on the wall, and how far inside it `q` is (negative outside). */
  nearest(q: XZ): { at: XZ; inside: number } {
    let best = Number.MAX_VALUE;
    let spot = this.points[0].p;
    let within = false;
    const pts = this.points;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i].p;
      const b = pts[(i + 1) % pts.length].p;
      const d = sub(b, a);
      const l = len2(d);
      const t = l > 1e-12 ? clamp(dot(sub(q, a), d) / l, 0, 1) : 0;
      const c = add(a, mul(d, t));
      const m = dist2(q, c);
      if (m < best) {
        best = m;
        spot = c;
      }
      if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) within = !within;
    }
    return { at: spot, inside: within ? Math.sqrt(best) : -Math.sqrt(best) };
  }

  /** The direction the pool is longest in. */
  get longAxis(): XZ {
    let xx = 0;
    let xz = 0;
    let zz = 0;
    const pts = this.points;
    const mid = mul(pts.reduce((m, q) => add(m, q.p), [0, 0] as XZ), 1 / pts.length);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i].p;
      const b = pts[(i + 1) % pts.length].p;
      const m = sub(mul(add(a, b), 0.5), mid);
      const w = dist(a, b);
      xx += m[0] * m[0] * w;
      xz += m[0] * m[1] * w;
      zz += m[1] * m[1] * w;
    }
    const angle = 0.5 * Math.atan2(2 * xz, xx - zz);
    return [Math.cos(angle), Math.sin(angle)];
  }

  get squareMetres(): number {
    return signedArea(this.points.map((q) => q.p));
  }
}

/** Which points of a finely drawn curve are worth having: one every so far,
 *  and closer together where it bends, or its border comes out in facets. */
function drawn(run: XZ[]): boolean[] {
  const keep = run.map(() => true);
  if (run.length <= 4) return keep;
  let length = 0;
  for (let k = 1; k < run.length; k++) length += dist(run[k - 1], run[k]);
  const step = Math.max(0.115, length / 96);
  let gone = 0;
  let turned = 0;
  for (let k = 1; k < run.length - 1; k++) {
    const a = sub(run[k], run[k - 1]);
    const b = sub(run[k + 1], run[k]);
    const piece = len(a);
    gone += piece;
    turned += Math.abs(Math.atan2(cross(a, b), dot(a, b)));
    keep[k] = gone > step - piece / 2 || (turned > 0.1 && gone > 0.02);
    if (keep[k]) {
      gone = 0;
      turned = 0;
    }
  }
  return keep;
}
