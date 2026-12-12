"use client";

// The pool from the side, cut along its floor from the shallow end to the
// deep one, to scale. On the Depth tab it's the whole view, with two
// sliders on the floor where the drop starts and ends; on the others it's a
// strip under the plan. Always empty: it fills when the pool is done.
// Mirrors PoolCutView.swift in the app.

import { useEffect, useMemo, useRef, useState } from "react";
import { FOOT, WATER_Y, feet, kindTitle, rampOf, type PoolRecipe } from "@/lib/pool/design";
import { dot, type XZ } from "@/lib/pool/geom";
import { PoolPlacement, PoolSpa, SPA_BORDER, SPA_DEPTH } from "@/lib/pool/placement";
import { copingColor } from "@/lib/pool/swatches";
import { PEBBLES, mixHex } from "./pool-art";

const f1 = (v: number) => Math.round(v * 10) / 10;
const GROUND = "#dccfb3";
const SHELL = "#efebe3";
const LINE = "#7d786d";
const TREAD = "#d9d5cc";
const ACCENT = "var(--accent)";

type Cut = {
  lo: number;
  run: number;
  depth: (u: number) => number;
  deepest: number;
  /** Above the water: the tallest hot tub's rim. */
  up: number;
  pieces: Piece[];
};
type Piece =
  | { kind: "ledges"; id: string; end: boolean; title: string; rects: { u0: number; u1: number; top: number }[] }
  | { kind: "spa"; id: string; end: boolean; u0: number; u1: number; i0: number; i1: number; rim: number };

function cutOf(pool: PoolRecipe): Cut | null {
  const placement = PoolPlacement.make(pool);
  if (!placement) return null;
  const axis = placement.floor.direction;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of placement.wall.points) {
    lo = Math.min(lo, dot(p, axis));
    hi = Math.max(hi, dot(p, axis));
  }
  const at = (u: number): XZ => [axis[0] * u, axis[1] * u];
  const span = (pts: XZ[]) => {
    const us = pts.map((p) => dot(p, axis));
    return [Math.min(...us), Math.max(...us)] as const;
  };
  const pieces: Piece[] = [];
  let up = 0.15;
  for (const f of pool.features ?? []) {
    const fr = placement.frame(f);
    const end = Math.abs(dot(fr.n, axis)) > 0.55;
    if (f.kind === "spa") {
      const s = new PoolSpa(f, fr);
      const [u0, u1] = span(s.ring(SPA_BORDER));
      const [i0, i1] = span(s.ring(0));
      const rim = -WATER_Y + f.raised;
      up = Math.max(up, rim + 0.1);
      pieces.push({ kind: "spa", id: f.id, end, u0, u1, i0, i1, rim });
      continue;
    }
    const rects = placement.layers(f).map((l) => {
      const [u0, u1] = span(l.outline);
      return { u0, u1, top: WATER_Y - l.top };
    });
    if (rects.length) pieces.push({ kind: "ledges", id: f.id, end, title: kindTitle(f.kind), rects });
  }
  return {
    lo,
    run: Math.max(hi - lo, 0.1),
    depth: (u) => placement.floor.depth(at(u)),
    deepest: placement.floor.deepest,
    up,
    pieces,
  };
}

