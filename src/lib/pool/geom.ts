// Plan-view vector helpers for the pool port: (x, z) in metres, the way the
// headset's simd code reads. Kept as small free functions so the port reads
// line for line against the Swift it mirrors.

export type XZ = [number, number];

export const add = (a: XZ, b: XZ): XZ => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: XZ, b: XZ): XZ => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: XZ, k: number): XZ => [a[0] * k, a[1] * k];
export const dot = (a: XZ, b: XZ) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: XZ, b: XZ) => a[0] * b[1] - a[1] * b[0];
export const len = (a: XZ) => Math.hypot(a[0], a[1]);
export const len2 = (a: XZ) => a[0] * a[0] + a[1] * a[1];
export const dist = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const dist2 = (a: XZ, b: XZ) => {
  const x = a[0] - b[0];
  const z = a[1] - b[1];
  return x * x + z * z;
};
/** simd_normalize: no guard, a zero vector comes out NaN as it does there. */
export const norm = (a: XZ): XZ => {
  const l = len(a);
  return [a[0] / l, a[1] / l];
};
/** simd_mix. */
export const mix = (a: XZ, b: XZ, t: number): XZ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const vmin = (a: XZ, b: XZ): XZ => [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
export const vmax = (a: XZ, b: XZ): XZ => [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
export const rotated = (p: XZ, a: number): XZ => [
  p[0] * Math.cos(a) - p[1] * Math.sin(a),
  p[0] * Math.sin(a) + p[1] * Math.cos(a),
];
export const mean = (pts: XZ[]): XZ => {
  let x = 0;
  let z = 0;
  for (const p of pts) {
    x += p[0];
    z += p[1];
  }
  const n = Math.max(pts.length, 1);
  return [x / n, z / n];
};
export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Area, positive when wound so that outward is (dz, −dx). PoolOutline.signedArea. */
export function signedArea(pts: XZ[]): number {
  if (!pts.length) return 0;
  const o = pts[0];
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = sub(pts[i], o);
    const b = sub(pts[(i + 1) % pts.length], o);
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

/** Whether a closed outline crosses itself. PoolOutline.crosses. */
export function crosses(pts: XZ[]): boolean {
  const n = pts.length;
  if (n <= 3) return false;
  const side = (a: XZ, b: XZ, c: XZ) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const lo = vmin(a, b);
    const hi = vmax(a, b);
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (Math.max(c[0], d[0]) < lo[0] || Math.min(c[0], d[0]) > hi[0] || Math.max(c[1], d[1]) < lo[1] || Math.min(c[1], d[1]) > hi[1]) continue;
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}

/** A closed outline with the points that don't change its shape dropped.
 *  PoolOutline.thinned: split at the point furthest from the first, then
 *  Douglas-Peucker each half. */
export function thinned(pts: XZ[], tolerance: number): XZ[] {
  if (pts.length <= 8) return pts;
  let far = 0;
  for (let i = 1; i < pts.length; i++) if (dist2(pts[i], pts[0]) > dist2(pts[far], pts[0])) far = i;
  const keep = (run: XZ[]): XZ[] => {
    if (run.length <= 2) return run;
    const a = run[0];
    const b = run[run.length - 1];
    const d = sub(b, a);
    const l = len2(d);
    let worst = 0;
    let at = 0;
    for (let i = 1; i < run.length - 1; i++) {
      const t = l > 1e-12 ? clamp(dot(sub(run[i], a), d) / l, 0, 1) : 0;
      const m = dist(run[i], add(a, mul(d, t)));
      if (m > worst) {
        worst = m;
        at = i;
      }
    }
    if (worst <= tolerance) return [a, b];
    return [...keep(run.slice(0, at + 1)).slice(0, -1), ...keep(run.slice(at))];
  };
  const one = keep(pts.slice(0, far + 1));
  const two = keep([...pts.slice(far), pts[0]]);
  return [...one.slice(0, -1), ...two.slice(0, -1)];
}

/** Even-odd point in polygon. PlanPath.contains / PoolWall.contains. */
export function contains(poly: XZ[], q: XZ): boolean {
  let hit = false;
  let j = poly.length - 1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
    j = i;
  }
  return hit;
}
