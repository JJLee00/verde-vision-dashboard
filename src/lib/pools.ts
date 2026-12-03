import polygonClipping, { type Pair, type Polygon } from "polygon-clipping";
import { gridPrice, type PriceBook } from "@/lib/price-book";
import type { LocalPoint, PoolAreaJSON } from "@/lib/viewer/types";

// Pools on the estimate (Dec 2 2026): the water by the square foot, and a
// set price for each add-on — steps, a bench, a baja shelf, a hot tub, a hot
// tub's spillway. Mirrors PoolEstimate.swift in the app.
//
// The dashboard has no pool geometry, so the headset works the numbers out
// and uploads them with each pool: `estimate` (square feet of water and how
// many of each add-on) and `cover` (the ground the pool takes up, coping and
// hot tubs' stone included, as [x, z] rings in local metres). A patio traced
// round a pool is priced less that ground, as on the headset.
//
// PRICES are the org's, typed in the Pools card on the Hardscape Prices page
// and stored in plant_prices like every other price, so the headset reads
// them from the same /api/prices grid: "pool:water" under sqft / labor_sqft,
// "pool:<part>" under each / labor_each. A blank is $0.

export const POOL_WATER_KEY = "pool:water";
export const POOL_WATER_TITLE = "Pool";
export const POOL_SQFT = { price: "sqft", labor: "labor_sqft" } as const;
export const POOL_EACH = { price: "each", labor: "labor_each" } as const;

export const POOL_PARTS = [
  { part: "steps", title: "Pool steps" },
  { part: "bench", title: "Pool bench" },
  { part: "baja", title: "Baja shelf" },
  { part: "spa", title: "Hot tub" },
  { part: "spillway", title: "Hot tub spillway" },
] as const;

export type PoolPart = (typeof POOL_PARTS)[number]["part"];
export const poolPartKey = (part: PoolPart) => `pool:${part}`;

