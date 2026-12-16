// A piece of furniture on the plain canvas: where there's no WebGL, and while
// a piece is being carried. Slats, legs and cushions pass through each other
// too closely to be painted far to near, so it's worked out pixel by pixel,
// nearest first, and laid on the canvas as one picture.

import { FURNITURE_INK_GOLD, furnitureInk, furnitureTone, LONG_EDGE, NEAR_PX, type FurnitureBody } from "./furniture";

type Sheet = { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; near: Float32Array };
let sheet: Sheet | null = null;

function sheetOf(w: number, h: number): Sheet | null {
  if (!sheet) {
    const cv = document.createElement("canvas");
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    sheet = { cv, ctx, near: new Float32Array(0) };
  }
  if (sheet.cv.width < w || sheet.cv.height < h) {
    sheet.cv.width = Math.max(w, sheet.cv.width);
    sheet.cv.height = Math.max(h, sheet.cv.height);
  }
  if (sheet.near.length < w * h) sheet.near = new Float32Array(w * h);
  return sheet;
}

/** The longest side of the picture it's worked out in, in pixels. */
const MOST = 1100;

export function paintFurniture(
  ctx: CanvasRenderingContext2D,
  b: FurnitureBody,
  /** a spot in the yard to the canvas: x, y, and how far off it is */
  P: (x: number, y: number, z: number) => number[],
  eye: number[],
  at: { x: number; z: number; rot: number; gold: boolean; lw: number; W: number; H: number; spanPx: number },
) {
  const cr = Math.cos(at.rot);
  const sr = Math.sin(at.rot);
  const nv = b.v.length / 3;
  const s = new Float32Array(nv * 3);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) {
    const [vx, vy, vz] = [b.v[i * 3], b.v[i * 3 + 1], b.v[i * 3 + 2]];
    const p = P(at.x + vx * cr - vz * sr, vy, at.z + vx * sr + vz * cr);
    // Part of it behind the eye: it can't be laid flat.
    if (!(p[2] > 0.1)) return;
    s.set([p[0], p[1], 1 / p[2]], i * 3);
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  x0 = Math.max(Math.floor(x0) - 2, 0);
  y0 = Math.max(Math.floor(y0) - 2, 0);
  x1 = Math.min(Math.ceil(x1) + 2, at.W);
  y1 = Math.min(Math.ceil(y1) + 2, at.H);
  if (x1 <= x0 || y1 <= y0) return;
  const k = Math.min(2 * Math.min(window.devicePixelRatio || 1, 1.5), MOST / Math.max(x1 - x0, y1 - y0));
  const w = Math.ceil((x1 - x0) * k);
  const h = Math.ceil((y1 - y0) * k);
  const on = sheetOf(w, h);
  if (!on) return;
  const near = on.near;
  near.fill(0, 0, w * h);
  const img = on.ctx.createImageData(w, h);
  const px = new Uint32Array(img.data.buffer);
  const ink = (c: number[]) => (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0];
  for (let i = 0; i < nv; i++) {
    s[i * 3] = (s[i * 3] - x0) * k;
    s[i * 3 + 1] = (s[i * 3 + 1] - y0) * k;
  }

  // The eye in the piece's own axes, for which faces it sees.
  const ex = (eye[0] - at.x) * cr + (eye[2] - at.z) * sr;
  const ez = -(eye[0] - at.x) * sr + (eye[2] - at.z) * cr;
  const nf = b.f.length / 3;
  const seen = new Uint8Array(nf);
  for (let t = 0; t < nf; t++) {
    const d = b.n[t * 3] * (ex - b.c[t * 3]) + b.n[t * 3 + 1] * (eye[1] - b.c[t * 3 + 1]) + b.n[t * 3 + 2] * (ez - b.c[t * 3 + 2]);
    if (d <= 0) continue;
    seen[t] = 1;
    const [i, j, l] = [b.f[t * 3] * 3, b.f[t * 3 + 1] * 3, b.f[t * 3 + 2] * 3];
    const area = (s[j] - s[i]) * (s[l + 1] - s[i + 1]) - (s[l] - s[i]) * (s[j + 1] - s[i + 1]);
    if (Math.abs(area) < 1e-6) continue;
    const tone = furnitureTone(b, t, cr, sr);
    const c = ink(at.gold ? tone.gold : tone.own);
    const top = Math.max(0, Math.ceil(Math.min(s[i + 1], s[j + 1], s[l + 1]) - 0.5));
    const foot = Math.min(h - 1, Math.floor(Math.max(s[i + 1], s[j + 1], s[l + 1]) - 0.5));
    const left = Math.max(0, Math.ceil(Math.min(s[i], s[j], s[l]) - 0.5));
    const right = Math.min(w - 1, Math.floor(Math.max(s[i], s[j], s[l]) - 0.5));
    for (let y = top; y <= foot; y++) {
      for (let x = left; x <= right; x++) {
        const [qx, qy] = [x + 0.5, y + 0.5];
        const u = ((s[j] - qx) * (s[l + 1] - qy) - (s[l] - qx) * (s[j + 1] - qy)) / area;
        const v = ((s[l] - qx) * (s[i + 1] - qy) - (s[i] - qx) * (s[l + 1] - qy)) / area;
        // A hair over the edge, so no gap shows between two faces.
        if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
        const d1 = u * s[i + 2] + v * s[j + 2] + (1 - u - v) * s[l + 2];
        if (d1 <= near[y * w + x]) continue;
        near[y * w + x] = d1;
        px[y * w + x] = c;
      }
    }
  }

  // Its edges, where nothing nearer hides them.
  const close = at.spanPx > NEAR_PX;
  const half = Math.max(0.5, (at.lw * 0.6 * k) / 2);
  for (const e of b.edges) {
    if (e.bend ? !(seen[e.f0] || seen[e.f1]) || (!close && e.len < b.span * LONG_EDGE) : seen[e.f0] === seen[e.f1]) continue;
    const [i, j] = [e.a * 3, e.b * 3];
    const steps = Math.ceil(Math.max(Math.abs(s[j] - s[i]), Math.abs(s[j + 1] - s[i + 1]), 1));
    const c = ink(at.gold ? FURNITURE_INK_GOLD : furnitureInk(b, seen[e.f0] ? e.f0 : e.f1));
    for (let n = 0; n <= steps; n++) {
      const u = n / steps;
      // Held a little off the faces it runs along: a third of an inch.
      const far = 1 / (s[i + 2] + (s[j + 2] - s[i + 2]) * u);
      const d1 = 1 / Math.max(0.1, far - 0.028);
      const cx = s[i] + (s[j] - s[i]) * u;
      const cy = s[i + 1] + (s[j + 1] - s[i + 1]) * u;
      for (let y = Math.max(0, Math.round(cy - half)); y < Math.min(h, Math.round(cy + half)); y++)
        for (let x = Math.max(0, Math.round(cx - half)); x < Math.min(w, Math.round(cx + half)); x++) if (d1 > near[y * w + x]) px[y * w + x] = c;
    }
  }

  on.ctx.clearRect(0, 0, w, h);
  on.ctx.putImageData(img, 0, 0);
  ctx.drawImage(on.cv, 0, 0, w, h, x0, y0, w / k, h / k);
}
