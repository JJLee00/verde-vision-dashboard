"use client";

// The inventory bar in coloured pencil, for the 3D view's pencil look: a
// strip of the same tracing paper, ruled like the house is, with a niche for
// each slot. Everything's drawn here from the slots' own pictures, so a
// plant new to the catalog needs nothing made for it.

import { useEffect, useRef, useState } from "react";
import { PAPER } from "@/lib/viewer/light/pencil-plant";
import { fineness, trimmed, usePicture } from "./niche-picture";

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const INK = hex("#4b3026");
const RED = hex("#c0603c");
const SHEET = hex(PAPER);
/** The pencil each niche is shaded with, along the bar. */
const SHADES = ["#c0603c", "#5f9aa0", "#c98e62", "#7d9a66", "#5f9aa0", "#c98e62", "#8d7a9c"].map(hex);
/** What stone and lawn are drawn in, as in the 3D view. */
const [STONE, LAWN] = [hex("#d3b891"), hex("#8ba457")];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Chance, from a table: the same each time, and quick to read. */
const T = 256;
const CHANCE = Float32Array.from({ length: T * T }, (_, i) => {
  const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
  return v - Math.floor(v);
});
const hash = (x: number, y: number, s: number) => CHANCE[((y + s * 37) & (T - 1)) * T + ((x + s * 101) & (T - 1))];
/** Smooth noise, 0 to 1, with cells one unit across. */
const noise = (x: number, y: number, s = 0) => {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  let [u, v] = [x - i, y - j];
  u *= u * (3 - 2 * u);
  v *= v * (3 - 2 * v);
  const a = hash(i, j, s), b = hash(i, j + 1, s);
  const p = a + (hash(i + 1, j, s) - a) * u;
  return p + (b + (hash(i + 1, j + 1, s) - b) * u - p) * v;
};
/** Paper's tooth: what a pencil skips over. `x`, `y` in the page's pixels. */
const tooth = (x: number, y: number) => smooth(0.24, 0.76, noise(x / 1.15, y / 1.15, 71) * 0.62 + noise(x / 2.5, y / 2.5, 72) * 0.38);
/** Strokes across `u`, `gap` pixels apart; a darker tone is more of them. */
const strokes = (u: number, gap: number, x: number, y: number, tone: number, seed: number) => {
  if (tone <= 0) return 0;
  const q = u / gap + (noise(x / 60, y / 60, seed) - 0.5) * 1.5;
  const i = Math.floor(q);
  const line = Math.abs(q - i - 0.5) * 2;
  const k = tone * (0.78 + 0.5 * noise(x / 26 + i * 5.2, y / 26, seed + 2));
  return (0.38 * tone + 0.64 * smooth(0, 0.38, k * 1.05 + 0.2 * hash(i, 0, seed) * tone - line * 0.82)) * (1.14 - 0.42 * tooth(x, y));
};

/** A canvas `s` times as fine as the page, drawn on a pixel at a time. */
function sheetOf(w: number, h: number, s: number) {
  const [W, H] = [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
  const out = new Float32Array(W * H * 4);
  /** How much of each pixel a drawing covers. */
  const cover = (draw: (g: CanvasRenderingContext2D) => void): Float32Array => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [W, H];
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.scale(s, s);
    draw(g);
    const d = g.getImageData(0, 0, W, H).data;
    return Float32Array.from({ length: W * H }, (_, i) => d[i * 4 + 3] / 255);
  };
  /** Over what's there: a colour, and how much of it at each spot `on` covers. */
  const lay = (col: RGB | ((i: number) => RGB), on: Float32Array | null, much: (x: number, y: number, i: number) => number) => {
    for (let y = 0, i = 0; y < H; y++)
      for (let x = 0; x < W; x++, i++) {
        if (on && !on[i]) continue;
        const a = clamp((on ? on[i] : 1) * much(x / s, y / s, i));
        if (a <= 0) continue;
        const c = typeof col === "function" ? col(i) : col;
        const o = i * 4;
        for (let k = 0; k < 3; k++) out[o + k] = out[o + k] * (1 - a) + c[k] * a;
        out[o + 3] = out[o + 3] * (1 - a) + a;
      }
  };
  const done = () => {
    const d = new ImageData(W, H);
    for (let i = 0; i < out.length; i += 4) {
      const a = out[i + 3];
      for (let k = 0; k < 3; k++) d.data[i + k] = a ? out[i + k] / a : 0;
      d.data[i + 3] = a * 255;
    }
    return d;
  };
  return { W, H, cover, lay, done };
}

