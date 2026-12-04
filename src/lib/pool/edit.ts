// What the pool builder does to a pool, a button or a drag at a time. Mirrors
// PoolBuilder.swift and AppModel's pool edits in the app: the same steps,
// the same limits, the same refusals, so a pool built at the desk is one the
// headset's builder could have made. Pure: each hands back a new recipe.

import {
  BORDER_RANGE,
  FLOOR_RANGE,
  FLOOR_STEP,
  FOOT,
  INCH,
  SPILLWAY_WIDTHS,
  feet,
  floorDeepest,
  inches,
  kindTitle,
  newFeature,
  newFinish,
  newFloor,
  rampOf,
  spotOf,
  type FeatureKind,
  type FeatureShape,
  type PoolFeature,
  type PoolFinish,
  type PoolRecipe,
  type PoolStep,
  type Spillway,
} from "./design";
import { add, vmax, vmin, type XZ } from "./geom";
import { outlineOf } from "./build";
import { PoolPlacement } from "./placement";
import { areaSquareFeet, sameOutline } from "./recipe";
import { longTurn, refit } from "./shapes";

/** Said when an outline can't be built from. PoolArea.unbuildable. */
export const UNBUILDABLE = "That outline crosses itself or is too small for a pool";
/** Said when a feature won't go anywhere. PoolBuilder.full. */
export const NO_ROOM = "No room for it here";

export type Edit = { pool: PoolRecipe } | { refused: string };

/**
 * Every change to a pool goes through here, as every change on the headset
 * goes through AppModel.change(pool:): the floor's deepest is its depth, an
 * outline that can't be built is refused, and when the wall changed,
 * everything on it is put back against it.
 */
export function changed(before: PoolRecipe, change: (p: PoolRecipe) => PoolRecipe): Edit {
  let after = change(before);
  if (after.floor) after = { ...after, depthMeters: floorDeepest(after.floor) };
  if (!outlineOf(after)) return { refused: UNBUILDABLE };
  if (!sameOutline(after, before)) after = refit(after);
  return { pool: after };
}

/** Opening one traced before there was a builder: the parts it's missing
 *  start out saying what it already is. PoolBuilder.edit. */
export function readied(pool: PoolRecipe): PoolRecipe {
  if (pool.floor) return pool;
  return { ...pool, floor: { ...newFloor(), profile: "flat", shallow: pool.depthMeters }, turn: pool.turn ?? longTurn(pool) };
}

/** The tab it opens on: where an unfinished one was left, else its finish. */
export const openingTab = (pool: PoolRecipe): PoolStep => pool.reached ?? 4;

/** Whether it stands empty: unfinished, or open on anything but its finish. */
export const isBare = (pool: PoolRecipe, open: { id: string; tab: PoolStep } | null) =>
  open && open.id === pool.id ? open.tab !== 4 : pool.reached != null;

/** Open on its finish: tiled and plastered, but no water until Done. */
export const isDry = (pool: PoolRecipe, open: { id: string; tab: PoolStep } | null) => open?.id === pool.id && open.tab === 4;

// ── The outline ─────────────────────────────────────────────────────────────

export function toggleCurve(pool: PoolRecipe, id: string): PoolRecipe {
  return { ...pool, vertices: pool.vertices.map((v) => (v.id === id ? { ...v, smooth: v.smooth ? null : true } : v)) };
}

/** A point taken out; a pool keeps three at least. */
export function removePoint(pool: PoolRecipe, id: string): PoolRecipe {
  if (pool.vertices.length <= 3) return pool;
  return { ...pool, vertices: pool.vertices.filter((v) => v.id !== id) };
}

// ── The floor ───────────────────────────────────────────────────────────────

/** Presses of a depth: half a foot each, within the floor's range. */
export function deepened(pool: PoolRecipe, deep: boolean, presses: number): PoolRecipe {
  const f = pool.floor;
  if (!f) return pool;
  const moved = (v: number) => {
    const n = Math.round(v / FLOOR_STEP) + presses;
    return Math.min(Math.max(n * FLOOR_STEP, FLOOR_RANGE[0]), FLOOR_RANGE[1]);
  };
  return { ...pool, floor: deep ? { ...f, deep: moved(f.deep) } : { ...f, shallow: moved(f.shallow) } };
}

/** The shallow and deep ends the other way round. */
export function swapEnds(pool: PoolRecipe): PoolRecipe {
  const placement = PoolPlacement.make(pool);
  if (!placement || !pool.floor) return pool;
  const ends = PoolPlacement.ends(pool, placement.wall);
  const c = placement.centre;
  return {
    ...pool,
    floor: { ...pool.floor, shallowAt: spotOf(add(ends.deep.p, c)), deepAt: spotOf(add(ends.shallow.p, c)) },
  };
}

