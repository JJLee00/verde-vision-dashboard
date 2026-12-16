// A made-up yard for the dev fixture — synthetic on purpose, so no real
// property's plan lives in the repo. On the photo it lands on some real
// neighbourhood; it isn't meant to match the roofs there.

import catalog from "@/lib/catalog.json";
import type { LocalPoint, ProjectFileJSON } from "@/lib/viewer/types";
import { designFromPlan, geoToLocal } from "./design";
import { addFeature, readied } from "@/lib/pool/edit";
import { placed } from "@/lib/pool/shapes";
import { poolInYard, storedPool } from "@/lib/pool/sync";
import type { PoolRecipe } from "@/lib/pool/design";
import { boundaryOutline, finishPlan, outlineOf, type PlanPlant, type SitePlan, type XZ } from "./plan";

const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

export const FIXTURE_PLAN: SitePlan = finishPlan({
  provider: "trace",
  lookupAddress: "27210 N Rio Verde Dr, Rio Verde, AZ",
  origin: { lat: 33.72, lng: -111.67 },
  frame: { cx: 0, cz: 0, halfWidth: 30, halfHeight: 30 },
  underlay: { kind: "satellite", opacity: 0.65 },
  boundary: [
    [-16, -22],
    [16, -22],
    [16, 22],
    [-16, 22],
  ],
  features: [
    {
      id: id(1),
      type: "House",
      shape: "area",
      points: [
        [-10, -14],
        [8, -14],
        [8, -2],
        [0, -2],
        [0, 6],
        [-10, 6],
      ],
    },
    { id: id(2), type: "Driveway", shape: "area", points: [[2, -22], [8, -22], [8, -14], [2, -14]] },
    { id: id(3), type: "Walkway", shape: "area", points: [[-4, -22], [-2.6, -22], [-2.6, -14], [-4, -14]] },
    // A patio with a bowed front edge, and a pool with a rounded end:
    // each a smooth corner between two sharp ones.
    {
      id: id(4),
      type: "Patio",
      shape: "area",
      points: [[-10, 6], [0, 6], [0, 10], [-5, 11.2], [-10, 10]],
      smooth: [false, false, false, true, false],
    },
    {
      id: id(5),
      type: "Pool",
      shape: "area",
      points: [[-8, 12.5], [2, 12.5], [4.5, 15], [2, 17.5], [-8, 17.5]],
      smooth: [false, false, true, false, false],
    },
    { id: id(6), type: "Fire Pit", shape: "circle", points: [[9, 14]], radius: 1.1 },
    { id: id(7), type: "AC Unit", shape: "area", points: [[8.4, -6], [9.6, -6], [9.6, -4.8], [8.4, -4.8]] },
    { id: id(8), type: "Shed", shape: "area", points: [[10.5, 18], [15.4, 18], [15.4, 21.4], [10.5, 21.4]] },
    { id: id(9), type: "Fence", shape: "line", points: [[-16, -2], [-16, 22], [16, 22], [16, -2]] },
  ],
});

/* ── A design on it ──────────────────────────────────────────────── */

const pid = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;

const plant = (n: number, key: string, size: string, x: number, z: number, rotation = (n * 1.7) % 6 - 3): PlanPlant => ({
  id: pid(n),
  key,
  size,
  x,
  z,
  rotation,
});

/** The sample plan with a front-yard and backyard design drawn on it. */
export const FIXTURE_DESIGNED: SitePlan = {
  ...FIXTURE_PLAN,
  plants: [
    plant(1, "blue palo verde", '24" Box', -11, -18),
    plant(2, "texas ebony", '24" Box', 12.5, -17.5),
    plant(3, "red yucca", "5g", -6, -16),
    plant(4, "red yucca", "5g", -7.3, -17.3),
    plant(5, "red yucca", "5g", -5.7, -18.7),
    plant(6, "golden barrel cactus", "5g", -13.4, -14.8),
    plant(7, "golden barrel cactus", "5g", -14.4, -15.9),
    plant(8, "golden barrel cactus", "5g", -13.2, -16.6),
    plant(9, "desert spoon", "15g", 11.5, -9),
    plant(10, "path light", "Small", -4.6, -20.5),
    plant(11, "path light", "Small", -4.6, -17.2),
    plant(12, "mulga", '36" Box', 13.4, 9.6),
    plant(13, "texas sage", "5g", -14.2, 0.5),
    plant(14, "texas sage", "5g", -14.2, 3.5),
    plant(15, "texas sage", "5g", -14.2, 6.5),
  ],
  surfaces: [
    {
      id: pid(50),
      style: "Artificial Turf",
      shape: "area",
      points: [
        [2, 0],
        [11, 0],
        [11, 8],
        [2, 8],
      ],
    },
    { id: pid(51), style: "Travertine", shape: "circle", points: [[9, 14]], radius: 2.6 },
  ],
};

