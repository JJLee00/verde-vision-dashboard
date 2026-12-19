import type { CatalogPlant } from "./price-stats";
import type { SpeciesMeta } from "./viewer/catalog";
import type { PlanSymbol } from "./viewer/symbols";

type Point = [number, number, number];
type Mesh = {
  vertices: Point[];
  faces: [number, number, number, string][];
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

export const terraMeshes = new Map<string, Mesh>();

export function growTerra(model: string, x: number, z: number, h: number, r: number, rot: number) {
  const mesh = terraMeshes.get(model);
  if (!mesh) return;
  const c = Math.cos(rot) * r, s = Math.sin(rot) * r;
  const points = mesh.vertices.map(([u, y, v]): Point => [x + c*u + s*v, h*y, z - s*u + c*v]);
  return { points, faces: mesh.faces };
}
