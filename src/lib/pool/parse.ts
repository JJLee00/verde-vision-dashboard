// A pool recipe from outside — the browser's draft, a stored plan — checked
// and rebuilt field by field, keeping only what a pool is. Read the way the
// headset reads one (PoolArea.init(from:)): the id, outline and depth must be
// sound; any other part that isn't is left out rather than losing the pool.

import {
  BORDER_RANGE,
  FEATURE_KINDS,
  FLOOR_RANGE,
  type FeatureKind,
  type FeatureShape,
  type PoolFeature,
  type PoolFinish,
  type PoolFloor,
  type PoolRecipe,
  type PoolShape,
  type PoolStep,
  type PoolVertex,
} from "./design";
import { outlineOf } from "./build";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_POOLS = 20;
const MAX_VERTICES = 200;
const MAX_FEATURES = 30;
/** Plan metres: a pool this far from the origin is a stray, not a yard. */
const REACH = 1000;

type Raw = Record<string, unknown>;
const obj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const within = (v: unknown, lo: number, hi: number): v is number => num(v) && v >= lo && v <= hi;
const oneOf = <T extends string>(v: unknown, options: readonly T[]): v is T => typeof v === "string" && (options as readonly string[]).includes(v);

const SHAPES: readonly PoolShape[] = ["rectangle", "kidney", "ell", "oval", "freeform", "custom", "freehand"];
const SPOT = (v: unknown) => (obj(v) && within(v.x, -REACH, REACH) && within(v.z, -REACH, REACH) ? { x: v.x, z: v.z } : undefined);

function floorOf(v: unknown): PoolFloor | undefined {
  if (!obj(v)) return undefined;
  if (!oneOf(v.profile, ["flat", "slope", "middle"] as const)) return undefined;
  if (!within(v.shallow, FLOOR_RANGE[0] - 0.01, FLOOR_RANGE[1] + 0.01) || !within(v.deep, FLOOR_RANGE[0] - 0.01, FLOOR_RANGE[1] + 0.01)) return undefined;
  const f: PoolFloor = {
    profile: v.profile,
    shallow: v.shallow,
    deep: v.deep,
    grade: oneOf(v.grade, ["gentle", "medium", "steep"] as const) ? v.grade : "medium",
  };
  if (Array.isArray(v.drop) && within(v.drop[0], 0, 1) && within(v.drop[1], 0, 1) && v.drop[0] < v.drop[1]) f.drop = [v.drop[0], v.drop[1]];
  const shallowAt = SPOT(v.shallowAt);
  const deepAt = SPOT(v.deepAt);
  if (shallowAt) f.shallowAt = shallowAt;
  if (deepAt) f.deepAt = deepAt;
  return f;
}

function featureOf(v: unknown): PoolFeature | undefined {
  if (!obj(v) || typeof v.id !== "string" || !UUID.test(v.id)) return undefined;
  const kind = FEATURE_KINDS.find((k) => k.kind === v.kind);
  if (!kind || !oneOf(v.shape, ["straight", "rounded", "wall", "whole", "square"] as const)) return undefined;
  const at = SPOT(v.at);
  if (!at) return undefined;
  const size = (x: unknown, hi = 30) => (within(x, 0, hi) ? x : 0);
  const f: PoolFeature = {
    id: v.id.toUpperCase(),
    kind: kind.kind as FeatureKind,
    shape: v.shape as FeatureShape,
    at,
    corner: typeof v.corner === "string" && UUID.test(v.corner) ? v.corner.toUpperCase() : null,
    length: size(v.length, 60),
    reach: size(v.reach),
    under: size(v.under, 2),
    rise: size(v.rise, 2),
    stepsDown: Number.isInteger(v.stepsDown) && within(v.stepsDown, 0, 9) ? (v.stepsDown as number) : 0,
    raised: size(v.raised, 3),
    sits: oneOf(v.sits, ["outside", "edge", "inside"] as const) ? v.sits : "edge",
    spills: v.spills !== false,
  };
  if (!(f.length > 0)) return undefined;
  if (oneOf(v.spillway, ["sheet", "three", "front"] as const)) f.spillway = v.spillway;
  if (within(v.spillWidth, 0, 5)) f.spillWidth = v.spillWidth;
  // "gentle" is how 1.1 builds before Trickle wrote the trickle.
  if (oneOf(v.flow, ["trickle", "full"] as const)) f.flow = v.flow;
  if (oneOf(v.edge, ["sharp", "smooth"] as const)) f.edge = v.edge;
  return f;
}

