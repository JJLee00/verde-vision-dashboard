"use client";

// Pools built at the desk, drawn on the plan: the shell while it's being
// built, pebble and tile once the finish is picked, and water once it's
// done. The colours are the headset's swatches; what's drawn is the same
// geometry the PDF prints (BlueprintPool) — coping, water, every tread and
// hot tub — so the plan, the sheet and the yard agree.

import type { PoolRecipe, Pebble, Tile, Border, PoolFeature } from "@/lib/pool/design";
import { blueprintPool, poolLabel } from "@/lib/pool/build";
import { add, contains, dist, dot, mix as mixXZ, mul, type XZ } from "@/lib/pool/geom";
import { PoolPlacement, PoolSpa, SPA_BORDER } from "@/lib/pool/placement";
import type { Pt } from "./drawing";

/* ── Swatches ────────────────────────────────────────────────────── */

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

/** The bare shell, light where it's shallow. */
const SHELL: [string, string] = ["#dcd9d1", "#a8a399"];
const SHELL_TREAD = "#e7e4dd";
const SHELL_LINE = "#8b867b";
const RIM = "#33434a";
const STONE_LINE = "#5f584a";
const SPILL = "#4fbcd2";

/* ── What gets drawn ─────────────────────────────────────────────── */

export type Drawn = {
  stone: XZ[];
  water: XZ[];
  ledges: XZ[][];
  spas: { stone: XZ[]; water: XZ[]; spill: XZ[][] }[];
  middle: XZ;
  shallow: number;
  deep: number;
  /** The floor's fall, from its shallow end to its deep one. */
  a: XZ;
  b: XZ;
  /** Depth at nine even steps from `a` to `b`. */
  stops: number[];
  /** Where the water comes in from when it fills, and how far it has to go. */
  deepAt: XZ;
  reach: number;
};

const drawnCache = new WeakMap<PoolRecipe, Drawn | null>();

/** Spillway marks on a raised hot tub's front, in the pool's own frame. */
function spillMarks(s: PoolSpa): XZ[][] {
  if (!s.spillsOver) return [];
  const rr = s.half + SPA_BORDER / 2;
  if (s.isRound) {
    const arc = (a0: number, a1: number) =>
      Array.from({ length: 13 }, (_, i) => {
        const a = a0 + ((a1 - a0) * i) / 12;
        return s.at(rr * Math.cos(a), rr * Math.sin(a));
      });
    const front = Math.PI / 2;
    if (s.spillway === "front") return [arc(front - 1.1, front + 1.1)];
    const h = s.spillWidth / 2 / rr;
    if (s.spillway === "three") return [-1, 0, 1].map((i) => arc(front + i * 0.5 - h, front + i * 0.5 + h));
    return [arc(front - h, front + h)];
  }
  const seg = (u: number, w: number): XZ[] => [s.at(u - w / 2, rr), s.at(u + w / 2, rr)];
  if (s.spillway === "front") return [seg(0, 2 * s.half)];
  if (s.spillway === "three") return [-1, 0, 1].map((i) => seg((i * 2 * s.half) / 3, s.spillWidth));
  return [seg(0, s.spillWidth)];
}

/** A pool as the plan draws it; null while its outline can't be built. */
export function drawnPool(pool: PoolRecipe): Drawn | null {
  if (drawnCache.has(pool)) return drawnCache.get(pool)!;
  let out: Drawn | null = null;
  const sheet = blueprintPool(pool);
  const placement = sheet ? PoolPlacement.make(pool) : null;
  if (sheet && placement) {
    const c = placement.centre;
    const axis = placement.floor.direction;
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of placement.wall.points) {
      lo = Math.min(lo, dot(p, axis));
      hi = Math.max(hi, dot(p, axis));
    }
    const along = (k: number) => mul(axis, lo + ((hi - lo) * k) / 8);
    const stops = Array.from({ length: 9 }, (_, k) => placement.floor.depth(along(k)));
    const deepest = stops.indexOf(Math.max(...stops));
    const deepAt = add(c, along(deepest));
    const spas = (pool.features ?? [])
      .filter((f) => f.kind === "spa")
      .map((f) => {
        const s = new PoolSpa(f, placement.frame(f));
        const local = (pts: XZ[]) => pts.map((p) => add(p, c));
        return { stone: local(s.ring(SPA_BORDER)), water: local(s.ring(0)), spill: spillMarks(s).map(local) };
      });
    out = {
      stone: sheet.stone,
      water: sheet.water,
      ledges: sheet.ledges,
      spas,
      middle: sheet.middle,
      shallow: sheet.shallow,
      deep: sheet.deep,
      a: add(c, mul(axis, lo)),
      b: add(c, mul(axis, hi)),
      stops,
      deepAt,
      reach: Math.max(...sheet.stone.map((p) => dist(p, deepAt)), ...spas.flatMap((s) => s.stone.map((p) => dist(p, deepAt)))),
    };
  }
  drawnCache.set(pool, out);
  return out;
}

