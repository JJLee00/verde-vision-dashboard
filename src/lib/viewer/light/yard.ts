// The yard as the light renderer builds it: the ground and its gravel,
// paving and turf, pools with everything in them, and the buildings. It
// comes in as scene feet and goes out as meshes in metres, about the
// yard's middle.

import { surfaceStyle } from "@/lib/surfaces";
import { paving, stoneFor } from "@/lib/pool/stone";
import { WATER_Y } from "@/lib/pool/design";
import { MADE } from "@/lib/pool/basin";
import { BUILDINGS, lookOf, type HouseLooks } from "@/lib/house/look";
import type { Scene, SceneBasin } from "../scene";
import { addRoof, addWalls, topOf, type Building } from "./house";
import { add, clamp, cross, hex, lerp, M, MAX_EMITTERS, Mesh, mix, noise, norm, rng, shade, smooth, sub, type V3 } from "./mesh";
import { buildingAt, COPING_AT, COPING_ROUND, drops, lifts, marks, PAVE_OUT, POOL_AT, reachedAt, sinks, SPREAD, spreads, sprouts, STANDS, surfaceAt, type Rise, type Way } from "./rise";
import { area2, areaOf, contains, edgeDistance, fill, hull, offset, tidy, type XZ } from "./shape";

export const FT = 0.3048;
export { WATER_Y };

/** How high each thing lies. The plants and the dashed lines over the yard
 *  stand at PLANT_Y, so ground is kept under it and paving over. */
export const GROUND_Y = -0.042;
export const PLANT_Y = -0.006;
const SLAB_Y = -0.022;

/** Paving photos, in the order the shader has them: the two stones a pool's
 *  coping is cut from, the same laid as a deck, then every paving style. */
export const PHOTOS = ["ivory", "silver", "ivory_deck", "silver_deck", ...paving.map((p) => `yard_${p.key}`)];
/** Metres one photo covers. */
export const PHOTO_SIZE = [1.5, 1.5, 3.6576, 3.6576, ...paving.map((p) => p.size)];
/** How deep its joints are cut, in metres from its darkest to its lightest. */
export const PHOTO_DEEP = [0.004, 0.004, 0.006, 0.006, ...paving.map((p) => ({ paver: 0.008, sierra: 0.009, flagstone: 0.011, turf: 0, concrete: 0.002, dg: 0.005 })[p.key] ?? 0.006)];

/** Everything the yard is made from that a change of design can change. */
export type LitYard = {
  /** Middle of the yard, in scene feet: the meshes' origin. */
  mid: [number, number];
  /** Keep shadow resolution tied to the design, independent of the outer soil. */
  reach: number;
  groundRadius: number;
  /** The tallest thing on it, in metres. */
  top: number;
  /** Ground, paving and turf roots: cut away where a pool is dug. */
  ground: Mesh;
  /** Gravel and grass: they catch light and shade but are too small to
   *  give any back. */
  fine: Mesh;
  /** Pools' walls, floors, steps and coping. */
  pools: Mesh;
  water: Mesh;
  /** Water running over a spillway. */
  falls: Mesh;
  /** Where the ground is dug out, and where a hot tub stands in that. */
  holes: XZ[][];
  rooms: XZ[][];
  /** Which paving photos are used. */
  photos: Set<number>;
  /** The plan's own outlines, for a look that rules them. */
  drawn: [XZ[], "lot" | "pool" | "coping" | "paved"][];
  /** Where the grass is in `fine`, between the gravel and the plan's lines. */
  grass: [from: number, to: number];
  /** How much of `ground` is paving: the open ground's after it. */
  paved: number;
  /** Whether a spot (scene feet) is on the ground that was laid. */
  covers(x: number, z: number): boolean;
};

export type YardSource = Pick<Scene, "boundary" | "features" | "hardscape" | "pools" | "instances" | "center">;

const Y: V3 = [0, 1, 0];

/** The scene's own shapes, without its plants: what the yard is rebuilt for. */
export const yardKeyOf = (s: YardSource) =>
  JSON.stringify([s.boundary, s.features, s.hardscape.map((h) => [h.style, h.stoneID, h.pts]), s.pools.map((p) => [p.stone, p.water, p.ledges, p.spas, p.basin?.pos, p.basin?.raw])]);

/** The buildings on it, in metres about `mid`. */
export function buildingsOf(s: Pick<YardSource, "features">, mid: [number, number], looks: HouseLooks | null | undefined): (Building & { id: string })[] {
  return s.features
    .filter((f) => BUILDINGS.includes(f.kind))
    .map((f) => ({
      id: f.id ?? "",
      outline: f.pts.map(([x, z]) => [(x - mid[0]) * FT, (z - mid[1]) * FT] as XZ),
      height: (f.kind === "Shed" ? 8 : 9) * FT,
      look: lookOf(looks, f.id ?? ""),
    }));
}

