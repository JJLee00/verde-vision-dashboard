// Plan outlines as areas: what two of them share, and corners rounded off.
// Mirrors PlanPath.swift, where CoreGraphics does the clipping; here
// polygon-clipping does. The two can number a shared outline's points
// differently, so parity compares them as shapes, not point for point.

import polygonClipping, { type Pair } from "polygon-clipping";
import { add, clamp, contains, dist, dot, len, mul, norm, signedArea, sub, type XZ } from "./geom";

const ring = (pts: XZ[]): Pair[] => {
  const r: Pair[] = pts.map((p) => [p[0], p[1]]);
  if (r.length) r.push([r[0][0], r[0][1]]);
  return r;
};

/** A clipped area's rings, tidied the way PlanPath.loops tidies a CGPath's:
 *  no repeated points, three or more of them. */
function loops(rings: Pair[][]): XZ[][] {
  const out: XZ[][] = [];
  for (const r of rings) {
    const run: XZ[] = [];
    for (const p of r) {
      const q: XZ = [p[0], p[1]];
      if (run.length && dist(run[run.length - 1], q) < 5e-4) continue;
      run.push(q);
    }
    while (run.length > 1 && dist(run[0], run[run.length - 1]) < 5e-4) run.pop();
    if (run.length >= 3) out.push(run);
  }
  return out;
}

/** What two outlines share that `anchor` is in, or the biggest piece of it. */
export function shared(a: XZ[], b: XZ[], anchor: XZ): XZ[] | null {
  let rings: Pair[][];
  try {
    rings = polygonClipping.intersection([ring(a)], [ring(b)]).flat();
  } catch {
    return null;
  }
  const found = loops(rings).filter((l) => Math.abs(signedArea(l)) > 1e-3);
  return (
    found.find((l) => contains(l, anchor)) ??
    found.reduce<XZ[] | null>((m, l) => (!m || Math.abs(signedArea(l)) > Math.abs(signedArea(m)) ? l : m), null)
  );
}

/** An outline with its corners rounded off, whichever way they turn. A
 *  corner between short sides is rounded as far as they allow. */
export function rounded(poly: XZ[], radius: number): XZ[] {
  const n = poly.length;
  if (n < 3) return poly;
  const out: XZ[] = [];
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const a = sub(poly[(i + n - 1) % n], p);
    const b = sub(poly[(i + 1) % n], p);
    const la = len(a);
    const lb = len(b);
    if (!(la > 1e-4) || !(lb > 1e-4)) {
      out.push(p);
      continue;
    }
    const u = mul(a, 1 / la);
    const v = mul(b, 1 / lb);
    const turn = Math.PI - Math.acos(clamp(dot(u, v), -1, 1));
    // Part of a curve already.
    if (!(turn > 0.35) || !(turn < 3)) {
      out.push(p);
      continue;
    }
    const cut = Math.min(radius * Math.tan(turn / 2), 0.45 * Math.min(la, lb));
    const r = cut / Math.tan(turn / 2);
    const middle = add(p, mul(norm(add(u, v)), r / Math.cos(turn / 2)));
    const from = sub(add(p, mul(u, cut)), middle);
    const to = sub(add(p, mul(v, cut)), middle);
    const pieces = Math.max(2, Math.ceil(turn / 0.2));
    for (let k = 0; k <= pieces; k++) {
      const t = k / pieces;
      // Equal steps round the arc.
      const w = Math.sin(turn);
      const q =
        Math.abs(w) > 1e-3
          ? mul(add(mul(from, Math.sin((1 - t) * turn)), mul(to, Math.sin(t * turn))), 1 / w)
          : add(from, mul(sub(to, from), t));
      out.push(add(middle, q));
    }
  }
  return out;
}
