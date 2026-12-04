// The outlines a pool can start from, and what can be done to a whole outline
// at once. A starting shape is only a set of points: once it's down it's the
// same pool a traced one is, every point free to move. Mirrors PoolShapes.swift.
//
// Everything here hands back a new recipe and leaves the one it was given
// alone, so React state can hold them.

import { FOOT, floorDeepest, newFloor, newId, spotOf, spotP, type PoolRecipe, type PoolShape, type PoolVertex, type PoolFeature } from "./design";
import { add, mul, rotated, sub, vmax, vmin, type XZ } from "./geom";
import { curveFlatten, curveRuns, PoolOutline } from "./outline";
import { PoolPlacement } from "./placement";
import { extent, levelHeight, vertexP } from "./recipe";
import { outlineOf } from "./build";

/** The ones that are set down whole, in the order they're offered. */
export const STARTING_SHAPES: PoolShape[] = ["rectangle", "kidney", "ell", "oval", "freeform", "custom"];

/** A traced pool is a custom one too, just drawn from nothing. */
export const SHAPE_TITLES: Record<PoolShape, string> = {
  rectangle: "Rectangle", kidney: "Kidney", ell: "L-shape", oval: "Oval", freeform: "Freeform", custom: "Custom", freehand: "Custom",
};

/** Length and width it's first set down at. */
export function shapeSize(shape: PoolShape): XZ {
  switch (shape) {
    case "rectangle": return [32 * FOOT, 16 * FOOT];
    case "kidney": return [32 * FOOT, 18 * FOOT];
    case "ell": return [34 * FOOT, 24 * FOOT];
    case "oval": return [30 * FOOT, 16 * FOOT];
    default: return [34 * FOOT, 20 * FOOT];
  }
}

/** Points in a unit square about the middle, and which curve. */
function unit(shape: PoolShape): [XZ, boolean][] {
  const all = (pts: XZ[], smooth: boolean) => pts.map((p): [XZ, boolean] => [p, smooth]);
  switch (shape) {
    case "rectangle":
      return all([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], false);
    case "ell":
      return all([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [0.08, 0.5], [0.08, 0.08], [-0.5, 0.08]], false);
    case "oval":
      return Array.from({ length: 8 }, (_, i): [XZ, boolean] => {
        const a = (i * Math.PI) / 4;
        return [[Math.cos(a) / 2, Math.sin(a) / 2], true];
      });
    case "kidney":
      return all([[-0.5, 0.02], [-0.36, -0.4], [-0.02, -0.2], [0.32, -0.5], [0.5, -0.02], [0.34, 0.42], [0, 0.5], [-0.36, 0.44]], true);
    case "custom":
      // Two rectangles, staggered: every corner square, so steps and
      // benches sit in any of them.
      return all([[-0.5, -0.5], [0.12, -0.5], [0.12, -0.16], [0.5, -0.16], [0.5, 0.5], [-0.12, 0.5], [-0.12, 0.16], [-0.5, 0.16]], false);
    default:
      return all([[-0.5, 0.02], [-0.36, -0.4], [-0.06, -0.3], [0.24, -0.5], [0.46, -0.2], [0.4, 0.18], [0.22, 0.48], [-0.08, 0.3], [-0.36, 0.46]], true);
  }
}

/** The outline's points about the origin, its length along x, filling
 *  `size` exactly once its curves are drawn. */
export function shapePoints(shape: PoolShape, size?: XZ): { p: XZ; smooth: boolean }[] {
  const s = size ?? shapeSize(shape);
  const pts = unit(shape).map(([p, smooth]) => ({ p: [p[0] * s[0], p[1] * s[1]] as XZ, smooth }));
  const drawn = curveFlatten(pts.map((q) => q.p), pts.map((q) => q.smooth), true, 0.12, 96);
  const low = drawn.reduce(vmin, drawn[0]);
  const high = drawn.reduce(vmax, drawn[0]);
  const middle = mul(add(low, high), 0.5);
  const fit: XZ = [s[0] / (high[0] - low[0]), s[1] / (high[1] - low[1])];
  return pts.map((q) => {
    const d = sub(q.p, middle);
    return { p: [d[0] * fit[0], d[1] * fit[1]] as XZ, smooth: q.smooth };
  });
}