/** Only the parts that are `due`. */
export function buildHouses(list: Building[], lite: boolean, due: { walls: boolean; roofs: boolean }, way: Way): { walls?: Mesh; roofs?: Mesh } {
  const out: { walls?: Mesh; roofs?: Mesh } = {};
  if (due.walls) for (const [i, b] of ((out.walls = new Mesh(40000, way)), list).entries()) addWalls(out.walls, b, buildingAt(i));
  if (due.roofs) for (const [i, b] of ((out.roofs = new Mesh(60000, way)), list).entries()) addRoof(out.roofs, b, lite ? 4 : 6, buildingAt(i));
  return out;
}

export function buildYard(s: YardSource, lite: boolean): LitYard {
  const mid = s.center;
  const local = (pts: [number, number][]): XZ[] => pts.map(([x, z]) => [(x - mid[0]) * FT, (z - mid[1]) * FT]);

  const buildings = s.features.filter((f) => BUILDINGS.includes(f.kind)).map((f) => local(f.pts));
  const all: XZ[] = [
    ...local(s.boundary),
    ...s.features.flatMap((f) => local(f.pts)),
    ...s.hardscape.flatMap((h) => local(h.pts)),
    ...s.pools.flatMap((p) => local(p.stone)),
    ...s.instances.map((i): XZ => [(i.x - mid[0]) * FT, (i.z - mid[1]) * FT]),
  ];
  if (all.length < 3) all.push([-6, -6], [6, -6], [6, 6], [-6, 6]);
  // Keep the original design bounds for shadow maps and the inner gravel scatter.
  const round = hull(all);
  const size = Math.sqrt(areaOf(round)) || 6;
  const apron = clamp(size * 0.07, 1, 3.5);
  const fade = clamp(size * 0.16, 2.2, 8);
  const xs = round.map((p) => p[0]);
  const zs = round.map((p) => p[1]);
  const pad = apron + fade + 0.4;
  const [x0, x1, z0, z1] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad];

  const ground = new Mesh(90000);
  const fine = new Mesh(90000);
  const pools = new Mesh(20000);
  const water = new Mesh(512);
  const falls = new Mesh(512);
  const holes: XZ[][] = [];
  const rooms: XZ[][] = [];
  const photos = new Set<number>();
  const drawn: LitYard["drawn"] = s.boundary.length > 2 ? [[tidy(local(s.boundary)), "lot"]] : [];

  /* ── pools first: where they're dug, nothing else is laid ── */
  for (const p of s.pools) {
    drawn.push([local(p.stone), "coping"]);
    if (p.basin) {
      const b = p.basin;
      const solid = p.dry ?? b;
      holes.push(...b.holes.map(local));
      rooms.push(...b.rooms.map(local));
      addBasin(pools, solid, mid, p.dry != null, photos);
      if (b.water.length) {
        for (const h of b.holes) addWater(water, local(h), WATER_Y, false);
        addTubWater(water, falls, b, mid);
      }
    } else {
      holes.push(local(p.water));
      rooms.push(...p.spas.map((q) => local(q.stone)));
      addPlainPool(pools, water, local(p.water), local(p.stone), p.ledges.map(local));
      for (const q of p.spas) addPlainPool(pools, water, local(q.water), local(q.stone), [], 0.9, true);
    }
  }
  // A pool that was there already, traced as its water — unless one has been
  // designed in its place.
  for (const f of s.features) {
    if (f.kind !== "Pool") continue;
    const ring = tidy(local(f.pts));
    if (ring.length < 3 || s.pools.some((p) => contains(ring, ...local([p.middle])[0]))) continue;
    holes.push(ring);
    drawn.push([offset(ring, 0.28), "coping"]);
    addPlainPool(pools, water, ring, offset(ring, 0.28), []);
  }

  /* ── paving ── */
  const laid: XZ[][] = [];
  /** The plan's lines, and when each goes. */
  const lines: [XZ[], number][] = [...holes.map((r): [XZ[], number] => [r, COPING_AT]), ...buildings.map((r, i): [XZ[], number] => [r, buildingAt(i) + 0.5])];
  let order = 0;
  /** `loose` is laid stone by stone; the rest is poured, or rolled out. */
  const lay = (pts: XZ[], photo: number, col: V3, loose: boolean, flush = false) => {
    const ring = tidy(pts);
    if (ring.length < 3) return;
    const y = (flush ? GROUND_Y + 0.018 : SLAB_Y) + Math.min(order++, 10) * 0.0012;
    addSlab(ground, ring, y, photo, col, surfaceAt(laid.length), loose);
    lines.push([ring, surfaceAt(laid.length) + SPREAD * 0.85]);
    photos.add(photo);
    laid.push(ring);
  };
  const photoOf = (key: string) => PHOTOS.indexOf(`yard_${key}`);
  const white: V3 = [1, 1, 1];
  // What's there already is drawn plainly: nobody has said what it's made of.
  const CONCRETE = hex("#fbf3e6");
  for (const f of s.features) if (["Patio", "Driveway", "Walkway", "Deck"].includes(f.kind)) lay(local(f.pts), photoOf("concrete"), CONCRETE, false);
  const turf: { ring: XZ[]; at: number }[] = [];
  for (const h of s.hardscape) {
    const pts = local(h.pts);
    if (h.style === "pool") {
      const ring = tidy(pts);
      if (ring.length < 3) continue;
      holes.push(ring);
      drawn.push([offset(ring, 0.28), "coping"]);
      addPlainPool(pools, water, ring, offset(ring, 0.28), []);
      continue;
    }
    const stone = stoneFor(h.stoneID);
    if (stone) {
      // The photo is the plain stone's; its tint is the colour picked.
      lay(pts, stone.source === "ivory" ? 2 : 3, stone.tint as V3, true);
      continue;
    }
    const kind = surfaceStyle(h.style)?.case ?? "concrete";
    const key = kind === "decomposedGranite" ? "dg" : kind;
    // Turf is the one strong green, and a low sun would turn it lime.
    if (key === "turf") turf.push({ ring: tidy(pts), at: surfaceAt(laid.length) });
    lay(pts, Math.max(4, photoOf(key)), key === "turf" ? [0.74, 0.66, 0.86] : white, !["turf", "dg", "concrete"].includes(key), key === "dg");
  }

  const paved = ground.ni;

  /* ── the ground ── */
  const swell = (x: number, z: number) => GROUND_Y + noise(x * 0.5, 3, z * 0.5) * 0.01 + noise(x * 2.1, 9, z * 2.1) * 0.005;
  // Continue the same mesh past the lot. Only the outer cells grow wider.
  const extension = 10;
  const outerSteps = lite ? 10 : 16;
  const step = Math.max(0.11, Math.max(x1 - x0, z1 - z0) / (lite ? 150 : 200));
  const axis = (lo: number, hi: number) => {
    const count = Math.ceil((hi - lo) / step);
    const extra = Array.from({ length: outerSteps }, (_, i) => {
      const t = (i + 1) / outerSteps;
      return extension * t * (.2 + .8 * t);
    });
    return [
      ...extra.map(d => lo - d).reverse(),
      ...Array.from({ length: count + 1 }, (_, i) => lerp(lo, hi, i / count)),
      ...extra.map(d => hi + d),
    ];
  };
  const gridX = axis(x0, x1), gridZ = axis(z0, z1);
  const nx = gridX.length - 1, nz = gridZ.length - 1;
  const falloff = (d: number) => Math.max(0, d - apron - extension * .3) / (fade + extension * .7);
  const [base, pale, dark] = [hex("#cdb297"), hex("#dcc8ac"), hex("#b0937f")];
  const beyond = (x: number, z: number) => (contains(round, x, z) ? 0 : edgeDistance(round, x, z));
  const ids = new Int32Array((nx + 1) * (nz + 1)).fill(-1);

  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const x = gridX[i];
      const z = gridZ[j];
      const d = beyond(x, z);
      if (d > apron + fade + extension + 2) continue;
      const e = 0.04;
      const k = noise(x * 0.8, 1, z * 0.8);
      const c = mix(mix(base, pale, smooth(-0.2, 0.7, k)), dark, smooth(0.1, 0.8, noise(x * 0.45 + 9, 4, z * 0.45)) * 0.5);
      const n = norm([swell(x - e, z) - swell(x + e, z), 2 * e, swell(x, z - e) - swell(x, z + e)]);
      // How far into the fade it is, 0 to 1 and on.
      ids[j * (nx + 1) + i] = ground.v([x, swell(x, z), z], n, c, M.ground, falloff(d));
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * (nx + 1) + i;
      const [a, b, c, d] = [ids[k], ids[k + 1], ids[k + nx + 2], ids[k + nx + 1]];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      ground.q(a, d, c, b);
    }

  /* ── gravel: a scatter of small stones, thin on a big yard ── */
  const gravelEdge = apron + fade * .65;
  addGravel(fine, [x0, x1, z0, z1], (x, z) => {
    const d = beyond(x, z);
    if (d > gravelEdge) return null;
    for (const r of buildings) if (contains(r, x, z) || edgeDistance(r, x, z) < 0.05) return null;
    for (const r of laid) if (contains(r, x, z) || edgeDistance(r, x, z) < 0.05) return null;
    for (const r of holes) if (contains(r, x, z) || edgeDistance(r, x, z) < 0.36) return null;
    for (const r of rooms) if (contains(r, x, z) || edgeDistance(r, x, z) < 0.12) return null;
    return [swell(x, z), 0, 0];
  }, lite ? 4200 : 11000);
  // Keep the original scatter inside the property. Budget a separate pass
  // for the outer band so it never thins the gravel around the plants.
  addGravel(fine, [x0 - extension, x1 + extension, z0 - extension, z1 + extension], (x, z) => {
    const d = beyond(x, z);
    if (d <= gravelEdge || falloff(d) >= .92) return null;
    return [swell(x, z), falloff(d), d - gravelEdge];
  }, lite ? 2200 : 5600);
  const loose = fine.ni;

  /* ── turf ── */
  const lawns = turf.filter((t) => t.ring.length > 2);
  const lawn = lawns.reduce((t, r) => t + areaOf(r.ring), 0);
  const blades = lite ? 14000 : 34000;
  for (const { ring, at } of lawns) addGrass(fine, ring, holes, (blades * areaOf(ring)) / Math.max(lawn, 1), clamp(Math.sqrt(lawn / 40), 1, 2.6), at);

  const grass: LitYard["grass"] = [loose, fine.ni];

  // Under the ground, but for when the yard builds itself on them.
  const pen = clamp(size * 0.0035, 0.035, 0.11);
  for (const [r, until] of lines) addLine(fine, r, pen, until);

  for (const r of holes) drawn.push([r, "pool"]);
  for (const r of laid) drawn.push([r, "paved"]);

  const houses = buildingsOf(s, mid, null);
  const reach = Math.max(...[[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => Math.hypot(x, z))) * 0.86;
  const covers = (x: number, z: number) => beyond((x - mid[0]) * FT, (z - mid[1]) * FT) < apron * 0.8;
  const groundRadius = Math.hypot(Math.max(-x0, x1) + extension, Math.max(-z0, z1) + extension);
  return { mid, reach, groundRadius, top: Math.max(3, ...houses.map(topOf)), ground, fine, pools, water, falls, holes, rooms, photos, drawn, grass, paved, covers };
}