/** Its size, kept up with. */
function useSize<T extends Element>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export function PoolCut({
  pool,
  big,
  finish,
  picked,
  onSlide,
}: {
  pool: PoolRecipe;
  /** The Depth tab: the whole view, to a depth scale that stays put, with
   *  the drop's sliders. */
  big: boolean;
  /** On the Finish tab the floor shows its pebble. */
  finish: boolean;
  /** The feature picked on the Features tab. */
  picked: string | null;
  /** A slider moved to `t`, a share from the shallow end; `done` when let go. */
  onSlide?: (end: boolean, t: number, done: boolean) => void;
}) {
  const [ref, { w: W, h: H }] = useSize<SVGSVGElement>();
  const cut = useMemo(() => cutOf(pool), [pool]);
  const [held, setHeld] = useState<boolean | null>(null);
  const fl = pool.floor;
  if (!cut || !fl) return <svg ref={ref} className="absolute inset-0 h-full w-full" />;

  const { lo, run } = cut;
  const flat = fl.profile === "flat";
  const middle = fl.profile === "middle";
  const top = big ? 64 : 28;
  const below = big ? 84 : 36;
  // On the Depth tab the scale is set for a ten-foot pool, so a deeper end
  // reads deeper; the strip just fits the pool it has.
  const reach = big ? 10 * FOOT : cut.deepest;
  const s = Math.max(
    0.1,
    big
      ? Math.min((W - 90) / (run + 2.6), (H - top - below) / (reach + cut.up + 0.3))
      : Math.min((W - 40) / (run + 2.6), (H - top - 12) / (cut.deepest + cut.up + 0.3))
  );
  const x0 = W / 2 - (run / 2) * s;
  const X = (u: number) => x0 + (u - lo) * s;
  const yW = top + (big ? Math.max(0, (H - top - below - (reach + cut.up + 0.3) * s) / 2) : 0) + cut.up * s;
  const Y = (d: number) => yW + d * s;
  const yC = Y(WATER_Y);
  const xl = X(lo);
  const xr = X(lo + run);
  const bw = (pool.finish?.borderWidth ?? 12 * 0.0254) * s;
  const border = copingColor(pool);
  const floorPts = Array.from({ length: 49 }, (_, i) => {
    const u = lo + (run * i) / 48;
    return `${f1(X(u))} ${f1(Y(cut.depth(u)))}`;
  });
  const floorStroke = finish ? mixHex(PEBBLES[pool.finish?.pebble ?? "blueGrey"][1], "#ffffff", 0.15) : LINE;
  const shareDepth = (t: number) => cut.depth(lo + t * run);
  const say = (t: number) => feet(Math.round((t * run) / 0.0254) * 0.0254);

  // The sliders: where the drop starts and ends, as shares from the shallow
  // end (of a deep middle, from either end to the middle).
  const k = middle ? 0.5 : 1;
  const [r0, r1] = rampOf(fl);
  const a = r0 * k;
  const b = r1 * k;
  const XT = (t: number) => x0 + t * run * s;
  const shareAt = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    return r ? Math.min(Math.max((clientX - r.left - x0) / (run * s), 0), 1) : 0;
  };

  const thumb = (t: number, d: number, end: boolean, label: string) => {
    const x = XT(t);
    const y = Y(d);
    const on = held === end;
    return (
      <g
        key={end ? "end" : "start"}
        style={{ cursor: "ew-resize" }}
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget.ownerSVGElement ?? e.currentTarget).setPointerCapture?.(e.pointerId);
          setHeld(end);
          onSlide?.(end, shareAt(e.clientX), false);
        }}
      >
        <rect x={f1(x - 26)} y={f1(y - 18)} width={52} height={36} fill="transparent" />
        <rect x={f1(x - (on ? 20 : 18))} y={f1(y - 12)} width={on ? 40 : 36} height={24} rx={12} fill={ACCENT} stroke="#fff" strokeWidth={2.5} />
        <path
          d={`M${f1(x - 8)} ${f1(y)}h16M${f1(x - 4.5)} ${f1(y - 3.5)}l-3.5 3.5 3.5 3.5M${f1(x + 4.5)} ${f1(y - 3.5)}l3.5 3.5-3.5 3.5`}
          fill="none"
          stroke="#fff"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          pointerEvents="none"
        />
        <CutChip at={[x, y - 30]} text={label} />
      </g>
    );
  };

  return (
    <svg
      ref={ref}
      className="absolute inset-0 h-full w-full select-none"
      style={{ touchAction: "none" }}
      onPointerMove={(e) => {
        if (held != null) onSlide?.(held, shareAt(e.clientX), false);
      }}
      onPointerUp={(e) => {
        if (held == null) return;
        onSlide?.(held, shareAt(e.clientX), true);
        setHeld(null);
      }}
      onPointerCancel={() => setHeld(null)}
    >
      <defs>
        <pattern id="vv-cut-dots" width={6} height={6} patternUnits="userSpaceOnUse">
          <circle cx={3} cy={3} r={0.8} fill="rgba(28,42,33,.33)" />
        </pattern>
      </defs>
      {W > 60 && H > 40 && (
        <>
          <rect x={0} y={f1(yC)} width={W} height={Math.max(0, H - yC)} fill={GROUND} />
          <rect x={0} y={f1(yC)} width={W} height={Math.max(0, H - yC)} fill="url(#vv-cut-dots)" opacity={0.5} />
          <path
            d={`M${f1(xl)} ${f1(yC)}L${floorPts.join("L")}L${f1(xr)} ${f1(yC)}Z`}
            fill={SHELL}
            stroke={floorStroke}
            strokeWidth={finish ? 5 : 1.5}
            strokeLinejoin="round"
          />
          {[
            [xl - bw, xl],
            [xr, xr + bw],
          ].map(([p, q], i) => (
            <rect key={i} x={f1(p)} y={f1(yC - 3)} width={f1(q - p)} height={6} fill={border} stroke="#5f584a" strokeOpacity={0.6} />
          ))}
          {cut.pieces.map((piece) => {
            const on = piece.id === picked;
            const stroke = on ? ACCENT : LINE;
            const sw = on ? 2 : 1.2;
            if (piece.kind === "spa") {
              const yt = Y(-piece.rim);
              const yb = Y(-piece.rim + SPA_DEPTH);
              const t = SPA_BORDER * s;
              return (
                <g key={piece.id} opacity={piece.end ? 1 : 0.55}>
                  <rect
                    x={f1(X(piece.u0))}
                    y={f1(yt)}
                    width={f1((piece.u1 - piece.u0) * s)}
                    height={f1(yb - yt + t)}
                    fill="#cfcac0"
                    stroke={stroke}
                    strokeWidth={sw}
                    strokeDasharray={piece.end ? undefined : "4 3"}
                  />
                  <rect x={f1(X(piece.i0))} y={f1(yt)} width={f1((piece.i1 - piece.i0) * s)} height={f1(yb - yt)} fill={SHELL} />
                  <rect
                    x={f1(X(piece.u0) - 0.1 * s)}
                    y={f1(yt - 3)}
                    width={f1((piece.u1 - piece.u0 + 0.2) * s)}
                    height={5}
                    fill={border}
                    stroke="#5f584a"
                    strokeOpacity={0.6}
                  />
                </g>
              );
            }
            if (!piece.end) {
              const u0 = Math.min(...piece.rects.map((r) => r.u0));
              const u1 = Math.max(...piece.rects.map((r) => r.u1));
              const d0 = Math.min(...piece.rects.map((r) => r.top));
              const mid = (u0 + u1) / 2;
              return (
                <g key={piece.id}>
                  <rect
                    x={f1(X(u0))}
                    y={f1(Y(d0))}
                    width={f1((u1 - u0) * s)}
                    height={f1(Math.max(2, Y(cut.depth(mid)) - Y(d0)))}
                    fill="#d5d1c8"
                    fillOpacity={0.5}
                    stroke={stroke}
                    strokeWidth={sw}
                    strokeDasharray="4 3"
                  />
                  <text x={f1(X(mid))} y={f1(Y(d0) - 5)} textAnchor="middle" fill="var(--muted, #5c675e)" style={{ font: "500 10px var(--font-sans, system-ui)" }}>
                    {piece.title}, on a side wall
                  </text>
                </g>
              );
            }
            return (
              <g key={piece.id}>
                {piece.rects.map((r, i) => {
                  const n = 8;
                  const bottom = Array.from({ length: n + 1 }, (_, j) => {
                    const u = r.u1 - ((r.u1 - r.u0) * j) / n;
                    return `${f1(X(u))} ${f1(Y(Math.max(cut.depth(u), r.top)))}`;
                  });
                  return (
                    <path
                      key={i}
                      d={`M${f1(X(r.u0))} ${f1(Y(r.top))}L${f1(X(r.u1))} ${f1(Y(r.top))}L${bottom.join("L")}Z`}
                      fill={TREAD}
                      stroke={stroke}
                      strokeWidth={sw}
                      strokeLinejoin="round"
                    />
                  );
                })}
              </g>
            );
          })}
          <text x={14} y={20} fill="var(--ink, #1c2a21)" style={{ font: "600 11.5px var(--font-sans, system-ui)" }}>
            Side view, {middle ? "end to end" : "shallow end to deep end"}
          </text>
          <text x={W - 14} y={20} textAnchor="end" fill="var(--muted, #5c675e)" style={{ font: "500 11.5px var(--font-sans, system-ui)" }}>
            {feet(run)} long · to scale
          </text>
          <Depth x={xl + 8} y={big ? Y(shareDepth(0)) + 18 : Y(shareDepth(0)) - 7} text={feet(shareDepth(0))} />
          {!flat && <Depth x={xr - 8} y={big ? Y(shareDepth(1)) + 18 : Y(shareDepth(1)) - 7} text={feet(shareDepth(1))} end />}
          {middle && <Depth x={XT(0.5)} y={big ? Y(shareDepth(0.5)) + 18 : Y(shareDepth(0.5)) - 7} text={feet(shareDepth(0.5))} centre />}
          {!big && (
            <text
              x={f1(XT(fl.profile === "slope" ? 0.74 : 0.5))}
              y={f1(Y(shareDepth(fl.profile === "slope" ? 0.74 : 0.5)) - (middle ? 26 : 12))}
              textAnchor="middle"
              fill="var(--muted, #5c675e)"
              style={{ font: "500 12px var(--font-sans, system-ui)" }}
            >
              Fills when you press Done
            </text>
          )}
          {big && !flat && (
            <>
              {middle &&
                [
                  [1 - a, fl.shallow],
                  [1 - b, fl.deep],
                ].map(([t, d], i) => <circle key={i} cx={f1(XT(t))} cy={f1(Y(d))} r={5} fill="#fff" stroke={ACCENT} strokeWidth={2} />)}
              {thumb(a, fl.shallow, false, `Drop starts ${say(a)}${middle ? " from the end" : " in"}`)}
              {thumb(b, fl.deep, true, `${middle ? "Deep floor starts " : "Drop ends "}${say(b)}${middle ? " from the end" : " in"}`)}
            </>
          )}
        </>
      )}
    </svg>
  );
}

function Depth({ x, y, text, end = false, centre = false }: { x: number; y: number; text: string; end?: boolean; centre?: boolean }) {
  return (
    <text
      x={f1(x)}
      y={f1(y)}
      textAnchor={centre ? "middle" : end ? "end" : "start"}
      fill="#13303c"
      stroke="rgba(255,255,255,.8)"
      strokeWidth={3}
      paintOrder="stroke"
      style={{ font: "600 11px var(--font-sans, system-ui)" }}
    >
      {text}
    </text>
  );
}

function CutChip({ at: [x, y], text }: { at: [number, number]; text: string }) {
  const w = text.length * 6.4 + 14;
  return (
    <g transform={`translate(${f1(x - w / 2)} ${f1(y - 10)})`} pointerEvents="none">
      <rect width={f1(w)} height={20} rx={6} fill={ACCENT} />
      <text x={f1(w / 2)} y={14} textAnchor="middle" fill="#fff" style={{ font: "600 11px var(--font-sans, system-ui)" }}>
        {text}
      </text>
    </g>
  );
}