/** One estimate line a pool makes. */
export type PoolLine = {
  arKey: string;
  description: string;
  quantity: number;
  unit: "ft²" | "each";
  price: number;
  labor: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The water, then each add-on there is any of, at the org's prices. */
export function poolLines(pool: PoolAreaJSON, book: PriceBook): PoolLine[] {
  const e = pool.estimate;
  if (!e) return [];
  const lines: PoolLine[] = [];
  const water = round2(Number(e.waterSquareFeet ?? 0));
  if (water > 0) {
    lines.push({
      arKey: `pool:${pool.id}`,
      description: POOL_WATER_TITLE,
      quantity: water,
      unit: "ft²",
      price: gridPrice(book.prices, POOL_WATER_KEY, POOL_SQFT.price),
      labor: gridPrice(book.prices, POOL_WATER_KEY, POOL_SQFT.labor),
    });
  }
  for (const { part, title } of POOL_PARTS) {
    const n = Number(e[part] ?? 0);
    if (!(n > 0)) continue;
    lines.push({
      arKey: `pool:${pool.id}:${part}`,
      description: title,
      quantity: n,
      unit: "each",
      price: gridPrice(book.prices, poolPartKey(part), POOL_EACH.price),
      labor: gridPrice(book.prices, poolPartKey(part), POOL_EACH.labor),
    });
  }
  return lines;
}

/** Every pool's ground, as rings to take out of the surfaces round them. */
export function poolCover(pools: PoolAreaJSON[] | null | undefined): Pair[][] {
  return (pools ?? []).flatMap((p) =>
    (p.cover ?? []).filter((ring) => ring.length >= 3).map((ring) => ring.map(([x, z]) => [x, z] as Pair))
  );
}

const SQ_FT_PER_SQ_M = 10.7639;

function ringArea(ring: Pair[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    sum += ax * bz - bx * az;
  }
  return Math.abs(sum) / 2;
}

/**
 * A traced surface's square feet less any pool in it — what the headset
 * prices (HardscapeArea.areaSquareFeet(around:)). Null when no pool touches
 * it, so the caller keeps its own whole-area figure.
 */
export function surfaceSqFtLessPools(vertices: LocalPoint[], cover: Pair[][]): number | null {
  if (vertices.length < 3 || cover.length === 0) return null;
  const outline: Pair[] = vertices.map((v) => [v.positionX, v.positionZ]);
  const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const near = cover.filter((ring) => {
    const rx = ring.map((p) => p[0]), rz = ring.map((p) => p[1]);
    return Math.min(...rx) < maxX && Math.max(...rx) > minX && Math.min(...rz) < maxZ && Math.max(...rz) > minZ;
  });
  if (near.length === 0) return null;
  const whole = ringArea(outline);
  const left = polygonClipping.difference([outline], ...near.map((ring): Polygon => [ring]));
  let metres = 0;
  for (const piece of left) {
    const [outer, ...holes] = piece;
    metres += ringArea(outer) - holes.reduce((s, h) => s + ringArea(h), 0);
  }
  return Math.min(Math.max(metres, 0), whole) * SQ_FT_PER_SQ_M;
}

function contains(ring: Pair[], [qx, qz]: Pair): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > qz !== bz > qz && qx < ((bx - ax) * (qz - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

function room([qx, qz]: Pair, ring: Pair[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax, dz = bz - az;
    const l = dx * dx + dz * dz;
    const t = l > 1e-12 ? Math.min(Math.max(((qx - ax) * dx + (qz - az) * dz) / l, 0), 1) : 0;
    best = Math.min(best, Math.hypot(qx - (ax + dx * t), qz - (az + dz * t)));
  }
  return best;
}

/**
 * Where a surface's name goes on the sheet, in local plan: null keeps its
 * middle; when a pool stands there (a patio round a pool has its middle in
 * the water), the open spot of it furthest from any edge, the pool's
 * included. BlueprintExporter.surfaceLabelSpot in the app, step for step.
 */
export function surfaceLabelSpot(vertices: LocalPoint[], cover: Pair[][]): Pair | null {
  if (vertices.length < 3 || cover.length === 0) return null;
  const outline: Pair[] = vertices.map((v) => [v.positionX, v.positionZ]);
  const middle: Pair = [
    outline.reduce((s, p) => s + p[0], 0) / outline.length,
    outline.reduce((s, p) => s + p[1], 0) / outline.length,
  ];
  if (!cover.some((ring) => contains(ring, middle))) return null;
  const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
  const [lowX, lowZ] = [Math.min(...xs), Math.min(...zs)];
  const [highX, highZ] = [Math.max(...xs), Math.max(...zs)];
  const n = 32;
  let best: { q: Pair; room: number } | null = null;
  const far = (q: Pair) => Math.hypot(q[0] - middle[0], q[1] - middle[1]);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const q: Pair = [lowX + ((highX - lowX) * (i + 0.5)) / n, lowZ + ((highZ - lowZ) * (j + 0.5)) / n];
      if (!contains(outline, q) || cover.some((ring) => contains(ring, q))) continue;
      const r = Math.min(...[outline, ...cover].map((ring) => room(q, ring)));
      if (!best || r > best.room + 0.05 || (Math.abs(r - best.room) <= 0.05 && far(q) < far(best.q))) {
        best = { q, room: r };
      }
    }
  }
  return best?.q ?? null;
}

/**
 * A ring without repeats or points partway along a straight side. The
 * headset samples a pool's wall every few inches, straight sides included,
 * and the WebGL outline marks every joint, so those sides drew as a row of
 * ticks. Curves keep every point: only a turn under a third of a degree
 * (a millimetre's rounding on a straight run) is dropped.
 */
export function tidyRing(pts: [number, number][]): [number, number][] {
  const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;
  const out: [number, number][] = [];
  for (const p of pts) if (!out.length || !near(out[out.length - 1], p)) out.push(p);
  while (out.length > 1 && near(out[0], out[out.length - 1])) out.pop();
  const n = out.length;
  if (n <= 3) return out;
  const kept = out.filter((p, i) => {
    const a = out[(i - 1 + n) % n];
    const b = out[(i + 1) % n];
    const turn = Math.abs(
      Math.atan2(
        (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]),
        (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1])
      )
    );
    return turn > (0.3 * Math.PI) / 180;
  });
  return kept.length >= 3 ? kept : out;
}