/** What's been drawn, to show again when the bar comes back. */
const KEPT = new Map<string, ImageData>();
const keep = (key: string, d: ImageData) => {
  if (KEPT.size >= 80) KEPT.delete(KEPT.keys().next().value!);
  KEPT.set(key, d);
  return d;
};
const show = (cv: HTMLCanvasElement, d: ImageData) => {
  [cv.width, cv.height] = [d.width, d.height];
  cv.getContext("2d")!.putImageData(d, 0, 0);
};

/* ── A niche ─────────────────────────────────────────────────────── */

const [NW, NH] = [66, 82];
/** The canvas runs on this far round it, for the lines that run past. */
const PAD = 5;

const arch = (g: CanvasRenderingContext2D, grow = 0) => {
  const [x, y, w, h] = [PAD + 2 - grow, PAD + 2 - grow, NW - 4 + grow * 2, NH - 4 + grow * 2];
  g.beginPath();
  g.moveTo(x, y + h);
  g.lineTo(x, y + w / 2);
  g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
  g.lineTo(x + w, y + h);
  g.closePath();
};

/** One niche, and what's in it. `plant`: a plant's picture, or a surface's. */
function drawNiche(index: number, img: HTMLImageElement | null, plant: boolean, on: boolean): ImageData {
  const s = fineness();
  const p = sheetOf(NW + PAD * 2, NH + PAD * 2, s);
  const inside = p.cover((g) => (arch(g), g.fill()));
  const ground = PAD + NH - 9;
  const u = (x: number, y: number) => x * -0.574 + y * 0.819;
  p.lay(SHADES[index % SHADES.length], inside, (x, y) => strokes(u(x, y), 2.9, x, y, 0.64 - 0.4 * ((y - PAD) / NH), 40 + index));
  const line = (much: Float32Array, k: number, col = INK) => p.lay(col, much, (x, y) => k * (0.58 + 0.46 * tooth(x, y)));
  const level = (y: number, x0: number, x1: number, k: number) =>
    line(p.cover((g) => ((g.lineWidth = 1), g.beginPath(), g.moveTo(x0, y + 0.2), g.lineTo(x1, y - 0.2), g.stroke())), k);

  if (img) {
    // Its picture, where it'll be: a plant standing on the ground line, a
    // surface lying flat, running away from you.
    const c = document.createElement("canvas");
    [c.width, c.height] = [p.W, p.H];
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.scale(s, s);
    g.imageSmoothingQuality = "high";
    const back = PAD + 37;
    if (plant) {
      const [x, y, w, h] = trimmed(img);
      const k = Math.min((NW - 11) / w, (NH - 22) / h);
      g.drawImage(img, x, y, w, h, PAD + NW / 2 - (w * k) / 2, ground + 1 - h * k, w * k, h * k);
    } else {
      arch(g);
      g.clip();
      const [size, eye, near] = [Math.min(img.naturalWidth, img.naturalHeight), back - 24, PAD + NH];
      const wide = (y: number) => (size * 0.33 * (near - eye)) / (y - eye);
      for (let y = back; y < near; y += 1 / s) {
        const [w, from, to] = [wide(y), size - wide(y) * 0.9, size - wide(y + 1 / s) * 0.9];
        g.drawImage(img, (size - w) / 2, from, w, Math.max(1, to - from), PAD, y, NW, 1.5 / s);
      }
    }
    const d = g.getImageData(0, 0, p.W, p.H).data;
    const a = Float32Array.from({ length: p.W * p.H }, (_, i) => d[i * 4 + 3] / 255);
    const vivid = (i: number, k: number): RGB => {
      const [r, v, b] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
      const l = r * 0.2126 + v * 0.7152 + b * 0.0722;
      return [r, v, b].map((q) => clamp(((l + (q - l) * 1.25) / 255) * k) * 255) as RGB;
    };
    p.lay(SHEET, a, () => 0.92);
    if (plant) {
      p.lay((i) => vivid(i, 1.04), a, (x, y) => (0.6 + 0.5 * tooth(x, y)) * (0.8 + 0.36 * noise(x / 2.2, y / 7, 61)));
      // Its edge gone over once more, darker.
      const r = Math.max(1, Math.round(s * 0.9));
      const at = (i: number) => a[i] ?? 0;
      p.lay((i) => vivid(i, 0.42), a, (x, y, i) => clamp(a[i] - (at(i - r) + at(i + r) + at(i - r * p.W) + at(i + r * p.W)) / 4) * 2.2 * (0.5 + 0.5 * tooth(x, y)));
    } else {
      // Its own light and dark, over the pencil the 3D view has for it.
      let [n, sum, lawn] = [0, 0, 0];
      const light = (i: number) => d[i * 4] * 0.2126 + d[i * 4 + 1] * 0.7152 + d[i * 4 + 2] * 0.0722;
      a.forEach((on, i) => {
        if (!on) return;
        n++;
        sum += light(i);
        lawn += d[i * 4 + 1] - d[i * 4];
      });
      const mean = sum / Math.max(1, n);
      const [to, much] = lawn > n * 8 ? [LAWN, 0.72] : [STONE, 0.74];
      const own = (i: number): RGB => {
        const k = 1 + (light(i) / mean - 1) * 1.1;
        return to.map((q, j) => Math.min(255, (q * much + d[i * 4 + j] * (mean / Math.max(1, light(i))) * (1 - much)) * k)) as RGB;
      };
      p.lay(own, a, (x, y) => 0.42 + 0.6 * strokes(y + x * 0.1, 2.3, x, y, 0.85, 60));
      level(back, PAD + 3, PAD + NW - 3, 0.6);
    }
  }

  if (on) {
    line(p.cover((g) => (arch(g, 0.4), (g.lineWidth = 4.2), g.stroke())), 0.95, RED);
    line(p.cover((g) => (arch(g, 1.6), (g.lineWidth = 1), g.stroke())), 0.8, hex("#8f3f24"));
  } else {
    line(p.cover((g) => (arch(g), (g.lineWidth = 1.5), g.stroke())), 0.95);
    line(p.cover((g) => (g.translate(0.8, 0.5), arch(g, 0.5), (g.lineWidth = 0.7), g.stroke())), 0.45);
  }
  if (plant || !img) level(ground + 1.4, 1, NW + PAD * 2 - 1, 0.75);
  return p.done();
}

