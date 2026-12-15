// How a house looks in the 3D view: its roof, its two colours, and the doors
// and windows on its walls. Pure; no drawing here.
//
// It's the dashboard's alone. The headset shows the real house, and nothing
// here is priced, so it never reaches the estimate or the PDF. It's kept by
// the house's id beside the shapes rather than on them (`houseLooks`, on the
// plan and, after the corner walk, on the project), because after the walk
// the shapes are the headset's to replace.
//
// A door is kept by which wall it's on and how far along, so it goes where
// the house goes: moved, turned, or carried into the yard by the walk.

import type { ProjectFileJSON } from "@/lib/viewer/types";

export type XZ = [number, number];

export const ROOFS = ["flat", "gable", "hip"] as const;
export type RoofKind = (typeof ROOFS)[number];

export const OPENINGS = ["door", "slider", "garage", "wide", "tall"] as const;
export type OpeningKind = (typeof OPENINGS)[number];

/** A door or a window: the wall it's on (see `wallsOf`), and how far along
 *  it its middle is, in metres. */
export interface Opening {
  kind: OpeningKind;
  wall: number;
  at: number;
}

export interface HouseLook {
  roof: RoofKind;
  /** The roof's colour and the walls', as "#rrggbb". */
  tile: string;
  wall: string;
  openings: Opening[];
}

export type HouseLooks = Record<string, HouseLook>;

/** The shapes on a plan that stand up as buildings. */
export const BUILDINGS: readonly string[] = ["House", "Garage", "Shed"];

/** Sizes they're sold in, in metres. `foot` is how far the bottom is above
 *  the floor. */
export const SIZES: Record<OpeningKind, { name: string; wide: number; foot: number; top: number }> = {
  door: { name: "Front door", wide: 0.92, foot: 0, top: 2.06 },
  slider: { name: "Sliding door", wide: 2.44, foot: 0, top: 2.06 },
  garage: { name: "Garage door", wide: 4.88, foot: 0, top: 2.16 },
  wide: { name: "Wide window", wide: 1.83, foot: 0.84, top: 2.06 },
  tall: { name: "Tall window", wide: 0.92, foot: 0.54, top: 2.06 },
};

export const ROOF_COLORS = [
  ["Clay", "#a25d42"],
  ["Copper", "#84442e"],
  ["Sand", "#b8a282"],
  ["Cocoa", "#6d5040"],
  ["Slate", "#596068"],
  ["Charcoal", "#383b3c"],
] as const;

export const WALL_COLORS = [
  ["Chalk", "#faf8ef"],
  ["Ivory", "#ebe9de"],
  ["Sand", "#e2d4b9"],
  ["Adobe", "#e2c098"],
  ["Clay", "#c48b68"],
  ["Taupe", "#ae9b87"],
  ["Sage", "#9b9f8c"],
  ["Graphite", "#555955"],
] as const;

/** A house nobody has touched: plain, flat-roofed, no doors. */
export const PLAIN: HouseLook = { roof: "flat", tile: "#b8a282", wall: "#ebe9de", openings: [] };

/** Ids are written in either case (Swift writes them upper); a look is kept
 *  under the lower. */
export const lookOf = (looks: HouseLooks | null | undefined, id: string): HouseLook => looks?.[id.toLowerCase()] ?? PLAIN;

/* ── Walls ───────────────────────────────────────────────────────── */

/** One wall: where it starts, the way it runs, the way it faces, and how
 *  long it is. Seen from outside, it runs left to right. */
export interface Wall {
  a: XZ;
  b: XZ;
  u: XZ;
  out: XZ;
  len: number;
}

/**
 * A house's walls, from its outline. Corners on top of each other or along
 * a straight run don't make a wall, so a door can sit anywhere on a wall
 * that was traced in two goes. The same outline always gives the same
 * walls, in the same order, however it's turned or moved.
 */
export function wallsOf(outline: XZ[]): Wall[] {
  let area = 0;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++)
    area += outline[j][0] * outline[i][1] - outline[i][0] * outline[j][1];
  let ring = area > 0 ? [...outline].reverse() : [...outline];
  ring = ring.filter((p, i) => {
    const q = ring[(i + ring.length - 1) % ring.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05;
  });
  for (let pass = 0; pass < 3 && ring.length > 3; pass++) {
    const was = ring;
    ring = was.filter((p, i) => {
      const a = was[(i + was.length - 1) % was.length];
      const b = was[(i + 1) % was.length];
      const [ux, uz, vx, vz] = [p[0] - a[0], p[1] - a[1], b[0] - p[0], b[1] - p[1]];
      const l = Math.hypot(ux, uz) * Math.hypot(vx, vz) || 1;
      // Within a degree or so of straight on, it's one wall.
      return Math.abs(ux * vz - uz * vx) / l > 0.02 || ux * vx + uz * vz < 0;
    });
    if (ring.length < 3) return [];
    if (ring.length === was.length) break;
  }
  if (ring.length < 3) return [];
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u: XZ = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    return { a, b, u, out: [-u[1], u[0]], len };
  });
}

/** Room kept at a wall's ends, and between two openings. */
const END = 0.28;
const GAP = 0.2;

/**
 * The nearest place to `at` that an opening fits on a wall, or null when
 * there's no room near there. It catches on the wall's middle. `skip` is
 * one being moved, which isn't in its own way.
 */
