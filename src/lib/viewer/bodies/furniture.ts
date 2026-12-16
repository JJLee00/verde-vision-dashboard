// A piece of furniture's body: the app's own model, cut down to a few
// hundred faces by scripts/gen-furniture.py, lit face by face under the
// sheet's light and inked along its edges. Unlike a plant it's the same
// thing every time, so nothing here is grown: it's turned and set down.
// Shared by the canvas viewer and its WebGL layer, so both draw one piece.

import appCatalog from "@/lib/catalog.json";
import { METERS_TO_FEET } from "../types";

type File = { v: number[]; f: number[]; c: number[]; p: string[] };

export type FurnitureBody = {
  /** corners in feet about the middle of its foot: x right, y up, z toward
   *  the viewer, as the app holds the model */
  v: Float32Array;
  /** three corners to a face, wound outward */
  f: Uint16Array;
  /** each face's outward normal, its middle, and its own colour */
  n: Float32Array;
  c: Float32Array;
  colour: Uint8Array;
  /** the edges it's inked along: corner, corner, and the faces either side
   *  (the same one twice on a lip). `bend` is where two faces meet at an
   *  angle; the rest are only the rim of something round, and show just
   *  where one side faces the eye and the other doesn't */
  edges: { a: number; b: number; f0: number; f1: number; bend: boolean; len: number }[];
  /** its longer side, feet */
  span: number;
};

const BEND = Math.cos((34 * Math.PI) / 180);
const ROUND = Math.cos((7 * Math.PI) / 180);

function shape(file: File): FurnitureBody {
  const v = new Float32Array(file.v.length);
  for (let i = 0; i < v.length; i++) v[i] = (file.v[i] / 1000) * METERS_TO_FEET;
  const f = new Uint16Array(file.f);
  const nf = f.length / 3;
  const n = new Float32Array(nf * 3);
  const c = new Float32Array(nf * 3);
  const colour = new Uint8Array(nf * 3);
  const tones = file.p.map((h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)));
  let span = 0;
  for (let i = 0; i < v.length; i += 3) span = Math.max(span, Math.abs(v[i]) * 2, Math.abs(v[i + 2]) * 2);
  // Corners that stand in one place count as one, so a box's edge is found
  // however its faces share it.
  const at = new Map<string, number>();
  const same = new Uint16Array(v.length / 3);
  for (let i = 0; i < same.length; i++) {
    const k = `${file.v[i * 3]},${file.v[i * 3 + 1]},${file.v[i * 3 + 2]}`;
    if (!at.has(k)) at.set(k, i);
    same[i] = at.get(k)!;
  }
  const sides = new Map<number, number[]>();
  for (let t = 0; t < nf; t++) {
    const [p, q, r] = [f[t * 3] * 3, f[t * 3 + 1] * 3, f[t * 3 + 2] * 3];
    const u = [v[q] - v[p], v[q + 1] - v[p + 1], v[q + 2] - v[p + 2]];
    const w = [v[r] - v[p], v[r + 1] - v[p + 1], v[r + 2] - v[p + 2]];
    const m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const L = Math.hypot(m[0], m[1], m[2]) || 1;
    for (let k = 0; k < 3; k++) {
      n[t * 3 + k] = m[k] / L;
      c[t * 3 + k] = (v[p + k] + v[q + k] + v[r + k]) / 3;
      colour[t * 3 + k] = tones[file.c[t]][k];
      const [a, b] = [same[f[t * 3 + k]], same[f[t * 3 + ((k + 1) % 3)]]];
      if (a === b) continue;
      const key = Math.min(a, b) * 65536 + Math.max(a, b);
      const fs = sides.get(key);
      if (fs) fs.push(t);
      else sides.set(key, [t]);
    }
  }
  const edges: FurnitureBody["edges"] = [];
  for (const [key, fs] of sides) {
    const a = Math.floor(key / 65536);
    const b = key % 65536;
    const [f0, f1] = [fs[0], fs[fs.length - 1]];
    const turn = f0 === f1 ? -1 : n[f0 * 3] * n[f1 * 3] + n[f0 * 3 + 1] * n[f1 * 3 + 1] + n[f0 * 3 + 2] * n[f1 * 3 + 2];
    if (turn > ROUND) continue;
    const len = Math.hypot(v[a * 3] - v[b * 3], v[a * 3 + 1] - v[b * 3 + 1], v[a * 3 + 2] - v[b * 3 + 2]);
    edges.push({ a, b, f0, f1, bend: turn < BEND, len });
  }
  return { v, f, n, c, colour, edges, span };
}