/** The desk pool under a spot, the one drawn on top first. */
export function poolAt(pools: PoolRecipe[], p: XZ): string | null {
  for (let i = pools.length - 1; i >= 0; i--) {
    const d = drawnPool(pools[i]);
    if (!d) continue;
    if (contains(d.stone, p) || d.spas.some((s) => contains(s.stone, p))) return pools[i].id;
  }
  return null;
}

/** The feature under a spot, on the pool's own plan. */
export function featureAt(pool: PoolRecipe, p: XZ, slop: number): string | null {
  const placement = PoolPlacement.make(pool);
  if (!placement) return null;
  const q: XZ = [p[0] - placement.centre[0], p[1] - placement.centre[1]];
  const near = (ring: XZ[]) => contains(ring, q) || ring.some((r, i) => segDist(q, r, ring[(i + 1) % ring.length]) < slop);
  const fs = pool.features ?? [];
  for (let i = fs.length - 1; i >= 0; i--) {
    const f = fs[i];
    if (f.kind === "spa") {
      if (near(new PoolSpa(f, placement.frame(f)).ring(SPA_BORDER))) return f.id;
    } else if (placement.layers(f).some((l) => near(l.outline))) return f.id;
  }
  return null;
}

/** A feature's footprint, for drawing it picked: each tread or the tub's stone. */
export function featureRings(pool: PoolRecipe, f: PoolFeature): XZ[][] {
  const placement = PoolPlacement.make(pool);
  if (!placement) return [];
  const c = placement.centre;
  const rings = f.kind === "spa" ? [new PoolSpa(f, placement.frame(f)).ring(SPA_BORDER)] : placement.layers(f).map((l) => l.outline);
  return rings.map((r) => r.map((p) => add(p, c)));
}