export function fitOpening(wall: Wall, others: Opening[], kind: OpeningKind, at: number): number | null {
  const half = SIZES[kind].wide / 2;
  const lo = END + half;
  const hi = wall.len - END - half;
  if (hi < lo) return null;
  const taken = others.map((o) => {
    const r = SIZES[o.kind].wide / 2 + GAP + half;
    return [o.at - r, o.at + r];
  });
  const free = (x: number) => x >= lo - 1e-6 && x <= hi + 1e-6 && taken.every(([a, b]) => x <= a + 1e-6 || x >= b - 1e-6);
  const middle = wall.len / 2;
  if (Math.abs(at - middle) < 0.16 && free(middle)) return middle;
  const x = Math.min(hi, Math.max(lo, at));
  if (free(x)) return x;
  const spots = [lo, hi, ...taken.flat()].filter(free).sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
  return spots.length && Math.abs(spots[0] - at) < half + 0.9 ? spots[0] : null;
}

/** The openings that have a wall to be on, each where it fits. One that no
 *  longer fits is left out of the drawing, not out of the design. */
export function standing(walls: Wall[], openings: Opening[]): (Opening & { index: number })[] {
  const out: (Opening & { index: number })[] = [];
  openings.forEach((o, index) => {
    const wall = walls[o.wall];
    if (!wall) return;
    const at = fitOpening(wall, out.filter((q) => q.wall === o.wall), o.kind, o.at);
    if (at != null) out.push({ ...o, at, index });
  });
  return out;
}

/**
 * A look carried from one outline to another: the house was reshaped, so
 * its walls may be numbered differently. Each opening stays at its place on
 * the ground, on whichever new wall is there and faces the same way.
 */
export function carryLook(look: HouseLook, from: XZ[], to: XZ[]): HouseLook {
  if (!look.openings.length) return look;
  const [old, next] = [wallsOf(from), wallsOf(to)];
  // Moved or turned whole, or a wall only made longer: still the same walls.
  if (old.length === next.length) return look;
  const openings = look.openings.flatMap((o) => {
    const w = old[o.wall];
    if (!w) return [];
    const [x, z] = [w.a[0] + w.u[0] * o.at, w.a[1] + w.u[1] * o.at];
    let best: { wall: number; at: number } | null = null;
    let near = 1.5;
    next.forEach((v, wall) => {
      if (v.out[0] * w.out[0] + v.out[1] * w.out[1] < 0.5) return;
      const at = (x - v.a[0]) * v.u[0] + (z - v.a[1]) * v.u[1];
      const off = Math.abs((x - v.a[0]) * v.out[0] + (z - v.a[1]) * v.out[1]) + Math.max(0, -at, at - v.len);
      if (off < near) {
        near = off;
        best = { wall, at: Math.min(v.len, Math.max(0, at)) };
      }
    });
    return best ? [{ kind: o.kind, ...(best as { wall: number; at: number }) }] : [];
  });
  return { ...look, openings };
}

/**
 * An upload from a headset, with the looks the desk gave its houses: the
 * headset knows nothing of them and sends none. They're the project's own;
 * on the upload that first brings the corner walk, the plan's, whose houses
 * have just become the yard's, under the same ids.
 */
export function keepLooks(previous: ProjectFileJSON | null, upload: ProjectFileJSON, plan: HouseLooks | undefined): ProjectFileJSON {
  const walked = upload.outlinePlacement && !previous?.outlinePlacement;
  const looks = (walked && plan) || previous?.houseLooks;
  const out = { ...upload };
  delete out.houseLooks;
  if (looks) out.houseLooks = looks;
  return out;
}

/* ── Reading what's stored ───────────────────────────────────────── */

const COLOR = /^#[0-9a-f]{6}$/i;
const MAX_HOUSES = 40;
const MAX_OPENINGS = 80;

/** What's stored, checked. A bad look is dropped, never the plan it's on:
 *  it's only how a house is drawn. Undefined when there are none. */
export function parseLooks(raw: unknown, ids?: ReadonlySet<string>): HouseLooks | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: HouseLooks = {};
  let n = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = key.toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(id) || (ids && !ids.has(id)) || !value || typeof value !== "object") continue;
    if (++n > MAX_HOUSES) break;
    const v = value as Partial<HouseLook>;
    const openings = (Array.isArray(v.openings) ? v.openings : []).slice(0, MAX_OPENINGS).flatMap((o): Opening[] => {
      const { kind, wall, at } = (o ?? {}) as Partial<Opening>;
      if (!OPENINGS.includes(kind as OpeningKind)) return [];
      if (!Number.isInteger(wall) || wall! < 0 || wall! > 400) return [];
      if (typeof at !== "number" || !Number.isFinite(at) || at < 0 || at > 400) return [];
      return [{ kind: kind as OpeningKind, wall: wall!, at }];
    });
    out[id] = {
      roof: ROOFS.includes(v.roof as RoofKind) ? (v.roof as RoofKind) : PLAIN.roof,
      tile: typeof v.tile === "string" && COLOR.test(v.tile) ? v.tile.toLowerCase() : PLAIN.tile,
      wall: typeof v.wall === "string" && COLOR.test(v.wall) ? v.wall.toLowerCase() : PLAIN.wall,
      openings,
    };
  }
  return Object.keys(out).length ? out : undefined;
}