/** A piece nobody has drawn yet, as the box it fills: the size and place are
 *  right, and it's plainly a stand-in. */
function boxOf(model: string): FurnitureBody | null {
  const piece = (appCatalog.plants as { category: string; footprintCm?: number[]; matureHeightFt?: number | null; sizes?: { modelName?: string }[] }[]).find(
    (p) => p.category === "Furniture" && p.sizes?.some((s) => s.modelName === model),
  );
  if (!piece?.footprintCm) return null;
  const [w, d] = piece.footprintCm.map((cm) => cm * 5);
  const h = ((piece.matureHeightFt ?? 3) / METERS_TO_FEET) * 1000;
  const v: number[] = [];
  for (const x of [-w, w]) for (const y of [0, h]) for (const z of [-d, d]) v.push(x, y, z);
  const f = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
  return shape({ v, f, c: new Array(12).fill(0), p: ["#d8ccb4"] });
}

const bodies = new Map<string, FurnitureBody | "loading" | "none">();

/** Its body, or null while it's still on its way (asked for each frame, so
 *  it's drawn as soon as it's here). Each is its own small download, made
 *  only by a design that has the piece in it. */
export function furnitureBody(model: string): FurnitureBody | null {
  const got = bodies.get(model);
  if (got === undefined) {
    bodies.set(model, "loading");
    import(`../furniture/bodies/${model}.json`).then(
      (m) => bodies.set(model, shape((m.default ?? m) as File)),
      () => bodies.set(model, boxOf(model) ?? "none"),
    ).then(() => arrived++);
    return null;
  }
  return typeof got === "string" ? null : got;
}

/** How many have arrived: a still view redraws when it goes up. */
let arrived = 0;
export const furnitureArrived = () => arrived;

const FURNITURE = new Set(
  (appCatalog.plants as { category: string; sizes?: { modelName?: string }[] }[])
    .filter((p) => p.category === "Furniture")
    .flatMap((p) => (p.sizes ?? []).map((s) => s.modelName ?? "")),
);
export const isFurniture = (model: string) => FURNITURE.has(model);

/** The sheet's light, as the boulder takes it. */
const LIGHT = [-0.44, 0.79, -0.43];
const GOLD_DARK = [140, 100, 46];
const GOLD_LIT = [236, 200, 128];

/** A face's colour on a piece turned by `rot`: its own, lit; and in gold. */
export function furnitureTone(b: FurnitureBody, t: number, cr: number, sr: number): { own: [number, number, number]; gold: [number, number, number] } {
  const [mx, my, mz] = [b.n[t * 3], b.n[t * 3 + 1], b.n[t * 3 + 2]];
  const lit = Math.pow(0.5 + 0.5 * ((mx * cr - mz * sr) * LIGHT[0] + my * LIGHT[1] + (mx * sr + mz * cr) * LIGHT[2]), 1.5);
  const k = 0.62 + 0.46 * lit;
  const own = [0, 1, 2].map((i) => Math.min(255, Math.round(b.colour[t * 3 + i] * k + 10 * lit))) as [number, number, number];
  // Gold by how light the piece is as well as how it's lit, so a cushion
  // still stands out from its frame.
  const pale = (b.colour[t * 3] * 0.3 + b.colour[t * 3 + 1] * 0.59 + b.colour[t * 3 + 2] * 0.11) / 255;
  const g = Math.min(1, lit * (0.55 + 0.55 * pale));
  return { own, gold: [0, 1, 2].map((i) => Math.round(GOLD_DARK[i] + (GOLD_LIT[i] - GOLD_DARK[i]) * g)) as [number, number, number] };
}

/** The ink along an edge: the piece's own colour, deep. */
export function furnitureInk(b: FurnitureBody, t: number): [number, number, number] {
  return [0, 1, 2].map((i) => Math.round(b.colour[t * 3 + i] * 0.36 + [8, 9, 8][i])) as [number, number, number];
}
export const FURNITURE_INK_GOLD: [number, number, number] = [104, 72, 24];

/** An edge this long or longer (of its span) is always inked; a shorter one
 *  only once the piece is this many pixels long, or a far-off table turns
 *  into a knot of lines. */
export const LONG_EDGE = 0.14;
export const NEAR_PX = 90;