/**
 * Where the floor starts to fall (`end` false) or stops falling, slid to `t`,
 * a share of the side view from the shallow end. Of a deep middle, either
 * half moves both. Whole feet from the end, a foot apart. PoolBuilder.slideDrop.
 */
export function slidDrop(pool: PoolRecipe, end: boolean, t: number): PoolRecipe {
  const f = pool.floor;
  const placement = PoolPlacement.make(pool);
  if (!f || f.profile === "flat" || !placement) return pool;
  const run = placement.floor.run;
  const middle = f.profile === "middle";
  const length = run * (middle ? 0.5 : 1);
  const along = Math.min(Math.max(middle ? 2 * Math.min(t, 1 - t) : t, 0), 1);
  const at = Math.min((Math.round((along * length) / FOOT) * FOOT) / length, 1);
  const gap = Math.min(FOOT / length, 0.5);
  let [lo, hi] = rampOf(f);
  if (end) hi = Math.min(Math.max(at, lo + gap), 1);
  else lo = Math.max(Math.min(at, hi - gap), 0);
  const [was0, was1] = rampOf(f);
  if (lo === was0 && hi === was1) return pool;
  return { ...pool, floor: { ...f, drop: [lo, hi] } };
}

/** Square feet of water, and gallons, about. PoolBuilder.Stats. */
export function poolStats(pool: PoolRecipe): { squareFeet: number; gallons: number } | null {
  const placement = PoolPlacement.make(pool);
  if (!placement) return null;
  const area = areaSquareFeet(pool);
  // Water in it, a foot square at a time.
  const cell = 0.3;
  const pts = placement.wall.points;
  const low = pts.reduce(vmin, pts[0]);
  const high = pts.reduce(vmax, pts[0]);
  let sum = 0;
  let n = 0;
  for (let x = low[0] + cell / 2; x < high[0]; x += cell) {
    for (let z = low[1] + cell / 2; z < high[1]; z += cell) {
      if (!placement.wall.contains([x, z])) continue;
      sum += placement.floor.depth([x, z]);
      n++;
    }
  }
  const depth = n > 0 ? sum / n / FOOT : 0;
  return { squareFeet: area, gallons: Math.round((area * depth * 7.48) / 100) * 100 };
}

// ── Features ────────────────────────────────────────────────────────────────

/** A new one, landed where it would go by itself; refused when there's no
 *  room. PoolBuilder.made / add. */
export function addFeature(pool: PoolRecipe, kind: FeatureKind, shape: FeatureShape, id?: string): Edit & { id?: string } {
  const placement = PoolPlacement.make(pool);
  if (!placement) return { refused: UNBUILDABLE };
  const from = PoolPlacement.start(kind, pool, placement.wall);
  const f = newFeature(kind, shape, add(from.p, placement.centre), id);
  const set = placement.settle(f, from.s, pool.features ?? []);
  if (!set) return { refused: NO_ROOM };
  return { pool: { ...pool, features: [...(pool.features ?? []), set.f] }, id: set.f.id };
}

export function removeFeature(pool: PoolRecipe, id: string): PoolRecipe {
  const rest = (pool.features ?? []).filter((f) => f.id !== id);
  return { ...pool, features: rest.length ? rest : null };
}

/** One feature's numbers changed. It stays where it is, or against whatever
 *  it now reaches; refused if it would run into another. PoolBuilder.tune. */
export function tuned(pool: PoolRecipe, id: string, change: (f: PoolFeature) => PoolFeature): Edit {
  const placement = PoolPlacement.make(pool);
  const features = pool.features ?? [];
  const i = features.findIndex((f) => f.id === id);
  if (!placement || i < 0) return { pool };
  const f = placement.resettled(change(features[i]));
  if (JSON.stringify(f) === JSON.stringify(features[i])) return { pool };
  const other = placement.blocker(f, features);
  if (other) return { refused: `That runs into the ${kindTitle(other.kind).toLowerCase()}` };
  return { pool: { ...pool, features: features.map((g, k) => (k === i ? f : g)) } };
}

/** One press of a dial: a whole number of presses from zero, so values land
 *  on round ones. PoolBuilder.nudge. */
export function nudged(value: number, step: number, range: [number, number]): number {
  const presses = Math.round(value / Math.abs(step)) + (step > 0 ? 1 : -1);
  return Math.min(Math.max(presses * Math.abs(step), range[0]), range[1]);
}

/** Slid along the wall to the place nearest `q` (local plan), less how far
 *  from its middle it was held. null when it doesn't fit there. */