function segDist(p: XZ, a: XZ, b: XZ): number {
  const d: XZ = [b[0] - a[0], b[1] - a[1]];
  const l2 = d[0] * d[0] + d[1] * d[1] || 1e-9;
  const t = Math.min(Math.max(((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2, 0), 1);
  return dist(p, mixXZ(a, b, t));
}

/* ── Drawing ─────────────────────────────────────────────────────── */

const f1 = (v: number) => Math.round(v * 10) / 10;
/** A ring of plan points as an SVG path, on screen. */
export const ringPath = (pts: XZ[], S: (p: XZ) => Pt, closed = true) =>
  pts.length ? pts.map((p, i) => `${i ? "L" : "M"}${f1(S(p)[0])} ${f1(S(p)[1])}`).join("") + (closed ? "Z" : "") : "";

/** How a pool reads: an empty shell being built, its finish laid but dry,
 *  or full. */
export type Look = "shell" | "dry" | "water";

/** The patterns the pools use; once per sheet. */
export function PoolPatterns() {
  return (
    <defs>
      <pattern id="vv-pool-waves" width={16} height={9} patternUnits="userSpaceOnUse">
        <path d="M0 5q4-3.5 8 0t8 0" fill="none" stroke="rgba(255,255,255,.42)" strokeWidth={0.9} />
      </pattern>
      <pattern id="vv-pool-pebble" width={7} height={7} patternUnits="userSpaceOnUse">
        <circle cx={1.5} cy={2} r={0.7} fill="rgba(20,30,35,.22)" />
        <circle cx={5} cy={5.5} r={0.6} fill="rgba(255,255,255,.55)" />
        <circle cx={5.5} cy={1.2} r={0.5} fill="rgba(20,30,35,.15)" />
      </pattern>
    </defs>
  );
}

export function DeskPool({
  pool,
  S,
  ppm,
  look,
  fill = 1,
  picked = false,
  dim = false,
  label = true,
}: {
  pool: PoolRecipe;
  S: (p: XZ) => Pt;
  ppm: number;
  look: Look;
  /** How far the water has come in, 0 to 1, while it fills. */
  fill?: number;
  picked?: boolean;
  dim?: boolean;
  label?: boolean;
}) {
  const d = drawnPool(pool);
  if (!d) {
    // An outline that can't be built yet (mid-drag): its corners, as they are.
    const pts: XZ[] = pool.vertices.map((v) => [v.positionX, v.positionZ]);
    return <path d={ringPath(pts, S)} fill="rgba(138,58,42,.12)" stroke="#8a3a2a" strokeWidth={1.5} strokeDasharray="5 4" />;
  }
  const id = `vv-pool-${pool.id}`;
  const fin = pool.finish;
  const pebble = PEBBLES[fin?.pebble ?? "blueGrey"][1];
  const tile = TILES[fin?.tile ?? "cobalt"][1];
  const border = BORDERS[fin?.border ?? "travertine"][1];
  const wc = waterColours(pool);
  const flat = pool.floor?.profile === "flat";
  const lo = Math.min(...d.stops);
  const hi = Math.max(...d.stops);
  const [ax, ay] = S(d.a);
  const [bx, by] = S(d.b);
  const gradient = (gid: string, from: string, to: string) => (
    <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1={f1(ax)} y1={f1(ay)} x2={f1(bx)} y2={f1(by)}>
      {d.stops.map((v, k) => (
        <stop key={k} offset={k / 8} stopColor={mixHex(from, to, flat ? 0.4 : (v - lo) / Math.max(hi - lo, 0.01))} />
      ))}
    </linearGradient>
  );
  const water = ringPath(d.water, S);
  const stone = ringPath(d.stone, S);
  const filled = look === "water" && fill > 0;
  const tileW = f1(Math.max(2, 0.3 * ppm));
  const tiled = fin?.tiledSteps !== false;
  const treadLine = filled ? (tiled ? tile : "rgba(255,255,255,.85)") : SHELL_LINE;
  const tread = filled ? mixHex(wc.shallow, "#ffffff", 0.32) : SHELL_TREAD;
  const [fx, fy] = S(d.deepAt);

  return (
    <g opacity={dim ? 0.42 : 1} pointerEvents="none">
      <defs>
        {look === "dry"
          ? gradient(`${id}-s`, mixHex(pebble, "#ffffff", 0.55), mixHex(pebble, "#ffffff", 0.18))
          : gradient(`${id}-s`, SHELL[0], SHELL[1])}
        {gradient(`${id}-w`, wc.shallow, wc.deep)}
        <clipPath id={`${id}-in`}>
          <path d={water} />
        </clipPath>
        {filled && fill < 1 && (
          <clipPath id={`${id}-fill`}>
            <circle cx={f1(fx)} cy={f1(fy)} r={f1(Math.max(0.01, fill * d.reach * ppm))} />
          </clipPath>
        )}
      </defs>
      {picked && <path d={stone} fill="none" stroke="var(--accent)" strokeOpacity={0.35} strokeWidth={12} strokeLinejoin="round" />}
      <path d={stone} fill={border} stroke={STONE_LINE} strokeOpacity={0.6} strokeWidth={1} strokeLinejoin="round" />
      <path d={water} fill={`url(#${id}-s)`} />
      <g clipPath={`url(#${id}-in)`}>
        {d.ledges.map((l, i) => (
          <path key={i} d={ringPath(l, S)} fill={SHELL_TREAD} stroke={SHELL_LINE} strokeWidth={1.1} />
        ))}
      </g>
      {look === "dry" && (
        <g clipPath={`url(#${id}-in)`}>
          <path d={water} fill="url(#vv-pool-pebble)" />
          <path d={water} fill="none" stroke={tile} strokeWidth={tileW} />
        </g>
      )}
      {filled && (
        <g clipPath={fill < 1 ? `url(#${id}-fill)` : undefined}>
          <path d={water} fill={`url(#${id}-w)`} />
          <path d={water} fill="url(#vv-pool-waves)" opacity={0.5} />
          <g clipPath={`url(#${id}-in)`}>
            <path d={water} fill="none" stroke={tile} strokeWidth={tileW} />
            {d.ledges.map((l, i) => (
              <path
                key={i}
                d={ringPath(l, S)}
                fill={tread}
                stroke={treadLine}
                strokeWidth={tiled ? Math.max(1.6, 0.08 * ppm) : 1.1}
              />
            ))}
          </g>
        </g>
      )}
      <path d={water} fill="none" stroke={RIM} strokeOpacity={0.7} strokeWidth={1} />
      {d.spas.map((sp, i) => {
        const full = filled && fill > 0.5;
        return (
          <g key={i}>
            <path d={ringPath(sp.stone, S)} fill={border} stroke={STONE_LINE} strokeOpacity={0.6} strokeLinejoin="round" />
            <path
              d={ringPath(sp.water, S)}
              fill={full ? mixHex(wc.shallow, "#ffffff", 0.1) : look === "dry" ? mixHex(pebble, "#ffffff", 0.4) : "#d3d0c8"}
              stroke={RIM}
              strokeOpacity={0.7}
            />
            {full && <path d={ringPath(sp.water, S)} fill="url(#vv-pool-waves)" opacity={0.55} />}
            {full &&
              sp.spill.map((l, k) => (
                <g key={k}>
                  <path d={ringPath(l, S, false)} fill="none" stroke="#fff" strokeWidth={6} strokeLinecap="round" />
                  <path d={ringPath(l, S, false)} fill="none" stroke={SPILL} strokeWidth={3.4} strokeLinecap="round" />
                </g>
              ))}
          </g>
        );
      })}
      {label && <PoolName at={S(d.middle)} room={chordAt(d.water.map(S), S(d.middle))} text={pool.reached != null ? "POOL · UNFINISHED" : poolLabel(d.shallow, d.deep)} />}
    </g>
  );
}

/** How wide the water is across the row through `at`, on screen. */
function chordAt(pts: Pt[], [x0, y0]: Pt): number {
  const xs: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    if (y1 === y2 || y0 < Math.min(y1, y2) || y0 >= Math.max(y1, y2)) continue;
    xs.push(x1 + ((y0 - y1) / (y2 - y1)) * (x2 - x1));
  }
  xs.sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i] <= x0 && x0 <= xs[i + 1]) return xs[i + 1] - xs[i];
  return 0;
}

