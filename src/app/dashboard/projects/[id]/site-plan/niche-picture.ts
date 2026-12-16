"use client";

// What the themed inventory bars share: a slot's picture, read in so it can
// be drawn again in the theme's own way.

import { useEffect, useState } from "react";

/** How fine to draw: the screen's own pixels, and never less than two. */
export const fineness = () => Math.min(3, Math.max(2, Math.ceil(window.devicePixelRatio || 1)));

/** A picture, once it's here; null till then, or if it never comes. */
export function usePicture(src: string | null) {
  const [got, setGot] = useState<{ src: string; img: HTMLImageElement } | null>(null);
  useEffect(() => {
    if (!src) return;
    let gone = false;
    const img = new Image();
    img.onload = () => {
      if (!gone) setGot({ src, img });
    };
    img.src = src;
    return () => {
      gone = true;
    };
  }, [src]);
  return got && got.src === src ? got.img : null;
}

/** Its picture's pixels, without the empty edge round them. */
export function trimmed(img: HTMLImageElement): [number, number, number, number] {
  const [w, h] = [img.naturalWidth, img.naturalHeight];
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h).data;
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 20) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x + 1), Math.min(y0, y), Math.max(y1, y + 1)];
  return x1 > x0 ? [x0, y0, x1 - x0, y1 - y0] : [0, 0, w, h];
}
