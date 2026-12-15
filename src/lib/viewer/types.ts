import type { HouseLooks } from "@/lib/house/look";
// TypeScript mirror of the Vision Pro app's ProjectFile (Swift, Codable).
// Only the fields the living-blueprint viewer reads are typed here; the
// stored jsonb keeps everything the app sent.
//
// Coordinate convention (matches the app): positions are LOCAL alignment
// coordinates in METERS, Y up. The viewer maps local X/Z onto the plan and
// converts to feet for display.

export type PlacedPlantJSON = {
  id: string;
  plantModelName: string;
  positionX: number;
  positionY: number;
  positionZ: number;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  rotationW: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  // ContainerSize.SizeType raw value, e.g. "15g" or "36\" Box".
  containerType?: string | null;
  beamTiltDegrees?: number | null;
  // True while the height is a guess — a plant placed at the desk, or moved
  // there after the walk. The headset measures the ground under it once its
  // scan reaches the spot, and clears this.
  heightPending?: boolean | null;
};

export type LocalPoint = {
  id: string;
  positionX: number;
  positionY: number;
  positionZ: number;
  // As on a plant: the height is a guess the headset will measure.
  heightPending?: boolean | null;
};

export type FeaturePolygonJSON = {
  id: string;
  // FeatureType raw value: "House" | "Pool" | "Driveway" | "Patio" |
  // "Fence" | "Shed" | "Garage" | "Walkway" | "Deck" | "AC Unit" |
  // "Retaining Wall" | "Fire Pit" | "Other"
  featureType: string;
  customLabel?: string | null;
  vertices: LocalPoint[];
  // False for a run that isn't closed — a fence or a retaining wall from a
  // desk site plan. Absent (every headset save today) means closed.
  isClosed?: boolean | null;
};

export type HardscapeAreaJSON = {
  stoneID?: string;
  id: string;
  // HardscapeStyle raw value, e.g. "Paving Stones 081", "Travertine",
  // "Concrete", "Artificial Turf" — see catalog.json `surfaces`. Legacy saves
  // may carry "Pavers" (the paver style's old name); src/lib/surfaces.ts
  // resolves those the way the headset does.
  style: string;
  vertices: LocalPoint[];
  gradeHeight?: number | null;
  // HardscapeLeveling in the app, carried through untouched.
  leveling?: unknown;
};

// A pool built in the headset (PoolArea in the app). Only what the
// dashboard reads is typed: the outline's corners, and what the headset
// worked out for it at upload (PoolEstimate.swift) — the dashboard has no
// pool geometry of its own.
export type PoolAreaJSON = {
  id: string;
  vertices: LocalPoint[];
  // Square feet of water, and how many of each add-on.
  estimate?: {
    waterSquareFeet: number;
    steps?: number;
    bench?: number;
    baja?: number;
    spa?: number;
    spillway?: number;
  } | null;
  // The ground it takes up (coping, hot tubs' stone): [x, z] rings, local
  // metres. A surface round it is priced less this.
  cover?: number[][][] | null;
  // How the plan sheet draws it (BlueprintPool in the app), [x, z] in local
  // metres: the coping's outer edge, the water, each step/bench/baja tread,
  // each hot tub's stone and water, and its name ("POOL · 3' 6"–6' DEEP").
  sheet?: PoolSheetJSON | null;
  // Changed at the desk since a headset that passes pools back and forth
  // last sent it (lib/pool/sync.ts). The headset never reads or writes it:
  // its copy coming back without it is what clears it.
  deskEdit?: boolean | null;
};

export type PoolSheetJSON = {
  stone: number[][];
  water: number[][];
  ledges: number[][][];
  spas: { stone: number[][]; water: number[][]; middle: number[] }[];
  middle: number[];
  label: string;
};

export type RemovalMarkerJSON = {
  id: string;
  positionX: number;
  positionY: number;
  positionZ: number;
  radiusMeters: number;
  heightMeters: number;
};

export type ProjectFileJSON = {
  projectName: string;
  createdDate?: string;
  placements: PlacedPlantJSON[];
  boundaryPoints?: LocalPoint[] | null;
  boundaryIsClosed?: boolean | null;
  featurePolygons?: FeaturePolygonJSON[] | null;
  hardscapeAreas?: HardscapeAreaJSON[] | null;
  pools?: PoolAreaJSON[] | null;
  // Kept by the dashboard, never the headset (lib/pool/sync.ts): pools
  // deleted at the desk, so a headset that hasn't heard never brings one
  // back.
  poolsRemoved?: string[] | null;
  // Also the dashboard's alone: how each house looks in the 3D view — its
  // roof, colours, doors and windows — by its feature's id in lower case
  // (lib/house/look.ts). The headset shows the real house.
  houseLooks?: HouseLooks | null;
  removalMarkers?: RemovalMarkerJSON[] | null;
  // Registered alignment plates (MarkerRegistration in the app): "A" … "F",
  // at a local [x, y, z]. The blueprint marks where each one is mounted.
  markerRegistrations?: { markerID: string; localPosition: number[] }[] | null;
  // Degrees clockwise from the local +X axis to true north. Never captured
  // by the app today (reserved for the iPhone companion) — when present the
  // plan rotates so north is up.
  northHeadingDegrees?: number | null;
  clientEmail?: string | null;
  // Cumulative seconds spent in each mode across all sessions, keyed
  // "design" | "blueprint" | "night" | "clientView" (presenting).
  modeSeconds?: Record<string, number> | null;
  // The headset estimate's Labor switch, saved per project (Oct 4 2026).
  // true → rebuildPlantRows keeps a Labor line on this project's estimate.
  // Absent on every project saved before the switch moved onto the project.
  includeLabor?: boolean | null;
  // Where the headset's corner walk put the dashboard's site plan
  // (OutlinePlacement in the app): the fit from the plan's frame (metres
  // from its origin, x east, z south) to local, local = R(rotation)·geo +
  // translation. The fit is absent on outlines placed before the app kept
  // it. Present at all means the plan has been placed on site.
  outlinePlacement?: {
    rotation?: number | null;
    translationX?: number | null;
    translationZ?: number | null;
    padHeight?: number | null;
    houseFeatureID?: string | null;
    boundaryPointIDs?: string[] | null;
    // The plan's pools the walk dug (Dec 2026). Present, even empty, from a
    // headset that digs them itself; absent from an older one, whose plan
    // pools the dashboard digs for it (lib/pool/sync.ts).
    poolIDs?: string[] | null;
    placedAt?: string | number | null;
  } | null;
};

export const METERS_TO_FEET = 3.28084;
