// Pure data prep for the living-blueprint viewer — no React, no canvas —
// so both the client component (LivingBlueprint) and server pages (the
// project page's plant summary) can share it.

import { unitPrice } from "@/lib/design-edit";
import type { PlacedPlantJSON, ProjectFileJSON } from "./types";
import { METERS_TO_FEET } from "./types";
import { speciesMeta, type SpeciesMeta } from "./catalog";
import { poolCover, surfaceLabelSpot, surfaceSqFtLessPools, tidyRing } from "@/lib/pools";
import { poolOf } from "@/lib/pool/parse";
import { basinOf, type Basin } from "@/lib/pool/basin";
import { parseLooks, type HouseLooks } from "@/lib/house/look";

export const YOUNG_FACTOR = 0.45;

export type Instance = {
  // The placement's own UUID, straight from the app. Without it the viewer
  // can only address a species — which is why clicking a plant used to
  // highlight every plant of that kind, and why the editor needs this.
  id: string;
  model: string;
  meta: SpeciesMeta;
  x: number; // feet, plan
  z: number;
  yawDeg: number;
  beamTiltDegrees?: number | null;
  scale: number;
  containerType: string | null;
};

export type Poly = {
  pts: [number, number][];
  label: string;
  kind: string;
  /** A feature's own id, as it's stored. */
  id?: string;
};

/** A pool's basin in the scene's feet: its shapes turned north-up, its
 *  heights in feet (see Basin). */
export type SceneBasin = Omit<Basin, "holes" | "rooms" | "lines"> & {
  holes: [number, number][][];
  rooms: [number, number][][];
  lines: { pts: [number, number][]; y: number; closed: boolean; strong: boolean }[];
};

/** A pool, as its blueprint draws it (the `sheet` it's uploaded with), in
 *  the scene's feet — and, when it carries its recipe (a pool from the
 *  builder, at the desk or in the headset), the basin 3D builds from it. */
export type ScenePool = {
  /** The coping's outer edge. */
  stone: [number, number][];
  water: [number, number][];
  /** Each step, bench or baja tread. */
  ledges: [number, number][][];
  spas: { stone: [number, number][]; water: [number, number][]; middle: [number, number] }[];
  middle: [number, number];
  /** "POOL · 3' 6"–6' DEEP" */
  label: string;
  basin?: SceneBasin;
  /** The same basin before it's filled, for a renderer that does its own
   *  water (viewer/light). Absent for a pool still being built, whose
   *  `basin` is already dry. */
  dry?: SceneBasin;
};

export type Scene = {
  instances: Instance[];
  boundary: [number, number][];
  features: Poly[];
  /** sqFt is less any pool in it, as it's priced; labelAt, when set, is
   *  where its name goes clear of a pool standing at its middle. */
  hardscape: (Poly & { sqFt: number; style: string; stoneID?: string; labelAt?: [number, number] })[];
  pools: ScenePool[];
  removals: { x: number; z: number; r: number }[];
  center: [number, number];
  radius: number; // content radius in feet
  // The turn that puts north up, radians: the scene's (x, z) is the
  // project's metres in feet, turned by it. See sceneToLocal.
  phi: number;
  /** How each house looks in 3D, by its feature's id in lower case. */
  looks?: HouseLooks;
};

/** A point in the scene back in the project's own metres, the frame its
 *  placements are saved in. */
export function sceneToLocal(scene: Pick<Scene, "phi">, x: number, z: number): [number, number] {
  const c = Math.cos(scene.phi);
  const s = Math.sin(scene.phi);
  return [(x * c + z * s) / METERS_TO_FEET, (z * c - x * s) / METERS_TO_FEET];
}

/** The other way: the project's own metres to the scene's feet. */
export function localToScene(scene: Pick<Scene, "phi">, x: number, z: number): [number, number] {
  const c = Math.cos(scene.phi);
  const s = Math.sin(scene.phi);
  const [fx, fz] = [x * METERS_TO_FEET, z * METERS_TO_FEET];
  return [fx * c - fz * s, fx * s + fz * c];
}

function quatYawDeg(x: number, y: number, z: number, w: number) {
  return (Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + z * z)) * 180) / Math.PI;
}

/** With `basins`, each pool that carries its recipe is built for 3D too —
 *  only the 3D view wants that. */