/** What every pool that comes out of the builder starts as: square-edged,
 *  sloped, empty and unfinished. */
export function begin(pool: PoolRecipe): PoolRecipe {
  const floor = newFloor();
  return { ...pool, edge: "sharp", floor, depthMeters: floorDeepest(floor), reached: 1 };
}

/** A pool of a starting shape, its middle at `middle`, on level ground. */
export function placed(shape: PoolShape, middle: XZ, height: number, turn = 0, size?: XZ, id = newId()): PoolRecipe {
  const vertices: PoolVertex[] = shapePoints(shape, size).map((q) => {
    const p = add(middle, rotated(q.p, turn));
    return { id: newId(), positionX: p[0], positionY: height, positionZ: p[1], smooth: q.smooth ? true : null };
  });
  return begin({ id, vertices, depthMeters: 5 * FOOT, shape, turn });
}

/** Every point, and everything standing on the wall, put through `f`. */
function mapped(pool: PoolRecipe, f: (p: XZ) => XZ): PoolRecipe {
  const out: PoolRecipe = {
    ...pool,
    vertices: pool.vertices.map((v) => {
      const p = f(vertexP(v));
      return { ...v, positionX: p[0], positionZ: p[1] };
    }),
  };
  if (pool.floor) {
    out.floor = { ...pool.floor };
    if (pool.floor.shallowAt) out.floor.shallowAt = spotOf(f(spotP(pool.floor.shallowAt)));
    if (pool.floor.deepAt) out.floor.deepAt = spotOf(f(spotP(pool.floor.deepAt)));
  }
  if (pool.features) out.features = pool.features.map((g) => ({ ...g, at: spotOf(f(spotP(g.at))) }));
  return out;
}

export const moved = (pool: PoolRecipe, d: XZ) => mapped(pool, (p) => add(p, d));

/** Carried whole through a rigid move — every point, and everything standing
 *  on its wall, through `f`, which turns the plan by `a` — as the walk's fit
 *  carries a pool between the plan and the yard. */
export const carried = (pool: PoolRecipe, f: (p: XZ) => XZ, a: number): PoolRecipe => ({
  ...mapped(pool, f),
  turn: (pool.turn ?? 0) + a,
});

/** Lifted or lowered whole. The ground it was set down on goes with it. */
export const raised = (pool: PoolRecipe, h: number): PoolRecipe => ({
  ...pool,
  vertices: pool.vertices.map((v) => ({ ...v, positionY: v.positionY + h })),
});

export function rotatedBy(pool: PoolRecipe, a: number): PoolRecipe {
  const m = extent(pool).middle;
  return { ...mapped(pool, (p) => add(m, rotated(sub(p, m), a))), turn: (pool.turn ?? 0) + a };
}

/** The way a traced one runs. */
export function longTurn(pool: PoolRecipe): number {
  const o: PoolOutline | null = outlineOf(pool);
  if (!o) return 0;
  const axis = o.longAxis;
  return Math.atan2(axis[1], axis[0]);
}

export const SIZE_RANGE: [number, number] = [7 * FOOT, 60 * FOOT];

/** One foot longer or wider, or shorter or narrower. Always a whole foot
 *  afterwards. */
export function resized(pool: PoolRecipe, width: boolean, byFeet: number): PoolRecipe {
  const { size, middle: m } = extent(pool);
  const axis = width ? 1 : 0;
  const a = pool.turn ?? 0;
  if (!(size[axis] > 0.1)) return pool;
  const want = (Math.round(size[axis] / FOOT) + byFeet) * FOOT;
  const k = Math.min(Math.max(want, SIZE_RANGE[0]), SIZE_RANGE[1]) / size[axis];
  return mapped(pool, (p) => {
    const q = rotated(sub(p, m), -a);
    q[axis] *= k;
    return add(m, rotated(q, a));
  });
}

/** Another shape, in the same place and turned the same way. Everything on
 *  the wall goes to the same part of the new one. */