/** A fuller planting, in masses, to try the look of a real design on. */
const masses: [string, string, [number, number][]][] = [
  ["purple lantana", "5g", [[-14.6, -12.4], [-13.1, -11.6], [-14.9, -10.6], [-13.3, -9.7], [-14.4, -8.6], [-12.4, -10.5]]],
  ["texas sage", "5g", [[-14.3, -5.6], [-12.4, -4.4], [-14.5, -3.0], [-12.6, -1.6], [-14.3, -0.2]]],
  ["yellow lantana", "5g", [[-14.8, 3.2], [-13.2, 3.9], [-14.5, 5.1], [-12.7, 5.5], [-13.9, 6.8], [-12.2, 7.2]]],
  ["blue glow agave", "5g", [[-12.4, 9.4], [-13.8, 10.1], [-12.7, 11.2], [-14.3, 11.7], [-13.1, 12.8]]],
  ["red bird of paradise", "5g", [[-13.6, 16.2], [-12.6, 18.4], [-14.2, 19.4], [-10.8, 19.8]]],
  ["yellow lantana", "5g", [[-8.2, 20.1], [-6.6, 20.7], [-5.1, 19.9], [-3.6, 20.6]]],
  ["purple lantana", "5g", [[-1.7, 20.1], [-0.1, 20.8], [1.4, 19.9], [2.9, 20.6], [4.4, 19.9]]],
  ["golden barrel cactus", "15g", [[6.9, 19.2], [7.8, 20.1], [8.5, 19.1], [9.2, 20.2], [7.2, 20.8]]],
  ["red yucca", "5g", [[-9, -16.1], [-7.8, -17], [-9.4, -17.8], [-7.2, -15.5], [-6, -16.6]]],
  ["golden barrel cactus", "15g", [[-12.5, -20.2], [-11.4, -20.8], [-10.4, -20], [-9.2, -20.7], [-11.5, -19.3]]],
  ["white dawn lantana", "5g", [[0.2, -16], [-1, -17.3], [0.4, -18.4], [-1, -19.8], [0.6, -20.6]]],
  ["blue glow agave", "5g", [[10.4, -20.4], [11.7, -20.9], [12.9, -20.1], [14.2, -20.7]]],
  ["texas sage", "5g", [[13.7, -8.4], [12.2, -6.7], [13.9, -5.1], [12.4, -3.4]]],
  ["yellow bells", "5g", [[13.7, 1.6], [13.9, 4.3], [13.6, 7.1]]],
  ["agave americana", "5g", [[13.5, 11.4], [14.2, 13.6]]],
];
export const FIXTURE_MASSED: SitePlan = {
  ...FIXTURE_DESIGNED,
  underlay: { ...FIXTURE_DESIGNED.underlay, designOpacity: 0 },
  plants: [
    plant(1, "blue palo verde", '24" Box', -12.6, -17.2),
    plant(2, "honey mesquite", '24" Box', 12.2, -16.4),
    plant(3, "mulga", '36" Box', 13.4, 17.2),
    plant(4, "chaste tree", '24" Box', -14, 14.4),
    ...masses.flatMap(([key, size, at], k) => at.map(([x, z], i) => plant(5 + k * 8 + i, key, size, x, z))),
  ].map((p, i) => ({ ...p, id: `00000000-0000-4000-8000-0000000003${i.toString(16).padStart(2, "0")}` })),
  surfaces: [
    {
      id: pid(50),
      style: "Artificial Turf",
      shape: "area",
      points: [[2.4, 0.4], [6.6, -0.6], [10.6, 1.2], [11, 5.4], [8.2, 9], [4.6, 8.4], [2.2, 5]],
      smooth: [true, true, true, true, true, true, true],
    },
    { id: pid(51), style: "Travertine", shape: "area", points: [[-10.4, 10.2], [6.6, 10.2], [6.6, 18.4], [-10.4, 18.4]] },
  ],
  houseLooks: {
    [id(1)]: {
      roof: "hip",
      tile: "#b4603c",
      wall: "#ebe9de",
      openings: [
        { kind: "slider", wall: 3, at: 4 },
        { kind: "door", wall: 0, at: 8 },
        { kind: "garage", wall: 0, at: 14.5 },
      ],
    },
  },
};

/** Every piece of furniture the catalog has, set out in rows with a few
 *  plants and a patio under them: where a new piece is looked at, in plan
 *  and in 3D, before it goes live (?furniture=1). */