export function buildScene(project: ProjectFileJSON, { basins: withBasins = false }: { basins?: boolean } = {}): Scene {
  const heading = project.northHeadingDegrees;
  const phi =
    heading == null ? 0 : ((-90 - heading) * Math.PI) / 180; // rotate so north is up
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const toPlan = (mx: number, mz: number): [number, number] => {
    const x = mx * METERS_TO_FEET;
    const z = mz * METERS_TO_FEET;
    return [x * cos - z * sin, x * sin + z * cos];
  };

  const instances: Instance[] = (project.placements ?? []).map((p) => {
    const [x, z] = toPlan(p.positionX, p.positionZ);
    return {
      id: p.id,
      model: p.plantModelName,
      beamTiltDegrees: p.beamTiltDegrees,
      meta: speciesMeta(p.plantModelName),
      x,
      z,
      // A turn of +yaw about +Y carries the model's +X to (cos, -sin) on the
      // ground, while everything here turns (x, z) by (cos, +sin) — so the
      // yaw is SUBTRACTED. Adding it mirrored every turn: an uplight placed
      // out along +X, its beam thrown along +X, drew that beam along +Z.
      yawDeg:
        (phi * 180) / Math.PI -
        quatYawDeg(p.rotationX, p.rotationY, p.rotationZ, p.rotationW),
      scale: p.scaleX || 1,
      containerType: p.containerType ?? null,
    };
  });

  const boundary = (project.boundaryPoints ?? []).map((b) =>
    toPlan(b.positionX, b.positionZ)
  );

  // An open fence or wall run (a site plan's) is left out until the viewer
  // draws runs: closed up as an area it would read as a slab, not a fence.
  const features: Poly[] = (project.featurePolygons ?? [])
    .filter((f) => f.isClosed !== false && f.vertices.length >= 3)
    .map((f) => ({
      id: f.id,
      pts: f.vertices.map((v) => toPlan(v.positionX, v.positionZ)),
      label: f.featureType === "Other" ? f.customLabel || "Other" : f.featureType,
      kind: f.featureType,
    }));

  const cover = poolCover(project.pools);
  const hardscape = (project.hardscapeAreas ?? [])
    .filter((h) => h.vertices.length >= 3)
    .map((h) => {
      const pts = h.vertices.map((v) => toPlan(v.positionX, v.positionZ));
      let sum = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        sum += a[0] * b[1] - b[0] * a[1];
      }
      const label = h.style
        .replace(/([A-Z])/g, " $1")
        .replace(/^./, (c) => c.toUpperCase());
      const spot = surfaceLabelSpot(h.vertices, cover);
      return {
        id: h.id,
        pts,
        label,
        kind: h.style,
        style: h.style, stoneID: h.style==="Travertine"?h.stoneID:undefined,
        sqFt: surfaceSqFtLessPools(h.vertices, cover) ?? Math.abs(sum) / 2,
        ...(spot ? { labelAt: toPlan(spot[0], spot[1]) } : {}),
      };
    });

  // Pools, from the drawing the headset uploads with each; and the basin,
  // from the recipe, where it has one.
  const basinIn = (raw: unknown): { basin?: SceneBasin; dry?: SceneBasin } => {
    const recipe = poolOf(raw);
    if (typeof recipe === "string") return {};
    const b = basinOf(recipe);
    if (!b) return {};
    const empty = b.water.length ? basinOf(recipe, true) : null;
    return { basin: placed(b), ...(empty ? { dry: placed(empty) } : {}) };
  };
  const placed = (b: Basin): SceneBasin => {
    const pos = b.pos.slice();
    for (let i = 0; i < pos.length; i += 3) {
      const [x, z] = toPlan(pos[i], pos[i + 2]);
      pos[i] = x;
      pos[i + 1] *= METERS_TO_FEET;
      pos[i + 2] = z;
    }
    const plan = (ring: [number, number][]) => ring.map(([x, z]) => toPlan(x, z));
    return {
      ...b,
      pos,
      holes: b.holes.map(plan),
      rooms: b.rooms.map(plan),
      lines: b.lines.map((l) => ({ ...l, pts: plan(l.pts), y: l.y * METERS_TO_FEET })),
    };
  };
  const ring = (pts: number[][]) => tidyRing(pts.map(([x, z]) => toPlan(x, z)));
  const pools: ScenePool[] = (project.pools ?? []).flatMap((p) => {
    const sheet = p.sheet;
    if (!sheet || sheet.water.length < 3 || sheet.stone.length < 3) return [];
    return [
      {
        stone: ring(sheet.stone),
        water: ring(sheet.water),
        ledges: sheet.ledges.filter((l) => l.length >= 3).map(ring),
        spas: sheet.spas.map((sp) => ({
          stone: ring(sp.stone),
          water: ring(sp.water),
          middle: toPlan(sp.middle[0], sp.middle[1]),
        })),
        middle: toPlan(sheet.middle[0], sheet.middle[1]),
        label: sheet.label,
        ...(withBasins ? basinIn(p) : {}),
      },
    ];
  });

  const removals = (project.removalMarkers ?? []).map((r) => {
    const [x, z] = toPlan(r.positionX, r.positionZ);
    return { x, z, r: Math.max(r.radiusMeters * METERS_TO_FEET, 0.8) };
  });

  // Bounds over everything drawable.
  const xs: number[] = [];
  const zs: number[] = [];
  for (const [x, z] of boundary) {
    xs.push(x);
    zs.push(z);
  }
  for (const f of [...features, ...hardscape, ...pools.map((p) => ({ pts: p.stone }))])
    for (const [x, z] of f.pts) {
      xs.push(x);
      zs.push(z);
    }
  for (const i of instances) {
    xs.push(i.x);
    zs.push(i.z);
  }
  for (const r of removals) {
    xs.push(r.x);
    zs.push(r.z);
  }
  if (xs.length === 0) {
    xs.push(-20, 20);
    zs.push(-20, 20);
  }
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const center: [number, number] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  const radius = Math.max(
    Math.hypot(maxX - minX, maxZ - minZ) / 2 + 4,
    20
  );

  return { instances, boundary, features, hardscape, pools, removals, center, radius, phi, looks: parseLooks(project.houseLooks) };
}

