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