export function reshaped(pool: PoolRecipe, shape: PoolShape): PoolRecipe {
  const { size, middle: m } = extent(pool);
  const a = pool.turn ?? 0;
  const fresh = placed(shape, m, levelHeight(pool), a);
  const to = shapeSize(shape);
  const across = (p: XZ): XZ => {
    const q = rotated(sub(p, m), -a);
    return add(m, rotated([(q[0] / Math.max(size[0], 0.1)) * to[0], (q[1] / Math.max(size[1], 0.1)) * to[1]], a));
  };
  const out = mapped(pool, across);
  if (out.features) out.features = out.features.map((g) => ({ ...g, corner: null }));
  return { ...out, vertices: fresh.vertices, shape, datumVertexID: null };
}

function edgeRun(pool: PoolRecipe, i: number): XZ[] {
  return curveRuns(pool.vertices.map(vertexP), pool.vertices.map((v) => !!v.smooth), true, 0.12, 96)[i];
}

/** Halfway along the edge that leaves a point, round its curve. */
export function middleOfEdge(pool: PoolRecipe, i: number): XZ {
  const run = edgeRun(pool, i);
  return run.length > 2 ? run[Math.floor(run.length / 2)] : mul(add(run[0], run[1]), 0.5);
}

/** A point of the outline put somewhere, at the height it's at. One that
 *  comes `after` another is new, and curves if it's on a curve. */
export function put(pool: PoolRecipe, id: string, p: XZ, after?: string | null): PoolRecipe {
  const i = pool.vertices.findIndex((v) => v.id === id);
  if (i >= 0) {
    const vertices = [...pool.vertices];
    vertices[i] = { ...vertices[i], positionX: p[0], positionZ: p[1] };
    return { ...pool, vertices };
  }
  const j = after ? pool.vertices.findIndex((v) => v.id === after) : -1;
  if (j < 0) return pool;
  const a = pool.vertices[j];
  const b = pool.vertices[(j + 1) % pool.vertices.length];
  const vertices = [...pool.vertices];
  vertices.splice(j + 1, 0, {
    id, positionX: p[0], positionY: (a.positionY + b.positionY) / 2, positionZ: p[1],
    smooth: edgeRun(pool, j).length > 2 ? true : null,
  });
  return { ...pool, vertices };
}

/** Drawn into line with the points either side of it, along the pool's own
 *  length and width. */
export function squared(pool: PoolRecipe, p: XZ, beside: string, after?: string | null, within = 0.1): XZ {
  const v = pool.vertices;
  const n = v.length;
  const a = pool.turn ?? 0;
  let either: number[];
  const i = v.findIndex((q) => q.id === beside);
  const j = after ? v.findIndex((q) => q.id === after) : -1;
  if (i >= 0) either = [(i + n - 1) % n, (i + 1) % n];
  else if (j >= 0) either = [j, (j + 1) % n];
  else return p;
  const q = rotated(p, -a);
  // Curves line up with nothing.
  const others = either.filter((k) => v[k].smooth !== true).map((k) => rotated(vertexP(v[k]), -a));
  for (const axis of [0, 1]) {
    let near: XZ | null = null;
    for (const o of others) if (!near || Math.abs(o[axis] - q[axis]) < Math.abs(near[axis] - q[axis])) near = o;
    if (near && Math.abs(near[axis] - q[axis]) < within) q[axis] = near[axis];
  }
  return rotated(q, a);
}

/** Everything on the wall put back against it, after the wall has changed.
 *  What no longer fits beside the rest is left where it is. */
export function refit(pool: PoolRecipe): PoolRecipe {
  const placement = PoolPlacement.make(pool);
  if (!placement || !pool.features) return pool;
  const done: PoolFeature[] = [];
  for (const f of pool.features) {
    let g = f;
    if (!placement.wall.corner(f.corner)) g = { ...g, corner: null };
    if (!g.corner) g = placement.settle(g, placement.frame(g).s, done)?.f ?? g;
    done.push(g);
  }
  return { ...pool, features: done };
}