/* ── Laying ──────────────────────────────────────────────────────── */

/** The middle of a shape, and how far it is from there to its furthest corner. */
function middleOf(ring: XZ[]): { x: number; z: number; far: number } {
  const n = ring.length;
  const [x, z] = [0, 1].map((k) => (Math.min(...ring.map((p) => p[k])) + Math.max(...ring.map((p) => p[k]))) / 2);
  const c: XZ = contains(ring, x, z) ? [x, z] : [ring.reduce((t, p) => t + p[0], 0) / n, ring.reduce((t, p) => t + p[1], 0) / n];
  return { x: c[0], z: c[1], far: Math.max(0.1, ...ring.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]))) };
}

/** A shape cut into squares of `size`, each whole in itself. */
function cutUp(ring: XZ[], size: number, put: (piece: XZ[], i: number, j: number) => void) {
  const t = new Mesh(64);
  fill(t, ring, 1e9, (x, z) => ({ p: [x, 0, z], n: Y, c: [1, 1, 1] }), 0);
  const clip = (pts: XZ[], k: 0 | 1, v: number, side: 1 | -1) => {
    const out: XZ[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
      const [da, db] = [(a[k] - v) * side, (b[k] - v) * side];
      if (da >= 0) out.push(a);
      if (da >= 0 === db >= 0) continue;
      const s = da / (da - db);
      const p: XZ = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
      p[k] = v;
      out.push(p);
    }
    return out;
  };
  for (let q = 0; q < t.ni; q += 3) {
    const tri = [0, 1, 2].map((c): XZ => [t.p[t.i[q + c] * 3], t.p[t.i[q + c] * 3 + 2]]);
    const [i0, i1] = [Math.floor(Math.min(...tri.map((p) => p[0])) / size), Math.floor(Math.max(...tri.map((p) => p[0])) / size)];
    for (let i = i0; i <= i1; i++) {
      const strip = clip(clip(tri, 0, i * size, 1), 0, (i + 1) * size, -1);
      if (strip.length < 3) continue;
      const [j0, j1] = [Math.floor(Math.min(...strip.map((p) => p[1])) / size), Math.floor(Math.max(...strip.map((p) => p[1])) / size)];
      for (let j = j0; j <= j1; j++) {
        const piece = clip(clip(strip, 1, j * size, 1), 1, (j + 1) * size, -1);
        if (piece.length > 2 && areaOf(piece) > 1e-6) put(piece, i, j);
      }
    }
  }
}