export const FIXTURE_FURNITURE: SitePlan = (() => {
  const pieces = catalog.plants.filter((p) => p.category === "Furniture");
  const wide = (key: string) => (pieces.find((p) => p.key === key)?.matureWidthFt ?? 3) * 0.3048;
  const rows: { key: string; x: number }[][] = [[]];
  let x = -13;
  for (const { key } of pieces) {
    const w = wide(key) + 1.1;
    if (x + w > 13) {
      rows.push([]);
      x = -13;
    }
    rows[rows.length - 1].push({ key, x: x + w / 2 });
    x += w;
  }
  return {
    ...FIXTURE_PLAN,
    boundary: [[-16, -16], [16, -16], [16, 16], [-16, 16]],
    features: [],
    plants: [
      ...rows.flatMap((r, i) => r.map((p) => ({ key: p.key, size: "Each", x: p.x, z: -9 + i * 6 }))),
      { key: "golden barrel cactus", size: "5g", x: -14.4, z: 12 },
      { key: "blue palo verde", size: '24" Box', x: 10, z: 12 },
      { key: "agave americana", size: "5g", x: -11.6, z: 12.4 },
    ].map((p, i) => ({ ...plant(i, p.key, p.size, p.x, p.z, 0), id: `00000000-0000-4000-8000-0000000004${i.toString(16).padStart(2, "0")}` })),
    surfaces: [{ id: pid(60), style: "Travertine", shape: "area", points: [[-14, -12], [0, -12], [0, 10], [-14, 10]] }],
  };
})();

/** A desert yard: a low house, a long pool, and cactus. */
export const FIXTURE_DESERT: SitePlan = {
  ...finishPlan({
    ...FIXTURE_PLAN,
    boundary: [[-18, -17], [17, -17], [17, 17], [-18, 17]],
    features: [
      { id: id(1), type: "House", shape: "area", points: [[-12, -12], [10, -12], [10, -4.5], [-1, -4.5], [-1, 1], [-12, 1]] },
      { id: id(5), type: "Pool", shape: "area", points: [[-9, 5.6], [5, 5.6], [5, 9.8], [-9, 9.8]] },
    ],
  }),
  underlay: { ...FIXTURE_DESIGNED.underlay, designOpacity: 0 },
  plants: ([
    ["honey mesquite", '48" Box', -15, -6], ["blue palo verde", '36" Box', 13.4, -3.4], ["texas ebony", '48" Box', 4, -15], ["texas ebony", '36" Box', -7.6, -15.4],
    ["ocotillo", "Large", 11.6, 6.2], ["ocotillo", "Medium", -14.6, 6.6], ["beaked yucca", '36" Box', 8.4, 1.8], ["beaked yucca", '24" Box', 10.2, 0.2],
    ["organ pipe cactus", '36" Box', 14.2, 2.6], ["mexican fence post", "15g", -14.2, 2.2], ["mexican fence post", "15g", -15.4, 3.6], ["totem pole cactus", "15g", -13.6, 3.9],
    ["agave americana", "15g", 8.6, 8.4], ["agave americana", "15g", 10.4, 10.2], ["agave americana", "15g", 7.4, 11.4], ["agave americana", "5g", 12.2, 8.8],
    ["desert spoon", "15g", -12.4, 9.2], ["desert spoon", "15g", -11.4, 11.6], ["desert spoon", "15g", -13.8, 11.2],
    ["golden barrel cactus", "15g", -8.6, 11.9], ["golden barrel cactus", "15g", -7.2, 12.5], ["golden barrel cactus", "15g", -5.9, 11.8], ["golden barrel cactus", "15g", -4.4, 12.5], ["golden barrel cactus", "15g", -3, 11.9],
    ["golden barrel cactus", "5g", -8, 13.5], ["golden barrel cactus", "5g", -5.2, 13.7],
    ["red yucca", "5g", -1, 12.2], ["red yucca", "5g", 0.4, 13.2], ["red yucca", "5g", 1.8, 12.1], ["red yucca", "5g", 3.2, 13.1], ["red yucca", "5g", 4.6, 12.2],
    ["purple lantana", "5g", 5.8, 13.8], ["purple lantana", "5g", 7.4, 13.4], ["purple lantana", "5g", 8.9, 13.9], ["purple lantana", "5g", 6.7, 15.1], ["purple lantana", "5g", 8.4, 15.2],
    ["yellow lantana", "5g", -11, 14.2], ["yellow lantana", "5g", -9.6, 14.9], ["yellow lantana", "5g", -12.5, 14.6],
    ["santa rita prickly pear", "15g", 13.6, 12.6], ["santa rita prickly pear", "5g", 12, 13.8], ["blue glow agave", "5g", 1.2, 1.7], ["blue glow agave", "5g", 2.4, 1.9], ["blue glow agave", "5g", 3.6, 1.7], ["blue glow agave", "5g", 4.8, 1.9],
    ["az boulder 1", "Large", 10.8, 12], ["az boulder 1", "Medium", 11.9, 11.3], ["az boulder 1", "Large", -14.8, 9.2], ["az boulder 1", "Medium", -2.2, 14], ["texas sage", "15g", 15.2, -9], ["texas sage", "15g", 15, -11.6], ["texas sage", "15g", -15.4, -12],
  ] as [string, string, number, number][]).map(([key, size, x, z], i) => ({ ...plant(5 + (i % 90), key, size, x, z), id: `00000000-0000-4000-8000-0000000004${i.toString(16).padStart(2, "0")}` })),
  surfaces: [
    { id: pid(51), style: "Travertine", shape: "area", points: [[-12, 1], [-1, 1], [-1, -4.5], [7, -4.5], [7, 11], [-10.6, 11], [-10.6, 3.4], [-12, 3.4]] },
  ],
  houseLooks: {
    [id(1)]: {
      roof: "flat",
      tile: "#b8a282",
      wall: "#ebe9de",
      openings: [
        { kind: "slider", wall: 2, at: 2.4 }, { kind: "slider", wall: 2, at: 5.4 }, { kind: "tall", wall: 2, at: 8.6 },
        { kind: "slider", wall: 3, at: 2.8 },
        { kind: "slider", wall: 4, at: 2.6 }, { kind: "slider", wall: 4, at: 5.6 }, { kind: "wide", wall: 4, at: 9 },
        { kind: "wide", wall: 1, at: 1.8 }, { kind: "tall", wall: 1, at: 3.9 },
        { kind: "slider", wall: 0, at: 2 }, { kind: "slider", wall: 0, at: 5 }, { kind: "wide", wall: 0, at: 8.4 },
      ],
    },
  },
};