function finishOf(v: unknown): PoolFinish | undefined {
  if (!obj(v)) return undefined;
  if (!oneOf(v.pebble, ["white", "aqua", "blueGrey", "deepBlue", "black", "sand"] as const)) return undefined;
  if (!oneOf(v.tile, ["cobalt", "sea", "slate", "white", "bronze"] as const)) return undefined;
  if (!oneOf(v.border, ["travertine", "sandstone", "concrete", "charcoal"] as const)) return undefined;
  return {
    pebble: v.pebble,
    tile: v.tile,
    border: v.border,
    ...(typeof v.materialVersion === "number" && Number.isSafeInteger(v.materialVersion) ? {materialVersion:v.materialVersion} : {}),
    ...(typeof v.copingID === "string" && v.copingID.length <= 128 ? {copingID:v.copingID} : {}),
    ...(typeof v.copingProfile === "string" && v.copingProfile.length <= 64 ? {copingProfile:v.copingProfile} : {}),
    borderWidth: within(v.borderWidth, BORDER_RANGE[0] - 0.001, BORDER_RANGE[1] + 0.001) ? v.borderWidth : 12 * 0.0254,
    tiledSteps: v.tiledSteps !== false,
  };
}

/** One pool, or a reason it isn't one. */
export function poolOf(v: unknown): PoolRecipe | string {
  if (!obj(v) || typeof v.id !== "string" || !UUID.test(v.id)) return "A pool has a bad id.";
  if (!Array.isArray(v.vertices) || v.vertices.length < 3 || v.vertices.length > MAX_VERTICES) return "A pool has a bad outline.";
  const vertices: PoolVertex[] = [];
  for (const q of v.vertices) {
    if (!obj(q) || typeof q.id !== "string" || !UUID.test(q.id)) return "A pool has a bad corner.";
    if (!within(q.positionX, -REACH, REACH) || !within(q.positionZ, -REACH, REACH) || !within(q.positionY, -100, 100)) {
      return "A corner of a pool landed far from the rest. Check for a stray click.";
    }
    vertices.push({
      id: q.id.toUpperCase(),
      positionX: q.positionX,
      positionY: q.positionY,
      positionZ: q.positionZ,
      ...(q.smooth === true ? { smooth: true } : {}),
      ...(q.heightPending === true ? { heightPending: true } : {}),
    });
  }
  if (!within(v.depthMeters, 0.1, 5)) return "A pool has a bad depth.";
  const pool: PoolRecipe = { id: v.id.toUpperCase(), vertices, depthMeters: v.depthMeters };
  if (typeof v.datumVertexID === "string" && vertices.some((q) => q.id === (v.datumVertexID as string).toUpperCase())) {
    pool.datumVertexID = v.datumVertexID.toUpperCase();
  }
  if (oneOf(v.shape, SHAPES)) pool.shape = v.shape;
  if (within(v.turn, -1000, 1000)) pool.turn = v.turn;
  if (oneOf(v.edge, ["sharp", "smooth"] as const)) pool.edge = v.edge;
  const floor = floorOf(v.floor);
  if (floor) pool.floor = floor;
  if (Array.isArray(v.features)) {
    const features = v.features.slice(0, MAX_FEATURES).map(featureOf).filter((f): f is PoolFeature => !!f);
    if (features.length) pool.features = features;
  }
  const finish = finishOf(v.finish);
  if (finish) pool.finish = finish;
  if (Number.isInteger(v.reached) && within(v.reached, 1, 4)) pool.reached = v.reached as PoolStep;
  if (!outlineOf(pool)) return "A pool's outline crosses itself or is too small. Drag its corners apart.";
  return pool;
}

/** Every pool, or the first reason one isn't. */
export function poolsOf(raw: unknown): PoolRecipe[] | string {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_POOLS) return "The plan has too many pools.";
  const seen = new Set<string>();
  const out: PoolRecipe[] = [];
  for (const v of raw) {
    const p = poolOf(v);
    if (typeof p === "string") return p;
    if (seen.has(p.id)) return "Two pools have the same id.";
    seen.add(p.id);
    out.push(p);
  }
  return out;
}