/** A line of the plan on the ground, kept under it. */
function addLine(g: Mesh, ring: XZ[], wide: number, until: number) {
  const r = tidy(ring);
  if (r.length < 3) return;
  const [a, b] = [offset(r, wide / 2), offset(r, -wide / 2)];
  g.from = marks(until);
  const ink = hex("#141d1b");
  const s = g.nv;
  for (const q of [a, b]) for (const [x, z] of q) g.v([x, GROUND_Y + 0.014 - 0.3, z], Y, ink, M.wood);
  const n = r.length;
  for (let i = 0; i < n; i++) g.q(s + i, s + ((i + 1) % n), s + n + ((i + 1) % n), s + n + i);
  g.from = STANDS;
}

/** A paved area: its top, and an edge rounding down into the ground. `at`
 *  is when it starts going down as the yard builds itself. */
function addSlab(g: Mesh, ring: XZ[], y: number, photo: number, col: V3, at: number, loose: boolean) {
  const m = M.paved + photo;
  const area = areaOf(ring);
  const step = area > 160 ? 0.55 : area > 60 ? 0.4 : 0.3;
  const c0 = middleOf(ring);
  if (loose) {
    const size = Math.max(step, Math.sqrt(area / 2600));
    cutUp(ring, size, (piece, i, j) => {
      const [x, z] = [(i + 0.5) * size, (j + 0.5) * size];
      g.from = drops(x, z, at + PAVE_OUT * Math.min(1, Math.hypot(x - c0.x, z - c0.z) / c0.far) + (((i * 73 + j * 151) % 97) / 97) ** 2 * 0.12);
      const s = g.nv;
      for (const p of piece) g.v([p[0], y, p[1]], Y, col, m, y);
      for (let k = 2; k < piece.length; k++) g.t(s, s + k - 1, s + k);
    });
    g.from = lifts(at + PAVE_OUT);
  } else {
    g.from = spreads(c0.x, c0.z, at);
    fill(g, ring, step, (x, z) => ({ p: [x, y, z], n: Y, c: col }), m, y);
  }
  const s = area2(ring) > 0 ? 1 : -1;
  const lip = offset(ring, 0.012);
  const edge = shade(col, 0.9);
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const [a, b, c, d] = [ring[i], ring[j], lip[i], lip[j]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const N: V3 = [(s * (b[1] - a[1])) / l, 0, (-s * (b[0] - a[0])) / l];
    const turn = norm([N[0], 1, N[2]]);
    g.grid(
      Math.max(1, Math.ceil(l / 0.35)),
      2,
      (u, v) => {
        const [p, q] = v < 0.25 ? [a, b] : [c, d];
        return { p: [lerp(p[0], q[0], u), v < 0.25 ? y : v < 0.75 ? y - 0.012 : y - 0.12, lerp(p[1], q[1], u)], n: v < 0.75 ? turn : N, c: edge };
      },
      m,
      y,
    );
  }
  g.from = STANDS;
}