/**
 * The same yard after a corner walk: the plan's shapes and design as the
 * headset would hold them, in a yard frame turned and moved from the plan's.
 * For trying the Design tab's publish flow; nothing in it was walked.
 */
export function fixtureWalked(): { plan: SitePlan; project: ProjectFileJSON } {
  const fit = { rotation: 0.35, tx: 3, tz: -2 };
  const local = (p: XZ, i: number, id: string): LocalPoint => {
    const [x, z] = geoToLocal(fit, p);
    // The shape's number, then the corner's: a UUID like the headset's.
    return { id: `${id.slice(0, 24)}${id.slice(-2)}AA${String(i).padStart(8, "0")}`, positionX: x, positionY: 0, positionZ: z };
  };
  const plan = FIXTURE_DESIGNED;
  const base: ProjectFileJSON = {
    projectName: "Sample yard",
    placements: [],
    featurePolygons: plan.features.map((f) => ({
      id: f.id.toUpperCase(),
      featureType: f.type,
      vertices: outlineOf(f).map((p, i) => local(p, i, f.id)),
      ...(f.shape === "line" ? { isClosed: false } : {}),
    })),
    boundaryPoints: boundaryOutline(plan).map((p, i) => local(p, i, id(90))),
    boundaryIsClosed: true,
    outlinePlacement: {
      rotation: fit.rotation,
      translationX: fit.tx,
      translationZ: fit.tz,
      padHeight: 0,
      houseFeatureID: id(1).toUpperCase(),
      placedAt: "2026-11-12T17:30:00Z",
    },
  };
  const designed = designFromPlan(base, fit, plan.plants ?? [], plan.surfaces ?? [], [], plan.pools ?? []);
  // And a pool built in the headset, in the traced pool's place, finished.
  let built: PoolRecipe = readied(placed("rectangle", [-2.5, 15], 0, 0, [9.6, 4.6], pid(70)));
  delete built.reached;
  const steps = addFeature(built, "steps", "straight");
  if ("pool" in steps && steps.pool) built = steps.pool;
  const inYard = poolInYard(built, fit, () => 0);
  // Measured by the headset since: nothing waits on a height.
  const project: ProjectFileJSON = {
    ...designed,
    placements: designed.placements.map((p) => ({ ...p, positionY: 0, heightPending: undefined })),
    hardscapeAreas: (designed.hardscapeAreas ?? []).map((a) => ({
      ...a,
      vertices: a.vertices.map((v) => ({ ...v, positionY: 0, heightPending: undefined })),
    })),
    pools: [storedPool({ ...inYard, vertices: inYard.vertices.map((v) => ({ ...v, heightPending: undefined })) })],
  };
  return { plan, project };
}
