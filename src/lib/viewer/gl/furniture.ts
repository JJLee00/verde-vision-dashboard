// A piece of furniture as the WebGL layer draws it: its model's faces, each
// the canvas's tone, written in depth; and its edges inked over them (see
// bodies/furniture.ts).

import { furnitureBody, FURNITURE_INK_GOLD, furnitureInk, furnitureTone, isFurniture, LONG_EDGE, NEAR_PX } from "../bodies/furniture";
import type { Rgba } from "./geom";
import type { MeshBuilder } from "./mesh";

type V3 = [number, number, number];

/** Whether the layer can draw it yet: it's furniture, and its body is here. */
export const furnitureReady = (model: string) => isFurniture(model) && furnitureBody(model) !== null;

export function buildFurniture(b: MeshBuilder, model: string, x: number, z: number, rot: number) {
  const got = furnitureBody(model);
  if (!got) return;
  const body = got;
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const put = (a: Float32Array, i: number): V3 => [
    x + a[i * 3] * cr - a[i * 3 + 2] * sr,
    a[i * 3 + 1],
    z + a[i * 3] * sr + a[i * 3 + 2] * cr,
  ];
  const way = (i: number): V3 => [
    body.n[i * 3] * cr - body.n[i * 3 + 2] * sr,
    body.n[i * 3 + 1],
    body.n[i * 3] * sr + body.n[i * 3 + 2] * cr,
  ];
  const opaque = (c: number[]): Rgba => [c[0], c[1], c[2], 255];

  const t0 = b.tri.length;
  for (let t = 0; t < body.f.length / 3; t++) {
    const { own, gold } = furnitureTone(body, t, cr, sr);
    const n = way(t);
    const c = put(body.c, t);
    for (let k = 0; k < 3; k++) {
      const p = put(body.v, body.f[t * 3 + k]);
      b.vert(p[0], p[1], p[2], opaque(own), opaque(gold), n, c);
    }
    b.tri.push(b.verts - 3, b.verts - 2, b.verts - 1);
  }
  b.tris(t0, true, true);

  // The long edges, then the rims, then the short ones, close up.
  const gold: Rgba = [...FURNITURE_INK_GOLD, 255];
  const ink = (want: (e: (typeof body.edges)[number]) => boolean, cull: 1 | 3, weight: number, near: boolean) => {
    const s0 = b.strokes;
    for (const e of body.edges) {
      if (!want(e)) continue;
      const col: Rgba = [...furnitureInk(body, e.f0), 255];
      b.strokeX(put(body.v, e.a), put(body.v, e.b), [0, weight, 0], col, gold, {
        round: true,
        na: way(e.f0),
        nb: way(e.f1),
        pa: put(body.c, e.f0),
        pb: put(body.c, e.f1),
      });
    }
    b.strokeRun(s0, 0, undefined, 0.03, {
      cull,
      ...(near ? { frame: (cam) => ({ show: cam.ft(x, z) * body.span > NEAR_PX }) } : {}),
    });
  };
  ink((e) => e.bend && e.len >= body.span * LONG_EDGE, 1, 0.75, false);
  ink((e) => !e.bend, 3, 0.75, false);
  ink((e) => e.bend && e.len < body.span * LONG_EDGE, 1, 0.5, true);
}