const ICO = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const at = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
    [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(norm);
  const f = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  // The underside is never seen.
  const up: number[] = [];
  for (let i = 0; i < f.length; i += 3) if (at[f[i]][1] + at[f[i + 1]][1] + at[f[i + 2]][1] > -0.5) up.push(f[i], f[i + 1], f[i + 2]);
  return { at, f: up };
})();

function addGravel(g: Mesh, [x0, x1, z0, z1]: number[], ground: (x: number, z: number) => [height: number, fade: number, outside: number] | null, most: number) {
  const r = rng(11);
  const cols = ["#cdb39b", "#bda28e", "#e6d9c7", "#b39a90", "#c2b1ac", "#a8958f", "#d8c2a6", "#c9aa96"].map(hex);
  const area = (x1 - x0) * (z1 - z0);
  const n = Math.min(most, area * 26);
  const grow = clamp(Math.sqrt(area / (most / 26)) ** 0.6, 1, 1.9);
  for (let k = 0; k < n; k++) {
    const [x, z] = [lerp(x0, x1, r()), lerp(z0, z1, r())];
    const [big, wide, flat, tone, hue, turn] = [r(), r(), r(), r(), r(), r()];
    if (noise(x * 0.9, 7, z * 0.9) < -0.1 && r() < 0.6) continue;
    const lies = ground(x, z);
    if (!lies) continue;
    const [at, far, outside] = lies;
    const S = (0.012 + big ** 3 * 0.035) * grow;
    const [sx, sy] = [S * (1 + wide * 0.6), S * (0.55 + flat * 0.3)];
    const c = shade(cols[Math.min(cols.length - 1, (hue * cols.length) | 0)], 0.9 + tone * 0.2);
    const [cs, sn] = [Math.cos(turn * 6.3), Math.sin(turn * 6.3)];
    const s = g.nv;
    for (const v of ICO.at) {
      const b = 0.85 + r() * 0.3;
      const [px, pz] = [v[0] * sx * b, v[2] * S * b];
      g.v([x + px * cs - pz * sn, at + sy * 0.35 + v[1] * sy * b, z + px * sn + pz * cs], norm([v[0], v[1] + 0.9, v[2]]), c, M.rock, far, outside);
    }
    for (let i = 0; i < ICO.f.length; i += 3) g.t(s + ICO.f[i], s + ICO.f[i + 1], s + ICO.f[i + 2]);
  }
}

/** Grass blades over a lawn, standing on its slab. */
function addGrass(g: Mesh, ring: XZ[], holes: XZ[][], n: number, big: number, at: number) {
  const r = rng(29);
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const greens = ["#4f6b37", "#5a7540", "#435e35", "#6b8249", "#54703c"].map(hex);
  // It stands up as the lawn under it gets there: how far out a blade is,
  // of the way from the middle to the edge beyond it.
  const c0 = middleOf(ring);
  const out = (x: number, z: number) => {
    const [dx, dz] = [x - c0.x, z - c0.z];
    let far = 1;
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
      const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
      const d = dx * ez - dz * ex;
      if (Math.abs(d) < 1e-9) continue;
      const t = ((a[0] - c0.x) * ez - (a[1] - c0.z) * ex) / d;
      const u = ((a[0] - c0.x) * dz - (a[1] - c0.z) * dx) / d;
      if (u >= 0 && u <= 1 && t > far) far = t;
    }
    return 1 / far;
  };
  const tries = (n * (x1 - x0) * (z1 - z0)) / Math.max(areaOf(ring), 0.1);
  for (let k = 0; k < tries; k++) {
    const [x, z, a, lean, h, hue] = [lerp(x0, x1, r()), lerp(z0, z1, r()), r() * 6.283, r(), r(), r()];
    if (!contains(ring, x, z) || holes.some((q) => contains(q, x, z) || edgeDistance(q, x, z) < 0.3)) continue;
    const tall = (0.028 + h * 0.022) * big ** 0.5;
    const w = 0.0075 * big;
    const [cs, sn] = [Math.cos(a), Math.sin(a)];
    const tone = noise(x * 1.1, 2, z * 1.1) * 0.1 + 0.95;
    const c = shade(greens[Math.min(greens.length - 1, (hue * greens.length) | 0)], tone);
    const tip = lean * 0.6 * tall;
    const N = norm([-sn * 0.35, 1, cs * 0.35]);
    const y = SLAB_Y;
    g.from = sprouts(x, z, reachedAt(at, out(x, z)));
    const i = g.v([x - cs * w, y, z - sn * w], N, shade(c, 0.62), M.grass);
    g.v([x + cs * w, y, z + sn * w], N, shade(c, 0.62), M.grass);
    g.v([x - sn * tip, y + tall, z + cs * tip], N, shade(c, 1.12), M.grass);
    g.t(i, i + 1, i + 2);
  }
  g.from = STANDS;
}

