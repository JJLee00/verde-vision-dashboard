// What follows straight from a pool's recipe, without building it: where
// its own frame sits, how big it is, its outline with the curves in.
// Mirrors the derived values of PoolArea.swift and PoolShapes.swift.

import type { PoolRecipe } from "./design";
import { curveFlatten } from "./outline";
import { add, dist, mul, rotated, signedArea, sub, vmax, vmin, type XZ } from "./geom";

export const vertexP = (v: { positionX: number; positionZ: number }): XZ => [v.positionX, v.positionZ];

/** Where the pool's own frame sits in local plan: the mean of its corners. */
export function centre(pool: PoolRecipe): XZ {
  if (!pool.vertices.length) return [0, 0];
  let s: XZ = [0, 0];
  for (const v of pool.vertices) s = add(s, vertexP(v));
  return mul(s, 1 / pool.vertices.length);
}

/** The height the coping sits at. A datum that no longer matches a corner
 *  falls back to the highest. */
export function levelHeight(pool: PoolRecipe): number {
  const datum = pool.datumVertexID ? pool.vertices.find((v) => v.id === pool.datumVertexID) : undefined;
  if (datum) return datum.positionY;
  return pool.vertices.length ? Math.max(...pool.vertices.map((v) => v.positionY)) : 0;
}

/** The outline with its curves filled in, in local plan. */
export function planOf(pool: PoolRecipe): XZ[] {
  return curveFlatten(pool.vertices.map(vertexP), pool.vertices.map((v) => !!v.smooth), true, 0.12, 96);
}

export const areaSquareFeet = (pool: PoolRecipe) => Math.abs(signedArea(planOf(pool))) * 10.7639;

export const depthFeet = (pool: PoolRecipe) => pool.depthMeters / 0.3048;

/** The outline's own length and width, and its middle, along its own axes. */
export function extent(pool: PoolRecipe): { size: XZ; middle: XZ } {
  const a = pool.turn ?? 0;
  const local = planOf(pool).map((p) => rotated(p, -a));
  if (!local.length) return { size: [0, 0], middle: [0, 0] };
  const low = local.reduce(vmin, local[0]);
  const high = local.reduce(vmax, local[0]);
  return { size: sub(high, low), middle: rotated(mul(add(low, high), 0.5), a) };
}

/** Nothing about the wall is different, whatever else is: moved or turned
 *  in one piece, its wall is the same wall. */
export function sameOutline(a: PoolRecipe, b: PoolRecipe): boolean {
  if (a.vertices.length !== b.vertices.length) return false;
  const p = a.vertices[0];
  const q = b.vertices[0];
  if (!p || !q) return true;
  const turned = (a.turn ?? 0) - (b.turn ?? 0);
  const c = Math.cos(turned);
  const s = Math.sin(turned);
  return a.vertices.every((v, i) => {
    const w = b.vertices[i];
    const d: XZ = [w.positionX - q.positionX, w.positionZ - q.positionZ];
    const want: XZ = [p.positionX + d[0] * c - d[1] * s, p.positionZ + d[0] * s + d[1] * c];
    return !!v.smooth === !!w.smooth && dist(want, vertexP(v)) < 1e-3;
  });
}
