// What a designer decides about a pool: its outline and how the builder's
// four tabs left it. Mirrors PoolArea.swift + PoolDesign.swift in the app,
// field for field, so a pool round-trips between the headset and the desk.
// Decisions only: every measurement that follows from them (how many steps
// fit, where a shelf meets a curved wall) is worked out from them, here and
// on the headset alike.
//
// Metres throughout, plan positions in LOCAL alignment coords (x, z).

import { stoneFor } from "./stone";
import type { XZ } from "./geom";

export const FOOT = 0.3048;
export const INCH = 0.0254;

/** Feet and inches, the way it's said on a job: 3' 6", 6', 9". PoolUnit.feet. */
export function feet(metres: number): string {
  const total = Math.round(metres / INCH);
  const f = Math.trunc(total / 12);
  const i = total % 12;
  if (f === 0) return `${i}"`;
  return i === 0 ? `${f}'` : `${f}' ${i}"`;
}

/** Inches, to the half. PoolUnit.inches. */
export function inches(metres: number): string {
  const halves = Math.round((metres / INCH) * 2);
  return `${Math.trunc(halves / 2)}` + (halves % 2 === 1 ? '½"' : '"');
}

// ── The recipe ─────────────────────────────────────────────────────────────

/** The builder's four tabs. PoolStep raw values. */
export const POOL_STEPS = [
  { step: 1, title: "Shape" },
  { step: 2, title: "Depth" },
  { step: 3, title: "Features" },
  { step: 4, title: "Finish" },
] as const;
export type PoolStep = 1 | 2 | 3 | 4;

export type PoolEdge = "sharp" | "smooth";

export type PoolShape = "rectangle" | "kidney" | "ell" | "oval" | "freeform" | "custom" | "freehand";

export type FloorProfile = "flat" | "slope" | "middle";
export type FloorGrade = "gentle" | "medium" | "steep";

/** A plan position. PoolSpot. */
export type PoolSpot = { x: number; z: number };
export const spotP = (s: PoolSpot): XZ => [s.x, s.z];
export const spotOf = (p: XZ): PoolSpot => ({ x: p[0], z: p[1] });

export type PoolFloor = {
  profile: FloorProfile;
  /** Water at the shallow end, and everywhere in a flat pool. */
  shallow: number;
  deep: number;
  /** Where the fall starts and stops when nothing's been slid. */
  grade: FloorGrade;
  /** Where the fall starts and stops, slid by hand: shares of the way from
   *  the shallow end (of a deep middle, from either end to the middle).
   *  null is the grade's. Encoded as [lower, upper], as Swift writes a
   *  ClosedRange. */
  drop?: [number, number] | null;
  /** Where on the wall each end is. null is the pool's own two ends. */
  shallowAt?: PoolSpot | null;
  deepAt?: PoolSpot | null;
};

export const GRADE_RAMP: Record<FloorGrade, [number, number]> = {
  gentle: [0.05, 0.95],
  medium: [0.28, 0.72],
  steep: [0.38, 0.62],
};

export const FLOOR_RANGE: [number, number] = [1.5 * FOOT, 10 * FOOT];
export const FLOOR_STEP = 0.5 * FOOT;

export const newFloor = (): PoolFloor => ({ profile: "slope", shallow: 3.5 * FOOT, deep: 6 * FOOT, grade: "medium" });

/** Where the floor starts to fall and where it stops. */
export const rampOf = (f: PoolFloor): [number, number] => f.drop ?? GRADE_RAMP[f.grade] ?? GRADE_RAMP.medium;
export const floorDeepest = (f: PoolFloor) => (f.profile === "flat" ? f.shallow : Math.max(f.shallow, f.deep));
export const floorShallowest = (f: PoolFloor) => (f.profile === "flat" ? f.shallow : Math.min(f.shallow, f.deep));

/** Water depth a share `t` of the way from the shallow end to the deep one. */
export function depthAtShare(f: PoolFloor, t: number): number {
  if (f.profile === "flat") return f.shallow;
  const along = f.profile === "middle" ? 1 - Math.abs(2 * t - 1) : t;
  const [lo, hi] = rampOf(f);
  const k = Math.min(Math.max((along - lo) / (hi - lo), 0), 1);
  return f.shallow + (f.deep - f.shallow) * k;
}

export type FeatureKind = "steps" | "baja" | "bench" | "spa";
export type FeatureShape = "straight" | "rounded" | "wall" | "whole" | "square";
export type SpaSits = "outside" | "edge" | "inside";
export type Spillway = "sheet" | "three" | "front";
export type Flow = "trickle" | "full";

export const FEATURE_KINDS: { kind: FeatureKind; title: string; shapes: FeatureShape[] }[] = [
  { kind: "steps", title: "Steps", shapes: ["rounded", "straight", "wall"] },
  { kind: "baja", title: "Baja shelf", shapes: ["straight", "whole", "rounded"] },
  { kind: "bench", title: "Bench", shapes: ["wall", "rounded"] },
  { kind: "spa", title: "Hot tub", shapes: ["rounded", "square"] },
];
export const kindTitle = (k: FeatureKind) => FEATURE_KINDS.find((x) => x.kind === k)?.title ?? k;

export function shapeTitle(kind: FeatureKind, shape: FeatureShape): string {
  if (kind === "baja" && shape === "straight") return "Set length";
  if (kind === "baja" && shape === "whole") return "Whole end";
  if (kind === "baja" && shape === "rounded") return "Half moon";
  if (kind === "bench" && shape === "wall") return "Along the wall";
  if (kind === "bench" && shape === "rounded") return "Love seat";
  if (kind === "spa" && shape === "rounded") return "Round";
  return { straight: "Straight", rounded: "Rounded", wall: "Follow the wall", whole: "Whole end", square: "Square" }[shape];
}