/* ── Pools ───────────────────────────────────────────────────────── */

const NO_WATER = -99;

/** A pool from the builder: its own shapes, welded so curves are smooth and
 *  corners are not. `full` is whether there's water in it. */
function addBasin(g: Mesh, b: SceneBasin, mid: [number, number], full: boolean, photos: Set<number>) {
  const n = b.pos.length / 3;
  const at: V3[] = [];
  for (let i = 0; i < n; i++) at.push([(b.pos[i * 3] - mid[0]) * FT, b.pos[i * 3 + 1] * FT, (b.pos[i * 3 + 2] - mid[1]) * FT]);
  const local = (r: [number, number][]): XZ[] => r.map(([x, z]) => [(x - mid[0]) * FT, (z - mid[1]) * FT]);
  const [hole, rooms] = [b.holes.map(local), b.rooms.map(local)];
  const stone = stoneFor(b.stoneID);
  const photo = stone ? (stone.source === "ivory" ? 0 : 1) : -1;
  if (photo >= 0) photos.add(photo);
  // A tub's water is its own: as high as the tub stands.
  const tub = b.tubOver.concat(b.tubUnder);
  void tub;

  /** How far along the nearest ring a spot on it is: its tiles' places. */
  const rings = [...hole, ...rooms].map((r) => {
    const run = [0];
    for (let i = 0; i < r.length; i++) run.push(run[i] + Math.hypot(r[(i + 1) % r.length][0] - r[i][0], r[(i + 1) % r.length][1] - r[i][1]));
    return { r, run };
  });
  const along = (x: number, z: number) => {
    let [best, s] = [Infinity, 0];
    for (const { r, run } of rings)
      for (let i = 0; i < r.length; i++) {
        const [a, c] = [r[i], r[(i + 1) % r.length]];
        const l = run[i + 1] - run[i] || 1e-6;
        const t = clamp(((x - a[0]) * (c[0] - a[0]) + (z - a[1]) * (c[1] - a[1])) / (l * l), 0, 1);
        const d = Math.hypot(a[0] + (c[0] - a[0]) * t - x, a[1] + (c[1] - a[1]) * t - z);
        if (d < best) [best, s] = [d, run[i] + l * t];
      }
    return s;
  };

  const tris = [...b.under, ...b.over];
  // Faces that meet within about 35° share a facing there.
  const faces: { n: V3; area: V3 }[] = [];
  const spots = new Map<string, number[]>();
  const key = (p: V3) => `${Math.round(p[0] * 500)},${Math.round(p[1] * 500)},${Math.round(p[2] * 500)}`;
  for (let t = 0; t < tris.length; t += 3) {
    const [p, q, r] = [at[tris[t]], at[tris[t + 1]], at[tris[t + 2]]];
    const c = cross(sub(q, p), sub(r, p));
    // Every face is seen from above or from inside the pool.
    const f = { n: norm(c), area: c };
    if (f.n[1] < -0.02) {
      f.n = f.n.map((v) => -v);
      f.area = f.area.map((v) => -v);
    }
    faces.push(f);
    for (const k of [p, q, r].map(key)) {
      const list = spots.get(k);
      if (list) list.push(t / 3);
      else spots.set(k, [t / 3]);
    }
  }
  // The basin sinks, and its stone comes up round it, once round the rim.
  const length = Math.max(1, ...rings.map((r) => r.run[r.run.length - 1]));
  const coping = (p: V3): Rise => (p[1] > 0.15 ? sinks(POOL_AT) : lifts(COPING_AT + (COPING_ROUND * along(p[0], p[2])) / length));
  const made = new Map<string, number>();
  for (let t = 0; t < tris.length; t += 3) {
    const f = faces[t / 3];
    const ids = [0, 1, 2].map((c) => {
      const i = tris[t + c];
      const p = at[i];
      let N: V3 = [0, 0, 0];
      for (const o of spots.get(key(p))!) {
        const d = faces[o].n[0] * f.n[0] + faces[o].n[1] * f.n[1] + faces[o].n[2] * f.n[2];
        if (Math.abs(d) > 0.82) N = add(N, faces[o].area, d < 0 ? -1 : 1);
      }
      N = norm(N);
      const what = b.raw[i * 4 + 3];
      const k = `${i},${Math.round(N[0] * 20)},${Math.round(N[1] * 20)},${Math.round(N[2] * 20)}`;
      const seen = made.get(k);
      if (seen !== undefined) return seen;
      let col: V3 = [b.raw[i * 4] / 255, b.raw[i * 4 + 1] / 255, b.raw[i * 4 + 2] / 255];
      let id: number;
      g.from = what === MADE.stone ? coping(p) : sinks(POOL_AT);
      if (what === MADE.stone) {
        const uv = b.stoneUV?.[i];
        if (photo >= 0 && uv) {
          col = stone!.tint as V3;
          // Its place along the rim and across it: where the photo goes,
          // and where one stone ends and the next begins.
          id = g.v(p, N, col, M.paved + photo, uv[0] + 1000, uv[1]);
        } else id = g.v(p, N, col, M.stone, 3);
      } else {
        // Which water it's under: a tub's own, inside one that stands up.
        const inTub = rooms.some((r) => contains(r, p[0], p[2]));
        const level = full && !inTub ? WATER_Y : NO_WATER;
        const tile = what === MADE.tile;
        id = g.v(p, N, col, M.pool, tile ? 1 + along(p[0], p[2]) : 0, inTub && full ? tubLevel(b, p, mid) : level);
      }
      made.set(k, id);
      return id;
    });
    g.t(ids[0], ids[1], ids[2]);
  }
  g.from = STANDS;
}