export type RailRow = {
  model: string;
  meta: SpeciesMeta;
  qty: number;
  unitPrice: number | null; // null = varies or unknown
  unitLabel: string;
  lineTotal: number | null;
};

/**
 * The priced material list beside the plan. `prices` is PriceBook.prices —
 * the org's grid — and a blank cell is $0, the same as the estimate and the
 * headset. (This used to read the viewer's own hand-written catalog prices,
 * a third set of numbers free to disagree with both.)
 */
export function buildRail(
  scene: Scene,
  prices: Record<string, number>
): { rows: RailRow[]; subtotal: number | null } {
  const groups = new Map<string, Instance[]>();
  for (const inst of scene.instances) {
    const list = groups.get(inst.model) ?? [];
    list.push(inst);
    groups.set(inst.model, list);
  }

  const rows: RailRow[] = [];
  for (const [model, list] of groups) {
    const meta = list[0].meta;
    // null = a species the catalog doesn't know, so there is no price to say.
    const unitFor = (inst: Instance): number | null =>
      unitPrice(
        {
          plantModelName: inst.model,
          containerType: inst.containerType,
          scaleX: inst.scale,
        } as PlacedPlantJSON,
        prices
      );
    const units = list.map(unitFor);
    const lineTotal = units.every((u) => u != null)
      ? (units as number[]).reduce((s, u) => s + u, 0)
      : null;
    const uniqueUnits = [...new Set(units.filter((u) => u != null))];
    const uniqueSizes = [...new Set(list.map((l) => l.containerType).filter(Boolean))];
    rows.push({
      model,
      meta,
      qty: list.length,
      unitPrice: uniqueUnits.length === 1 ? (uniqueUnits[0] as number) : null,
      unitLabel:
        uniqueSizes.length === 1
          ? (uniqueSizes[0] as string)
          : uniqueSizes.length > 1
            ? "mixed sizes"
            : "",
      lineTotal,
    });
  }
  rows.sort((a, b) => (b.lineTotal ?? 0) - (a.lineTotal ?? 0) || b.qty - a.qty);

  const subtotal = rows.every((r) => r.lineTotal != null)
    ? rows.reduce((s, r) => s + (r.lineTotal as number), 0)
    : rows.some((r) => r.lineTotal != null)
      ? rows.reduce((s, r) => s + (r.lineTotal ?? 0), 0)
      : null;

  return { rows, subtotal };
}