export function Niche({ index, plant, surface, on }: { index: number; plant: string | null; surface: string | null; on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const src = plant ?? (surface ? `/materials/surface_${surface}.webp` : null);
  const img = usePicture(src);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || (src && !img)) return;
    const key = [index, src, on, fineness()].join();
    const was = KEPT.get(key);
    if (was) return show(cv, was);
    // One a frame, so a whole bar of them never holds the page up.
    let frame = 0;
    const turn = (n: number) => {
      frame = requestAnimationFrame(() => (n > 0 ? turn(n - 1) : show(cv, keep(key, drawNiche(index, img, !!plant, on)))));
    };
    if (cv.dataset.drawn) show(cv, keep(key, drawNiche(index, img, !!plant, on)));
    else turn(index + 1);
    cv.dataset.drawn = "1";
    return () => cancelAnimationFrame(frame);
  }, [img, src, index, on, plant]);
  return <canvas ref={ref} aria-hidden className="vv-niche" style={{ width: NW + PAD * 2, height: NH + PAD * 2, margin: -PAD }} />;
}

/* ── The strip they're on ────────────────────────────────────────── */

const OVER = 12;

/** Its paper and ruled lines, under the buttons; the thin ones are where the
 *  bar's own dividers are. */
export function PencilStrip() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const bar = cv?.parentElement;
    if (!cv || !bar) return;
    let was = "";
    const draw = () => {
      const [w, h] = [bar.offsetWidth, bar.offsetHeight];
      const at = [...bar.querySelectorAll<HTMLElement>("[data-divider]")].map((d) => d.offsetLeft + d.offsetWidth / 2);
      const key = ["strip", w, h, ...at, fineness()].join();
      if (!w || key === was) return;
      was = key;
      Object.assign(cv.style, { width: `${w + OVER * 2}px`, height: `${h + OVER * 2}px` });
      const had = KEPT.get(key);
      if (had) return show(cv, had);
      const p = sheetOf(w + OVER * 2, h + OVER * 2, fineness());
      p.lay(SHEET, null, () => 1);
      p.lay([255, 252, 240], null, (x, y) => 0.06 + 0.3 * noise(x / 95, y / 45, 4));
      const rule = (wide: number, k: number, lines: [number, number, number, number][]) => {
        const much = p.cover((g) => {
          g.lineWidth = wide;
          for (const [x0, y0, x1, y1] of lines) {
            g.beginPath();
            g.moveTo(x0, y0);
            g.lineTo(x1, y1);
            g.stroke();
          }
        });
        p.lay(INK, much, (x, y) => k * (0.55 + 0.5 * tooth(x, y)));
      };
      const [l, t, r, b] = [OVER + 1, OVER + 1, OVER + w - 1, OVER + h - 1];
      rule(1.6, 0.95, [
        [l - 9, t, r + 10, t + 0.5],
        [l - 10, b, r + 8, b - 0.4],
        [l, t - 8, l + 0.4, b + 10],
        [r, t - 10, r - 0.4, b + 8],
      ]);
      rule(0.9, 0.6, at.map((x) => [OVER + x, t - 5, OVER + x, b + 5]));
      show(cv, keep(key, p.done()));
    };
    draw();
    const seen = new ResizeObserver(draw);
    seen.observe(bar);
    return () => seen.disconnect();
  }, []);
  return <canvas ref={ref} aria-hidden className="vv-strip" style={{ left: -OVER, top: -OVER }} />;
}