/** The water in the hot tub round a spot: the flat disc in `tubOver` or
 *  `tubUnder` nearest it. A dry basin has none, so it's the pool's. */
const levels = new WeakMap<SceneBasin, { x: number; z: number; y: number }[]>();
function tubLevel(b: SceneBasin, p: V3, mid: [number, number]) {
  let list = levels.get(b);
  if (!list) {
    // Each tub's stone is the highest thing in its room.
    list = b.rooms.map((r) => {
      let top = -Infinity;
      for (let i = 0; i < b.pos.length / 3; i++)
        if (b.raw[i * 4 + 3] === MADE.tile && contains(r, b.pos[i * 3], b.pos[i * 3 + 2])) top = Math.max(top, b.pos[i * 3 + 1]);
      const n = r.length;
      return { x: (r.reduce((s, q) => s + q[0], 0) / n - mid[0]) * FT, z: (r.reduce((s, q) => s + q[1], 0) / n - mid[1]) * FT, y: top * FT + WATER_Y };
    });
    levels.set(b, list);
  }
  let best = list[0];
  for (const l of list) if (Math.hypot(l.x - p[0], l.z - p[2]) < Math.hypot(best.x - p[0], best.z - p[2])) best = l;
  return best?.y ?? WATER_Y;
}

/** A sheet of still water over a ring. `own` is a tub's: the pool's mirror
 *  isn't at its height. */
function addWater(g: Mesh, ring: XZ[], y: number, own: boolean) {
  // Space lights by perimeter so curved edges get the same density as straight walls.
  const lengths = ring.map(([x,z], i) => {
    const b = ring[(i+1) % ring.length];
    return Math.hypot(b[0]-x, b[1]-z);
  });
  const perimeter = lengths.reduce((a,b) => a+b, 0);
  const count = Math.min(MAX_EMITTERS - g.emitters.length/4, Math.max(1, Math.round(perimeter / 6)));
  let edge = 0, offset = 0;
  for (let i = 0; i < count && perimeter > 0; i++) {
    const distance = perimeter * (i + .5) / count;
    while (offset + lengths[edge] <= distance) offset += lengths[edge++];
    const a = ring[edge], b = ring[(edge+1) % ring.length];
    const t = (distance - offset) / lengths[edge];
    g.emitters.push(lerp(a[0],b[0],t), y - .32, lerp(a[1],b[1],t), own ? .55 : 1);
  }
  fill(g, ring, 50, (x, z) => ({ p: [x, y, z], n: Y, c: [1, 1, 1] }), 0, own ? 1 : 0);
}

/** Hot tubs' water, and what runs over their spillways. */
function addTubWater(water: Mesh, falls: Mesh, b: SceneBasin, mid: [number, number]) {
  const put = (g: Mesh, tris: number[], keep: (a: number, y: boolean) => boolean, own: number) => {
    const ids = new Map<number, number>();
    for (let t = 0; t < tris.length; t += 3) {
      const v = [tris[t], tris[t + 1], tris[t + 2]];
      const ys = v.map((i) => b.pos[i * 3 + 1]);
      const still = Math.max(...ys) - Math.min(...ys) < 1e-4;
      if (!keep(b.col[v[0] * 4 + 3], still)) continue;
      const out = v.map((i) => {
        let k = ids.get(i);
        if (k === undefined) {
          const p: V3 = [(b.pos[i * 3] - mid[0]) * FT, b.pos[i * 3 + 1] * FT, (b.pos[i * 3 + 2] - mid[1]) * FT];
          k = g.v(p, Y, [b.col[i * 4] / 255, b.col[i * 4 + 1] / 255, b.col[i * 4 + 2] / 255], 0, own, b.col[i * 4 + 3] / 255);
          ids.set(i, k);
        }
        return k;
      });
      g.t(out[0], out[1], out[2]);
    }
  };
  const is = (i: number) => b.raw[i * 4 + 3] === MADE.water;
  const still = (list: number[]) => list.filter((_, t) => is(list[t - (t % 3)]));
  const run = (list: number[]) => list.filter((_, t) => !is(list[t - (t % 3)]));
  for (const list of [b.tubOver, b.tubUnder]) {
    put(water, still(list), () => true, 1);
    put(falls, run(list), () => true, 0);
  }
  put(falls, b.spill, () => true, 0);
}