/** The pool's name across its water: the whole of it if it fits, else
 *  just POOL, else nothing — never over the coping. */
function PoolName({ at: [x, y], text, room }: { at: Pt; text: string; room: number }) {
  const wide = (t: string) => t.length * 6.7 + 10;
  const shown = wide(text) <= room ? text : wide("POOL") <= room ? "POOL" : null;
  if (!shown) return null;
  return (
    <text
      x={f1(x)}
      y={f1(y + 3)}
      textAnchor="middle"
      style={{ font: "600 9.5px var(--font-sans, system-ui)", letterSpacing: "0.1em" }}
      fill="#13303c"
      stroke="rgba(255,255,255,.7)"
      strokeWidth={3}
      paintOrder="stroke"
    >
      {shown}
    </text>
  );
}

/** A small label on the plan: a length, a turn, a depth. */
export function Chip({ at: [x, y], text, dark = false }: { at: Pt; text: string; dark?: boolean }) {
  const w = text.length * 6.4 + 14;
  return (
    <g transform={`translate(${f1(x - w / 2)} ${f1(y - 10)})`} pointerEvents="none">
      <rect width={f1(w)} height={20} rx={6} fill={dark ? "var(--accent)" : "#fff"} stroke={dark ? "none" : "rgba(28,42,33,.22)"} />
      <text
        x={f1(w / 2)}
        y={14}
        textAnchor="middle"
        fill={dark ? "#fff" : "var(--ink, #1c2a21)"}
        style={{ font: "600 11px var(--font-sans, system-ui)" }}
      >
        {text}
      </text>
    </g>
  );
}

/* ── Little pictures for the panel ───────────────────────────────── */

const ST = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinejoin: "round", strokeLinecap: "round" } as const;

export function FeatureIcon({ kind, size = 26 }: { kind: PoolFeature["kind"]; size?: number }) {
  return (
    <svg viewBox="0 0 26 26" width={size} height={size} aria-hidden {...ST}>
      {kind === "steps" && <path d="M3 6h5v5h5v5h5v5h5" />}
      {kind === "baja" && (
        <>
          <path d="M3 11h12v4h4v4h4" />
          <path d="M3 7c3-2 6 2 9 0s6 2 9 0" strokeWidth={1.2} />
        </>
      )}
      {kind === "bench" && (
        <>
          <path d="M4 4v17h18" />
          <path d="M4 13h8v8" />
        </>
      )}
      {kind === "spa" && (
        <>
          <circle cx={13} cy={13} r={9} />
          <path d="M8 13c1.7-1.6 3.3 1.6 5 0s3.3 1.6 5 0" />
        </>
      )}
    </svg>
  );
}

export function FeatureShapeIcon({ kind, shape }: { kind: PoolFeature["kind"]; shape: PoolFeature["shape"] }) {
  return (
    <svg viewBox="0 0 28 22" width={40} height={30} aria-hidden {...ST} strokeWidth={1.6}>
      {kind === "spa" && shape === "rounded" ? (
        <circle cx={14} cy={11} r={7.5} />
      ) : kind === "bench" && shape === "rounded" ? (
        <>
          <path d="M3 5h22" />
          <path d="M6 5a8 8 0 0 0 16 0M10 5a4 4 0 0 0 8 0" />
        </>
      ) : shape === "rounded" ? (
        <>
          <path d="M3 5h22" />
          <path d="M7 5a7 7 0 0 0 14 0" />
        </>
      ) : shape === "straight" ? (
        <>
          <path d="M3 5h22" />
          <rect x={7} y={5} width={14} height={9} />
        </>
      ) : shape === "wall" ? (
        <>
          <path d="M3 9q11-7 22 0" />
          <path d="M5 15q9-6 18 0" />
        </>
      ) : shape === "whole" ? (
        <>
          <path d="M3 5h22" />
          <rect x={3} y={5} width={22} height={9} />
        </>
      ) : (
        <rect x={7} y={4} width={14} height={14} />
      )}
    </svg>
  );
}