export function slidFeature(
  pool: PoolRecipe,
  id: string,
  q: XZ,
  grab = 0
): { pool: PoolRecipe; note: string } | null {
  const placement = PoolPlacement.make(pool);
  const features = pool.features ?? [];
  const f = features.find((g) => g.id === id);
  if (!placement || !f) return null;
  const s = placement.wall.nearest([q[0] - placement.centre[0], q[1] - placement.centre[1]]).s + grab;
  const set = placement.settle(f, s, features);
  if (!set) return null;
  return { pool: { ...pool, features: features.map((g) => (g.id === id ? set.f : g)) }, note: set.landing.note };
}

/** A feature's dials: what each is called, what it changes, by how much and
 *  within what. PoolFeatureDials. */
export type Dial = {
  name: string;
  title: string;
  value: number;
  say: (v: number) => string;
  step: number;
  range: [number, number];
  set: (f: PoolFeature, v: number) => PoolFeature;
};

export function featureDials(f: PoolFeature): Dial[] {
  const ft = feet;
  const ins = inches;
  const dial = (
    name: string,
    title: string,
    key: "length" | "reach" | "under" | "raised",
    step: number,
    range: [number, number],
    say: (v: number) => string
  ): Dial => ({ name, title, value: f[key], say, step, range, set: (g, v) => ({ ...g, [key]: v }) });
  switch (f.kind) {
    case "steps":
      return [
        ...(!(f.corner != null && f.shape === "straight")
          ? [dial("width", f.shape === "rounded" ? "Width across" : "Width", "length", FOOT, [3 * FOOT, 30 * FOOT], ft)]
          : []),
        dial("tread", "Step depth", "reach", INCH, [10 * INCH, 24 * INCH], ins),
      ];
    case "baja":
      return [
        ...(f.shape !== "whole" ? [dial("length", f.shape === "rounded" ? "Across" : "Length", "length", FOOT, [4 * FOOT, 30 * FOOT], ft)] : []),
        ...(f.shape !== "rounded" ? [dial("reach", "How far out", "reach", FOOT, [3 * FOOT, 14 * FOOT], ft)] : []),
        dial("under", "Water over it", "under", INCH, [4 * INCH, 20 * INCH], ins),
      ];
    case "bench":
      return [
        dial("length", f.shape === "rounded" ? "Across" : "Length", "length", FOOT, [3 * FOOT, 60 * FOOT], ft),
        ...(f.shape !== "rounded" ? [dial("seat", "Seat width", "reach", 2 * INCH, [12 * INCH, 36 * INCH], ins)] : []),
        dial("under", "Under water", "under", INCH, [8 * INCH, 30 * INCH], ins),
      ];
    case "spa":
      return [
        dial("size", "Size", "length", FOOT / 2, [5 * FOOT, 10 * FOOT], ft),
        dial("raised", "Raised", "raised", 6 * INCH, [0, 36 * INCH], (v) => (v < 0.01 ? "Flush" : ins(v))),
      ];
  }
}

/** Steps: how many, set by their height. PoolFeatureDials.count. */
export function withStepCount(pool: PoolRecipe, f: PoolFeature, n: number): PoolFeature {
  const placement = PoolPlacement.make(pool);
  return placement ? { ...f, rise: placement.riseFor(n, f) } : f;
}

/** How much of a tub's front the openings may spread over, and the widest
 *  each sheet can be. PoolFeature.Spillway. */
export function widestSpill(style: Spillway, across: number, round: boolean): number {
  const span = round ? across * 1.1 : across - 0.2;
  const [least, most] = SPILLWAY_WIDTHS[style].range;
  if (style === "sheet") return Math.max(Math.min(most, span - 0.1), least);
  if (style === "three") return Math.max(Math.min(most, (span - 0.3) / 3), least);
  return span;
}

/** A spillway dial's press: half a foot for one sheet, two inches for three. */
export function spillWidthPressed(f: PoolFeature, by: number): PoolFeature {
  const style = f.spillway ?? "sheet";
  if (style === "front") return f;
  const least = SPILLWAY_WIDTHS[style].range[0];
  const most = widestSpill(style, f.length, f.shape !== "square");
  const now = Math.min(Math.max(f.spillWidth ?? SPILLWAY_WIDTHS[style].width, least), most);
  const step = style === "sheet" ? 6 * INCH : 2 * INCH;
  const presses = Math.round(now / step) + (by > 0 ? 1 : -1);
  return { ...f, spillWidth: Math.min(Math.max(presses * step, least), most) };
}

// ── The finish ──────────────────────────────────────────────────────────────

export function finished(pool: PoolRecipe, change: (f: PoolFinish) => PoolFinish): PoolRecipe {
  return { ...pool, finish: change(pool.finish ?? newFinish()) };
}

/** Two inches a press. */
export function borderPressed(f: PoolFinish, by: number): PoolFinish {
  const w = (Math.round(f.borderWidth / (2 * INCH)) + by) * 2 * INCH;
  return { ...f, borderWidth: Math.min(Math.max(w, BORDER_RANGE[0]), BORDER_RANGE[1]) };
}
