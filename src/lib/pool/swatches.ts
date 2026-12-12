// The finish's swatches, as the headset shows them, and the colours a pool
// is drawn in from them — shared by the plan, the side view and 3D.

import { stoneOf, type Border, type Pebble, type PoolRecipe, type Tile } from "./design";

/** Each pebble and the colour of the water over it. */
export const PEBBLES: Record<Pebble, [string, string]> = {
  white: ["White", "#93d4df"],
  aqua: ["Aqua", "#45b2c4"],
  blueGrey: ["Blue grey", "#3d7891"],
  deepBlue: ["Deep blue", "#22507c"],
  black: ["Black", "#1e3946"],
  sand: ["Sand", "#67aba0"],
};
export const TILES: Record<Tile, [string, string]> = {
  cobalt: ["Cobalt glass", "#2c4f9c"],
  sea: ["Sea glass", "#5ea39c"],
  slate: ["Slate", "#4b5257"],
  white: ["White", "#e9e8e3"],
  bronze: ["Bronze", "#89693f"],
};
export const BORDERS: Record<Border, [string, string]> = {
  travertine: ["Travertine", "#e2d5bc"],
  sandstone: ["Sandstone", "#d7b98e"],
  concrete: ["Concrete", "#c5c3bc"],
  charcoal: ["Charcoal", "#5e605e"],
};

/** The bare shell, light where it's shallow. */
export const SHELL: [string, string] = ["#dcd9d1", "#a8a399"];

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** Two colours mixed, `t` of the way to the second. */
export function mixHex(a: string, b: string, t: number): string {
  const x = hex(a);
  const y = hex(b);
  const k = Math.min(Math.max(t, 0), 1);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, "0")).join("");
}

/** The water's colour over its pebble, shallow and deep. */
export function waterColours(pool: PoolRecipe): { shallow: string; deep: string } {
  const c = PEBBLES[pool.finish?.pebble ?? "blueGrey"][1];
  return { shallow: mixHex(c, "#ffffff", 0.22), deep: mixHex(c, "#0b1c26", 0.3) };
}

export function copingColor(pool: PoolRecipe) {
  const id = stoneOf(pool.finish);
  return id === "ivory" ? "#ead6b5" : id === "silver" ? "#bdbab5" : BORDERS[pool.finish?.border ?? "travertine"][1];
}
