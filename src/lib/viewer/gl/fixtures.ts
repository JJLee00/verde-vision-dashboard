import type { MeshBuilder } from "./mesh";
import { rgba } from "./geom";

type Point = [number, number, number];
const brass = rgba("#ac8345");

// Revolved bronze profiles, with the head pivoting toward local +Z.
// Measurements in metres, converted once to the viewer's feet.
export function angle(model: string, degrees?: number) {
  return ((degrees ?? (model === "NightFloodlight" ? 75 : 18)) * Math.PI) / 180;
}

export function fixture(b: MeshBuilder, model: string, x: number, z: number, yaw: number, degrees?: number) {
  const co = Math.cos(yaw),
    si = Math.sin(yaw);
  const path = model === "NightPathlight",
    flood = model === "NightFloodlight";
  const pivot = path ? 0.5 : flood ? 0.102 : 0.164;
  function profile(rows: [number, number, string][], tilt = 0, center = 0, rectangular = false) {
    const a = Math.cos(tilt),
      d = Math.sin(tilt);
    const ring = (y: number, r: number, i: number): Point => {
      const t = ((i + (rectangular ? 0.5 : 0)) * Math.PI * 2) / sides;
      const u = r * Math.cos(t) * (rectangular ? 1.414 : 1);
      const v = r * Math.sin(t) * (rectangular ? 0.94 : 1);
      const w = d * y + a * v;
      return [x + (co * u - si * w) / 0.3048, (center + a * y - d * v) / 0.3048, z + (si * u + co * w) / 0.3048];
    };
    const sides = rectangular ? 4 : 16;
    for (let j = 1; j < rows.length; j++) {
      const [y, r, hex] = rows[j],
        [prev, rad] = rows[j - 1];
      const color = rgba(hex);
      for (let i = 0; i < sides; i++) {
        const k = b.verts;
        const shade = 0.8 + 0.2 * Math.cos(((i + 1) * 2 * Math.PI) / sides);
        const c: typeof color =
          hex === "#ffe6ac"
            ? color
            : [Math.round(color[0] * shade), Math.round(color[1] * shade), Math.round(color[2] * shade), 255];
        for (const p of [ring(prev, rad, i), ring(y, r, i), ring(y, r, i + 1), ring(prev, rad, i + 1)])
          b.vert(...p, c, brass);
        b.tri.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    }
  }
  const start = b.tri.length;
  profile([
    [0, 0.045, ""],
    [0.012, 0.044, "#392f29"],
    [0.02, 0.017, "#78614a"],
    [0.035, 0.013, "#584536"],
    [pivot - 0.045, 0.011, "#51463c"],
    [pivot - 0.04, 0.018, "#b08c5b"],
    [pivot, 0.018, "#463e33"],
  ]);
  if (path) {
    profile([
      [0.448, 0.018, ""],
      [0.455, 0.034, "#a88450"],
      [0.498, 0.035, "#ffe6ac"],
      [0.455, 0.085, "#d7b27c"],
      [0.464, 0.085, "#40342c"],
      [0.469, 0.084, "#a0845b"],
      [0.521, 0.018, "#625340"],
      [0.528, 0, "#a4845d"],
    ]);
  } else {
    const tilt = angle(model, degrees);
    profile(
      flood
        ? [
            [-0.035, 0, ""],
            [-0.035, 0.069, "#352e27"],
            [-0.018, 0.091, "#77644f"],
            [0.018, 0.091, "#453931"],
            [0.023, 0.088, "#a78a61"],
            [0.023, 0.078, "#342d25"],
            [0.018, 0.074, "#574939"],
            [0.018, 0, "#ffe6ac"],
          ]
        : [
            [-0.058, 0, ""],
            [-0.056, 0.028, "#302923"],
            [-0.04, 0.036, "#77634d"],
            [0.015, 0.037, "#4c4036"],
            [0.019, 0.042, "#bc965e"],
            [0.062, 0.042, "#584938"],
            [0.064, 0.037, "#a58c68"],
            [0.046, 0.035, "#302a24"],
            [0.046, 0, "#ffe6ac"],
          ],
      tilt,
      pivot,
      flood,
    );
  }
  b.tris(start, true, false);
}