const PLASTER = hex("#a9d6d6");
const TILE = hex("#4f97a0");
const COPING = hex("#e6dac4");

/** A pool with only its outline to go on: straight walls, a flat floor, a
 *  band of tile and a stone edge. */
function addPlainPool(g: Mesh, water: Mesh, ring0: XZ[], stone0: XZ[], ledges: XZ[][], deep = 1.4, own = false) {
  const ring = tidy(ring0);
  if (ring.length < 3) return;
  const s = area2(ring) > 0 ? 1 : -1;
  g.from = sinks(POOL_AT);
  let run = 0;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const N: V3 = [(-s * (b[1] - a[1])) / l, 0, (s * (b[0] - a[0])) / l];
    const wall = (y0: number, y1: number, rows: number, col: V3, tile: boolean) =>
      (() => {
        const first = g.nv;
        const cols = Math.max(1, Math.ceil(l / 0.3));
        for (let j = 0; j <= rows; j++)
          for (let k = 0; k <= cols; k++) {
            const t = k / cols;
            g.v([lerp(a[0], b[0], t), lerp(y0, y1, j / rows), lerp(a[1], b[1], t)], N, col, M.pool, tile ? 1 + run + l * t : 0, WATER_Y);
          }
        for (let j = 0; j < rows; j++)
          for (let k = 0; k < cols; k++) {
            const q = first + j * (cols + 1) + k;
            g.q(q, q + 1, q + cols + 2, q + cols + 1);
          }
      })();
    wall(0, -0.19, 1, TILE, true);
    wall(-0.19, -deep, 5, PLASTER, false);
    run += l;
  }
  const first = g.nv;
  fill(g, ring, 0.4, (x, z) => ({ p: [x, -deep, z], n: Y, c: PLASTER }), M.pool);
  for (let i = first; i < g.nv; i++) g.a[i * 2 + 1] = WATER_Y;
  for (const l of ledges) {
    const r = tidy(l);
    if (r.length < 3) continue;
    const from = g.nv;
    fill(g, r, 0.4, (x, z) => ({ p: [x, -0.38, z], n: Y, c: PLASTER }), M.pool);
    for (let i = 0; i < r.length; i++) {
      const [a, b] = [r[i], r[(i + 1) % r.length]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const o = area2(r) > 0 ? 1 : -1;
      g.grid(Math.max(1, Math.ceil(len / 0.4)), 2, (u, v) => ({ p: [lerp(a[0], b[0], u), lerp(-0.38, -deep, v), lerp(a[1], b[1], u)], n: [(o * (b[1] - a[1])) / len, 0, (-o * (b[0] - a[0])) / len], c: PLASTER }), M.pool);
    }
    for (let i = from; i < g.nv; i++) g.a[i * 2 + 1] = WATER_Y;
  }
  addWater(water, ring, WATER_Y, own);

  // The stone round it, from the water's edge out: one ring to the other
  // when they match corner for corner, as they do when one was made from
  // the other; else the outer one laid whole, and the pool dug through it.
  const top = 0.012;
  const outer = stone0.length === ring0.length ? stone0 : null;
  g.from = lifts(COPING_AT);
  if (outer && ring.length === ring0.length) {
    let far = 0;
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const [a, b, c, d] = [ring[i], ring[j], outer[i], outer[j]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      g.from = lifts(COPING_AT + (COPING_ROUND * far) / run);
      const rows = [[-0.12, -0.04], [-0.12, 0.004], [-0.06, top], [0.94, top], [1, top - 0.012], [1, -0.1]];
      g.grid(
        Math.max(1, Math.ceil(l / 0.3)),
        rows.length - 1,
        (u, v) => {
          const [t, y] = rows[Math.round(v * (rows.length - 1))];
          const p: XZ = [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
          const q: XZ = [lerp(c[0], d[0], u), lerp(c[1], d[1], u)];
          const w = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
          const o: V3 = [(q[0] - p[0]) / w, 0, (q[1] - p[1]) / w];
          const k = v < 0.1 ? -1 : v < 0.3 ? -0.9 : v > 0.9 ? 1 : v > 0.7 ? 0.7 : 0;
          return { p: [lerp(p[0], q[0], t), y, lerp(p[1], q[1], t)], n: norm([o[0] * k, 1 - Math.abs(k), o[2] * k]), c: COPING };
        },
        M.stone,
        3,
      );
      far += l;
    }
  } else {
    fill(g, tidy(stone0), 0.3, (x, z) => ({ p: [x, top, z], n: Y, c: COPING }), M.stone, 4);
  }
  g.from = STANDS;
}