/** The paper, as a tile that joins up with itself: its grain, and the lines
 *  its mould left across it. */
function grain(w: number, h: number) {
  const round = (x: number, y: number, cw: number, ch: number, s: number) => {
    const [nx, ny, u, v] = [w / cw, h / ch, x / cw, y / ch];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const at = (a: number, b: number) => hash(a % nx, b % ny, s);
    const mix = (a: number, b: number, t: number) => a + (b - a) * t * t * (3 - 2 * t);
    return mix(mix(at(i, j), at(i + 1, j), u - i), mix(at(i, j + 1), at(i + 1, j + 1), u - i), v - j);
  };
  return (x: number, y: number) => 0.04 * round(x, y, 48, 3, 81) + 0.02 * round(x, y, 1.5, 1.5, 82);
}

/** Small pictures its styles use (and the page's round it, looks.css): the
 *  paper; a ruled line across it and down it; its tooth, which the icons
 *  are drawn through; and a patch of shading for a button that's on. */
export function usePencilMarks(wanted: boolean): React.CSSProperties | undefined {
  const [marks, setMarks] = useState<React.CSSProperties>();
  useEffect(() => {
    if (!wanted || marks) return;
    const s = 2;
    const url = (w: number, h: number, col: RGB, much: (x: number, y: number) => number) => {
      const p = sheetOf(w, h, s);
      p.lay(col, null, much);
      const c = document.createElement("canvas");
      show(c, p.done());
      return `url(${c.toDataURL()})`;
    };
    // A ruled edge, gone over twice, the second time finer.
    const ruled = (w: number, h: number) => {
      const p = sheetOf(w, h, s);
      const tall = h > w;
      for (const [at, wide, k] of [[2, 1.6, 0.92], [4.6, 0.8, 0.5]]) {
        const much = p.cover((g) => (tall ? g.fillRect(at - wide / 2, 0, wide, h) : g.fillRect(0, at - wide / 2, w, wide)));
        p.lay(INK, much, (x, y) => k * (0.5 + 0.55 * tooth(x, y)) * (0.8 + 0.4 * noise(x / 40, y / 40, 91)));
      }
      const c = document.createElement("canvas");
      show(c, p.done());
      return `url(${c.toDataURL()})`;
    };
    const next = {
      "--ruled": ruled(900, 6),
      "--ruled-down": ruled(6, 900),
      "--grain": url(192, 192, hex("#8a6a48"), grain(192, 192)),
      "--tooth": url(64, 64, [0, 0, 0], (x, y) => 0.6 + 0.5 * tooth(x, y)),
      "--shading": url(64, 84, hex("#c98e62"), (x, y) => strokes(x * -0.574 + y * 0.819, 3.2, x, y, 0.36, 12)),
    } as React.CSSProperties;
    const id = requestAnimationFrame(() => setMarks(next));
    return () => cancelAnimationFrame(id);
  }, [wanted, marks]);
  return wanted ? marks : undefined;
}
