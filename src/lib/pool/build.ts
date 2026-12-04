// A pool built from its recipe, as far as the dashboard needs it: the
// outline to draw, the ground it covers, how the plan sheet draws it, and
// the numbers the estimate prices. These are exactly what the headset
// uploads with every pool (PoolEstimate.uploadFields: `estimate`, `cover`,
// `sheet`), so a pool made at the desk prices and prints the way one made
// in the yard does. Mirrors PoolArea.outline / building / groundCover,
// BlueprintPool and PoolEstimate in the app; pool-parity.json holds the two
// to each other.

import { feet, newFinish, type PoolFeature, type PoolRecipe } from "./design";
import { add, contains, dot, mul, sub, type XZ } from "./geom";
import { PoolOutline } from "./outline";
import { PoolPlacement, PoolSpa, SPA_BORDER } from "./placement";
import { areaSquareFeet, centre, levelHeight, vertexP } from "./recipe";
import type { PoolSheetJSON } from "@/lib/viewer/types";

/** The outline to build from, in the pool's frame: plan about its centre,
 *  heights about its level. null when there's no pool to build. */
export function outlineOf(pool: PoolRecipe): PoolOutline | null {
  const c = centre(pool);
  const level = levelHeight(pool);
  return PoolOutline.make(
    pool.vertices.map((v) => ({ p: sub(vertexP(v), c), smooth: !!v.smooth, ground: v.positionY - level })),
    (pool.finish ?? newFinish()).borderWidth,
    pool.edge ?? "smooth",
  );
}

/** Everything its shape follows from. null when there's no pool to build. */
export function building(pool: PoolRecipe): { outline: PoolOutline; placement: PoolPlacement | null; features: PoolFeature[] } | null {
  const outline = outlineOf(pool);
  if (!outline) return null;
  const placement = PoolPlacement.make(pool);
  return { outline, placement, features: placement ? pool.features ?? [] : [] };
}

/** The ground it takes up, in local plan: out to the edge of its coping,
 *  and each hot tub's stone. A surface traced across it isn't priced under
 *  any of this. */
export function groundCover(pool: PoolRecipe): XZ[][] {
  const b = building(pool);
  if (!b) return [];
  const out = [b.outline.footprint(b.outline.border)];
  if (b.placement) {
    for (const f of b.features) if (f.kind === "spa") out.push(new PoolSpa(f, b.placement.frame(f)).ring(SPA_BORDER));
  }
  const c = centre(pool);
  return out.map((r) => r.map((p) => add(p, c)));
}

/** One pool as the plan sheet draws it, in local plan (metres). BlueprintPool. */
export type BlueprintPool = {
  /** The coping's outer edge. */
  stone: XZ[];
  water: XZ[];
  /** Steps, benches and baja shelves: each flat top, lowest and widest first. */
  ledges: XZ[][];
  spas: { stone: XZ[]; water: XZ[]; middle: XZ }[];
  /** Where its name goes. */
  middle: XZ;
  /** Metres of water, shallowest and deepest. */
  shallow: number;
  deep: number;
};

/** "POOL · 3' 6"–6' DEEP", or one depth for a flat floor. */
export function poolLabel(shallow: number, deep: number): string {
  const a = feet(shallow);
  const b = feet(deep);
  return "POOL · " + (a === b ? a : `${a}–${b}`) + " DEEP";
}

export function blueprintPool(pool: PoolRecipe): BlueprintPool | null {
  const b = building(pool);
  if (!b) return null;
  const c = centre(pool);
  const o = b.outline;
  const local = (pts: XZ[]) => pts.map((p) => add(p, c));
  const wall = o.points.map((q) => q.p);
  const ledges: XZ[][] = [];
  const spas: BlueprintPool["spas"] = [];
  let shallow = pool.depthMeters;
  let deep = pool.depthMeters;
  const placement = b.placement;
  if (placement) {
    for (const f of b.features) {
      if (f.kind === "spa") {
        const s = new PoolSpa(f, placement.frame(f));
        spas.push({ stone: local(s.ring(SPA_BORDER)), water: local(s.ring(0)), middle: add(s.middle, c) });
      } else {
        for (const l of placement.layers(f)) ledges.push(local(l.outline));
      }
    }
    // The floor runs one way; its depth is read along that line.
    const axis = placement.floor.direction;
    let low = Number.MAX_VALUE;
    let high = -low;
    for (const p of placement.wall.points) {
      const v = dot(p, axis);
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
    const depths = Array.from({ length: 33 }, (_, k) => placement.floor.depth(mul(axis, low + ((high - low) * k) / 32)));
    shallow = Math.min(...depths);
    deep = Math.max(...depths);
  }
  // The middle of the water, or its centre when a bend puts that outside.
  const mid = mul(wall.reduce((m, p) => add(m, p), [0, 0] as XZ), 1 / Math.max(wall.length, 1));
  return {
    stone: local(o.footprint(o.border)),
    water: local(wall),
    ledges,
    spas,
    middle: add(contains(wall, mid) ? mid : [0, 0], c),
    shallow,
    deep,
  };
}

/** What a pool comes to on the estimate: square feet of water, and how many
 *  of each add-on. A spillway counts only on a hot tub that stands above
 *  the pool. PoolEstimate.init. */
export function poolEstimate(pool: PoolRecipe) {
  const counts = { steps: 0, bench: 0, baja: 0, spa: 0, spillway: 0 };
  for (const f of pool.features ?? []) {
    counts[f.kind] += 1;
    if (f.kind === "spa" && f.spills && f.raised > 0.1) counts.spillway += 1;
  }
  return { waterSquareFeet: pool.vertices.length >= 3 ? areaSquareFeet(pool) : 0, ...counts };
}

/** A millimetre is plenty, and keeps the upload small. */
const mm = (v: number) => Math.round(v * 1000) / 1000 + 0;
const point = (q: XZ): number[] => [mm(q[0]), mm(q[1])];
const ring = (pts: XZ[]) => pts.map(point);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The block a pool carries alongside its recipe, for the dashboard's
 *  estimate and plan sheet: the same fields the headset uploads. */
export function uploadFields(pool: PoolRecipe): { estimate: ReturnType<typeof poolEstimate>; cover: number[][][]; sheet?: PoolSheetJSON } {
  const e = poolEstimate(pool);
  const out: { estimate: ReturnType<typeof poolEstimate>; cover: number[][][]; sheet?: PoolSheetJSON } = {
    estimate: { ...e, waterSquareFeet: round2(e.waterSquareFeet) },
    cover: groundCover(pool).map(ring),
  };
  const s = blueprintPool(pool);
  if (s) {
    out.sheet = {
      stone: ring(s.stone),
      water: ring(s.water),
      ledges: s.ledges.map(ring),
      spas: s.spas.map((x) => ({ stone: ring(x.stone), water: ring(x.water), middle: point(x.middle) })),
      middle: point(s.middle),
      label: poolLabel(s.shallow, s.deep),
    };
  }
  return out;
}
