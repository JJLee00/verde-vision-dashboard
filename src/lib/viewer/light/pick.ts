// Which house a line of sight meets, and where on it: for clicking a house,
// and for putting doors and windows on its walls. Scene feet in and out.

import { SIZES, standing, wallsOf, type HouseLooks, type Opening, type OpeningKind, type Wall } from "@/lib/house/look";
import type { Scene } from "../scene";
import { slopesOf, wallTop } from "./house";
import { cross, dot, sub, type V3 } from "./mesh";
import { buildingsOf, FT } from "./yard";

export type House = {
  id: string;
  walls: Wall[];
  /** Metres. */
  top: number;
  slopes: V3[][];
  openings: (Opening & { index: number })[];
};
/** A spot on a house. `wall` is null on its roof; `at` is metres along the
 *  wall and `up` metres off the ground. `far` is feet from the eye. */
export type HouseSpot = { house: House; wall: number | null; at: number; up: number; far: number };

/** The houses in a scene, ready to be asked about. */
export const housesOf = (s: Pick<Scene, "features">, looks: HouseLooks | null | undefined): House[] =>
  buildingsOf(s, [0, 0], looks)
    .filter((b) => b.id)
    .map((b) => {
      const walls = wallsOf(b.outline);
      return { id: b.id.toLowerCase(), walls, top: wallTop(b), slopes: slopesOf(b), openings: standing(walls, b.look.openings) };
    });

/** The nearest spot on any of them along a ray, or null. */
export function houseAt(houses: House[], eye: number[], dir: number[]): HouseSpot | null {
  const o = eye.map((v) => v * FT) as V3;
  const d = dir as V3;
  let best: HouseSpot | null = null;
  const take = (house: House, wall: number | null, at: number, up: number, t: number) => {
    if (t > 1e-3 && (!best || t / FT < best.far)) best = { house, wall, at, up, far: t / FT };
  };
  for (const house of houses) {
    house.walls.forEach((w, i) => {
      const q = d[0] * w.out[0] + d[2] * w.out[1];
      if (q > -1e-6) return;
      const t = ((w.a[0] - o[0]) * w.out[0] + (w.a[1] - o[2]) * w.out[1]) / q;
      const [x, y, z] = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
      const at = (x - w.a[0]) * w.u[0] + (z - w.a[1]) * w.u[1];
      if (at >= 0 && at <= w.len && y > -0.25 && y < house.top) take(house, i, at, y, t);
    });
    for (const face of house.slopes) {
      if (face.length < 3) continue;
      // Whichever way its corners run, and whichever side is seen.
      const n = newell(face);
      const q = dot(n, d);
      if (Math.abs(q) < 1e-9) continue;
      const t = dot(sub(face[0], o), n) / q;
      const p: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
      if (inside(face, n, p)) take(house, null, 0, p[1], t);
    }
  }
  return best;
}

const newell = (f: V3[]): V3 => {
  let n: V3 = [0, 0, 0];
  for (let i = 1; i + 1 < f.length; i++) {
    const c = cross(sub(f[i], f[0]), sub(f[i + 1], f[0]));
    n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]];
  }
  return n;
};

/** Inside a flat shape, seen along its own steepest axis. */
function inside(f: V3[], n: V3, p: V3) {
  const a = [0, 1, 2].reduce((m, i) => (Math.abs(n[i]) > Math.abs(n[m]) ? i : m), 0);
  const [u, v] = [(a + 1) % 3, (a + 2) % 3];
  let on = false;
  for (let i = 0, j = f.length - 1; i < f.length; j = i++) {
    const [A, B] = [f[i], f[j]];
    if (A[v] > p[v] !== B[v] > p[v] && p[u] < ((B[u] - A[u]) * (p[v] - A[v])) / (B[v] - A[v]) + A[u]) on = !on;
  }
  return on;
}

/** The door or window at a spot, or null. */
export const openingAt = (s: HouseSpot | null) =>
  (s?.wall != null &&
    s.house.openings.find((o) => {
      const k = SIZES[o.kind];
      return o.wall === s.wall && Math.abs(o.at - s.at) < k.wide / 2 + 0.03 && s.up > k.foot - 0.05 && s.up < k.top + 0.05;
    })) ||
  null;

/** An opening's corners, bottom left round to top left, in scene feet. */
export function cornersOf(w: Wall, kind: OpeningKind, at: number): V3[] {
  const k = SIZES[kind];
  const h = k.wide / 2;
  return ([[-h, k.foot], [h, k.foot], [h, k.top], [-h, k.top]] as const).map(([x, y]): V3 => [
    (w.a[0] + w.u[0] * (at + x) + w.out[0] * 0.02) / FT,
    y / FT,
    (w.a[1] + w.u[1] * (at + x) + w.out[1] * 0.02) / FT,
  ]);
}
