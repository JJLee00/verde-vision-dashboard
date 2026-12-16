"use client";

// A slot of the inventory bar in the 3D view's Painted desert look: an
// arched niche in an adobe wall, with its plant in flat paint and a hard
// plum shadow beside it. The wall and the niche are in inventory.css; the
// plant is made here from the slot's own picture.

import { useEffect, useRef } from "react";
import { fineness, trimmed, usePicture } from "./niche-picture";

/** The niche, in its own pixels; inventory.css has the same. */
const [W, H] = [88, 80];
/** Where the shadow falls from what casts it. */
const [SX, SY] = [-4.5, 2.5];

const KEPT = new Map<string, HTMLCanvasElement>();
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const sheet = (s: number) => {
  const c = document.createElement("canvas");
  [c.width, c.height] = [Math.round(W * s), Math.round(H * s)];
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.scale(s, s);
  g.imageSmoothingQuality = "high";
  return { c, g };
};

/** The plants' paint in the 3D view (desert-plant.ts), on a picture: its
 *  own colours, brought down to a few tones. */
function flat(g: CanvasRenderingContext2D, edge: boolean) {
  const all = g.getImageData(0, 0, g.canvas.width, g.canvas.height);
  const d = all.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const c = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
    const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    const x = l * 4.5;
    const t = clamp((x - Math.floor(x) - 0.28) / 0.44);
    const tone = 0.1 + (0.95 * (Math.floor(x) + t * t * (3 - 2 * t))) / 4.5;
    const k = (tone * 0.72 + l * 0.28) / Math.max(l, 0.03);
    const m = l * k;
    c.forEach((v, j) => (d[i + j] = 255 * clamp((m + (v * k - m) * 1.3) * [1.1, 1.05, 0.95][j] + [0.03, 0.018, 0][j])));
    if (edge) d[i + 3] = 255 * clamp((d[i + 3] / 255 - 0.3) / 0.4);
  }
  g.putImageData(all, 0, 0);
}

function draw(img: HTMLImageElement, plant: boolean): HTMLCanvasElement {
  const s = fineness();
  const { c, g } = sheet(s);
  if (plant) {
    const [x, y, w, h] = trimmed(img);
    const k = Math.min((W - 14) / w, (H - 13) / h);
    g.drawImage(img, x, y, w, h, W / 2 + 1 - (w * k) / 2, H - 5 - h * k, w * k, h * k);
    flat(g, true);
  } else {
    // A slab of it, lying down, seen from a corner.
    const [size, cx, cy, half] = [Math.min(img.naturalWidth, img.naturalHeight) * 0.6, W / 2, H - 31, 33];
    const turn = () => (g.translate(cx, cy), g.scale(1, 0.56), g.rotate(Math.PI / 4));
    const side = half * Math.SQRT2;
    g.save();
    turn();
    g.drawImage(img, 0, 0, size, size, -side / 2, -side / 2, side, side);
    g.restore();
    flat(g, false);
    // Its thickness, the left side in the sun.
    const [deep, low] = [7, half * 0.56];
    const { c: own, g: o } = sheet(s);
    for (const [to, shade] of [[-1, "#e9c79a"], [1, "#7d4a63"]] as const) {
      o.fillStyle = shade;
      o.beginPath();
      o.moveTo(cx + to * half, cy);
      o.lineTo(cx, cy + low);
      o.lineTo(cx, cy + low + deep);
      o.lineTo(cx + to * half, cy + deep);
      o.fill();
    }
    g.globalCompositeOperation = "destination-over";
    g.drawImage(own, 0, 0, W, H);
  }
  // The same shape again behind it, in shade.
  const { c: under, g: u } = sheet(s);
  u.drawImage(c, 0, 0, W, H);
  u.globalCompositeOperation = "source-in";
  u.fillStyle = "#3a0f30";
  u.fillRect(0, 0, W, H);
  const { c: done, g: f } = sheet(s);
  f.globalAlpha = 0.42;
  f.drawImage(under, SX, SY, W, H);
  f.globalAlpha = 1;
  f.drawImage(c, 0, 0, W, H);
  return done;
}

export function DesertNiche({ plant, surface }: { plant: string | null; surface: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const src = plant ?? (surface ? `/materials/surface_${surface}.webp` : null);
  const img = usePicture(src);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const key = `${src},${fineness()}`;
    if (src && !img) return;
    let made = img ? KEPT.get(key) : undefined;
    if (img && !made) {
      made = draw(img, !!plant);
      if (KEPT.size > 80) KEPT.clear();
      KEPT.set(key, made);
    }
    // Setting its size wipes it, which is all an empty slot needs.
    [cv.width, cv.height] = made ? [made.width, made.height] : [1, 1];
    if (made) cv.getContext("2d")!.drawImage(made, 0, 0);
  }, [img, src, plant]);
  return (
    <span aria-hidden className="vv-arch">
      <canvas ref={ref} />
    </span>
  );
}