/** Something that stands against the inside of the pool's wall. */
export type PoolFeature = {
  id: string;
  kind: FeatureKind;
  shape: FeatureShape;
  /** The spot on the wall it's centred on. */
  at: PoolSpot;
  /** The corner it was snapped into (a vertex id), if it was. */
  corner?: string | null;
  /** How far it runs along the wall; a round one's, or a hot tub's, size across. */
  length: number;
  /** How far out it comes; on steps, one tread. */
  reach: number;
  /** Water over a shelf or a seat. */
  under: number;
  /** Steps: how high each should be. The count follows from the depth there. */
  rise: number;
  /** A shelf's steps down to the floor. */
  stepsDown: number;
  /** How far a hot tub stands above the pool's border. */
  raised: number;
  sits: SpaSits;
  spills: boolean;
  spillway?: Spillway | null;
  spillWidth?: number | null;
  flow?: Flow | null;
  /** null is the same as the pool's. */
  edge?: PoolEdge | null;
};

/** An UPPERCASE UUID, the way Swift writes one. */
export const newId = () => crypto.randomUUID().toUpperCase();

/** A new one, sized the way most are. PoolFeature.init(_:_:at:). */
export function newFeature(kind: FeatureKind, shape: FeatureShape, at: XZ, id = newId()): PoolFeature {
  const f: PoolFeature = {
    id, kind, shape, at: spotOf(at), corner: null,
    length: 0, reach: 0, under: 0, rise: 0, stepsDown: 0, raised: 0, sits: "edge", spills: true,
  };
  switch (kind) {
    case "steps":
      f.length = 8 * FOOT; f.reach = 14 * INCH; f.rise = 10.5 * INCH;
      break;
    case "baja":
      f.length = 10 * FOOT; f.reach = 6 * FOOT; f.under = 9 * INCH; f.stepsDown = 2;
      break;
    case "bench":
      f.length = (shape === "rounded" ? 5 : 10) * FOOT; f.reach = 18 * INCH; f.under = 18 * INCH;
      break;
    case "spa":
      f.length = 7 * FOOT; f.reach = 0; f.raised = 18 * INCH;
      break;
  }
  return f;
}

/** A half disc out from the wall: as far out as it is wide either side. */
export const isRound = (f: PoolFeature) => f.shape === "rounded" && f.kind !== "spa";

export const SPILLWAY_WIDTHS: Record<Spillway, { width: number; range: [number, number] }> = {
  sheet: { width: 2.8 * FOOT, range: [1 * FOOT, 6 * FOOT] },
  three: { width: 1 * FOOT, range: [8 * INCH, 2 * FOOT] },
  front: { width: 1 * FOOT, range: [8 * INCH, 2 * FOOT] },
};

export type Pebble = "white" | "aqua" | "blueGrey" | "deepBlue" | "black" | "sand";
export type Tile = "cobalt" | "sea" | "slate" | "white" | "bronze";
export type Border = "travertine" | "sandstone" | "concrete" | "charcoal";

export type PoolFinish = {
  materialVersion?: number;
  copingID?: string;
  copingProfile?: string;
  pebble: Pebble;
  tile: Tile;
  border: Border;
  borderWidth: number;
  tiledSteps: boolean;
};
// Older recipes derive the coping edge from the pool corners.
export function copingEdge(pool: PoolRecipe): "eased" | "bullnose" {
  const profile = pool.finish?.copingProfile;
  if (profile === "eased" || profile === "bullnose") return profile;
  return pool.edge === "sharp" ? "eased" : "bullnose";
}

export function stoneOf(f?: PoolFinish | null) {
  return f?.materialVersion === 1 && stoneFor(f.copingID) ? f.copingID : undefined;
}
export const newFinish = (): PoolFinish => ({
  pebble: "blueGrey", tile: "cobalt", border: "travertine", borderWidth: 12 * INCH, tiledSteps: true,
});
export const BORDER_RANGE: [number, number] = [8 * INCH, 24 * INCH];

/** A corner of the outline. FeatureVertex: heights are the ground it was
 *  traced on; the pool itself is dead level. */
export type PoolVertex = {
  id: string;
  positionX: number;
  positionY: number;
  positionZ: number;
  heightPending?: boolean | null;
  smooth?: boolean | null;
};

/** A pool, as the headset saves it (PoolArea). Everything after `datumVertexID`
 *  came with the pool builder and is optional: a pool traced before it is
 *  one depth throughout, bare-walled, finished and full. */
export type PoolRecipe = {
  id: string;
  vertices: PoolVertex[];
  /** Water, waterline to floor, where it's deepest. */
  depthMeters: number;
  datumVertexID?: string | null;
  shape?: PoolShape | null;
  /** How far the pool's own length is turned from the x axis, radians. */
  turn?: number | null;
  edge?: PoolEdge | null;
  floor?: PoolFloor | null;
  features?: PoolFeature[] | null;
  finish?: PoolFinish | null;
  /** The tab the builder was left on while it's unfinished: it stands empty
   *  until Done. null is finished. */
  reached?: PoolStep | null;
};

export const DEFAULT_DEPTH = 5 * FOOT;

/** Where the water's surface is, below the coping's top. PoolMesh. */
export const WATER_Y = -0.09;
export const TILE_TOP = -0.03;
