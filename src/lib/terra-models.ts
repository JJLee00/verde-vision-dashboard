import type { CatalogPlant } from "./price-stats";
import type { SpeciesMeta } from "./viewer/catalog";
import type { PlanSymbol } from "./viewer/symbols";

type Point = [number, number, number];
type Mesh = {
  vertices: Point[];
  faces: [number, number, number, string][];
  // Compact medium and close geometry. Decode only when first drawn.
  detailKey?: string;
  detail?: { count: number; data: string }[];
  meta: SpeciesMeta;
  symbol: PlanSymbol;
};
export type TerraPlant = {
  revision?: number;
  native?: boolean;
  plant: CatalogPlant;
  models: Record<string, Mesh>;
  image: string;
};

export const terraMeshes = new Map<string, Mesh & { renderName: string }>();

export function growTerra(model: string, x: number, z: number, h: number, r: number, rot: number) {
  const mesh = terraMeshes.get(model);
  if (!mesh) return;
  const c = Math.cos(rot) * r, s = Math.sin(rot) * r;
  const points = mesh.vertices.map(([u, y, v]): Point => [x + c*u + s*v, h*y, z - s*u + c*v]);
  return { points, faces: mesh.faces };
}

// The fallback remains small for the canvas renderer and older packages.
// Spend a bounded number of additional triangles per view, prioritizing
// selected plants and large screen footprints over distant copies.
export function choosePlantDetail(items: {mesh: Mesh; pixels: number; picked: boolean; level: number}[]) {
  let remaining = 320_000;
  items.sort((a,b) => Number(b.picked)-Number(a.picked) || b.pixels-a.pixels);
  for (const item of items) {
    const {mesh, pixels, picked} = item;
    for (let level = picked || pixels >= 105 ? 2 : pixels >= 36 ? 1 : 0; level > 0; level--) {
      const detail = mesh.detail?.[level-1];
      if (!detail) continue;
      const cost = Math.max(0, detail.count - mesh.faces.length);
      if (cost > remaining) continue;
      item.level = level;
      remaining -= cost;
      break;
    }
  }
}

// Share one in-flight request across copies, cameras and shadow passes.
// Keep showing the lightweight geometry on slow or interrupted connections.
const waiting = new Set<Mesh>();
let active = 0;
export let detailRevision = 0;
export function requestDetail(mesh: Mesh) {
  if (!mesh.detailKey || mesh.detail || waiting.has(mesh) || active >= 3) return;
  waiting.add(mesh);
  active++;
  fetch("/api/terra/geometry?key=" + mesh.detailKey, {signal: AbortSignal.timeout(15000)})
    .then(async response => {
      if (!response.ok) throw Error("Terra geometry unavailable");
      mesh.detail = await response.json();
      detailRevision++;
    })
    .catch(() => {
      setTimeout(() => { waiting.delete(mesh); detailRevision++; }, 30000);
    })
    .finally(() => {
      active--;
      if (mesh.detail) waiting.delete(mesh);
    });
}
