"use client";

// The pool builder on the Design tab: which pool is open and on what tab,
// what's picked on it, and what a press on the sheet does to it — drag the
// pool, a corner, the turning handle, a feature along the wall; set a new
// pool down, or trace one. The sheet hands its pointer and keys here while
// the builder's open (or a pool is being set down); the doc and its undo
// stay with the builder, and every change goes through `changed`, the
// headset's one rule for a pool.

import { useRef, useState } from "react";
import { FOOT, feet, newFinish, newFeature, newId, type PoolRecipe, type PoolShape, type PoolStep } from "@/lib/pool/design";
import { changed, isBare, openingTab, removeFeature, removePoint, slidDrop, slidFeature, toggleCurve, type Edit } from "@/lib/pool/edit";
import { add, dist, sub, type XZ } from "@/lib/pool/geom";
import { curveRuns } from "@/lib/pool/outline";
import { PoolPlacement } from "@/lib/pool/placement";
import { extent, vertexP } from "@/lib/pool/recipe";
import { begin, middleOfEdge, moved, placed, put, rotatedBy, shapePoints, shapeSize, squared } from "@/lib/pool/shapes";
import { outlineOf } from "@/lib/pool/build";
import type { PlanFrame } from "@/lib/site-plan/plan";
import type { Pt } from "./drawing";
import type { View } from "./geometry";
import { Chip, DeskPool, PoolPatterns, drawnPool, featureAt, featureRings, poolAt, ringPath, type Look } from "./pool-art";
import { PoolCut } from "./pool-cut";
import { PoolPanel, type Arm } from "./pool-panel";

/** What the sheet gives a press: where it is on the plan and on screen,
 *  and how to get from one to the other. */
export type PoolFrame = { S: (p: XZ) => Pt; ppm: number };

/** The sheet's pointer and keys, while the pools have them. A press
 *  either starts a drag that's theirs (`"drag"`) or is a click, done when
 *  it's let go without moving (a drag pans the sheet instead). */
export type PoolInput = {
  down: (p: XZ, at: Pt, f: PoolFrame) => "drag" | (() => void);
  move: (p: XZ, at: Pt, f: PoolFrame) => void;
  up: () => void;
  hover: (p: XZ | null, at: Pt | null, f: PoolFrame | null) => void;
  dbl: (p: XZ, at: Pt, f: PoolFrame) => boolean;
  key: (e: KeyboardEvent) => boolean;
  cursor: string | null;
};

type Open = { id: string; tab: PoolStep };
type Drag =
  | { kind: "move"; base: PoolRecipe; from: XZ }
  | { kind: "corner"; base: PoolRecipe; id: string }
  | { kind: "turn"; base: PoolRecipe; middle: XZ; a0: number }
  | { kind: "feature"; base: PoolRecipe; id: string; grab: number };

/** The turning handle's reach past the pool's edge, in metres. */
const TURN_OUT = 1.8;
const TURN_STEP = (5 * Math.PI) / 180;
/** Pixels a press may be from a handle and still take it. */
const HIT = 9;

const near = (a: Pt, b: Pt, r: number) => Math.hypot(a[0] - b[0], a[1] - b[1]) < r;

/** Where a pool's turning handle is, and where its stalk starts. */
function turnHandle(pool: PoolRecipe): { from: XZ; at: XZ } {
  const ex = extent(pool);
  const a = pool.turn ?? 0;
  let out: XZ = [-Math.sin(a), Math.cos(a)];
  // Up the sheet, whichever way it's turned.
  if (out[1] > 0) out = [-out[0], -out[1]];
  const r = ex.size[1] / 2 + (pool.finish?.borderWidth ?? 0.3);
  return { from: add(ex.middle, [out[0] * r, out[1] * r]), at: add(ex.middle, [out[0] * (r + TURN_OUT), out[1] * (r + TURN_OUT)]) };
}

/** Each run of the outline between two corners, curves filled in. */
const runsOf = (pool: PoolRecipe) =>
  curveRuns(pool.vertices.map(vertexP), pool.vertices.map((v) => !!v.smooth), true, 0.12, 96);

export function usePoolEditor({
  pools,
  apply,
  undo,
  redo,
  canUndo,
  canRedo,
  say,
  prices,
  editable,
  selected,
  onSelect,
  returnToPlan,
  camera,
}: {
  pools: PoolRecipe[];
  apply: (change: (d: { pools: PoolRecipe[] }) => { pools: PoolRecipe[] }, merge?: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  say: (text: string) => void;
  prices: Record<string, number>;
  editable: boolean;
  /** What's picked on the Design tab, a pool among them. */
  selected: string | null;
  onSelect: (id: string | null) => void;
  returnToPlan: () => void;
  /** The sheet's view, to frame the pool while it's built. */
  camera: { view(): View | null; show(v: View): void; fit(box: PlanFrame): void } | null;
}) {
  const [opened, setOpen] = useState<Open | null>(null);
  const [corner, setCorner] = useState<string | null>(null);
  const [feature, setFeature] = useState<string | null>(null);
  const [arm, setArm] = useState<Arm | null>(null);
  const [live, setLive] = useState<PoolRecipe | null>(null);
  const [cursor, setCursor] = useState<XZ | null>(null);
  const [pointer, setPointer] = useState<string | null>(null);
  const [placing, setPlacing] = useState<PoolShape | null>(null);
  const [tracing, setTracing] = useState<XZ[] | null>(null);
  const [turning, setTurning] = useState<number | null>(null);
  const [fill, setFill] = useState<{ id: string; t: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const before = useRef<View | null>(null);

  // Undone back past the pool's making, there's nothing left to build.
  const pool = opened ? (pools.find((p) => p.id === opened.id) ?? null) : null;
  const open = pool ? opened : null;
  const shown = (pool && live?.id === pool.id ? live : null) ?? pool;

  /* ── Changing it ── */

  /** One change to the open pool, through the headset's rule. False when
   *  it was refused, which is said. */
  function edit(change: (p: PoolRecipe) => PoolRecipe | Edit, merge?: string): boolean {
    if (!pool || !editable) return false;
    const out = change(pool);
    const e: Edit = "vertices" in out ? changed(pool, () => out) : "refused" in out ? out : changed(pool, () => out.pool);
    if ("refused" in e) {
      say(e.refused);
      return false;
    }
    if (JSON.stringify(e.pool) === JSON.stringify(pool)) return true;
    const next = e.pool;
    apply((d) => ({ ...d, pools: d.pools.map((q) => (q.id === next.id ? next : q)) }), merge);
    return true;
  }

  /** `made`: a pool just added, not in `pools` till the next render. */
  function openPool(id: string, tab?: PoolStep, made?: PoolRecipe) {
    const p = made ?? pools.find((q) => q.id === id);
    if (!p) return;
    before.current = camera?.view() ?? null;
    const at = tab ?? openingTab(p);
    // All but its finish is built on the plan.
    if (at !== 4) returnToPlan();
    setOpen({ id, tab: at });
    setCorner(null);
    setFeature(null);
    setArm(null);
    setPlacing(null);
    setTracing(null);
    setFill(null);
    onSelect(null);
    // The pool, with room round it and the side view under it.
    const d = drawnPool(p);
    if (d && camera) {
      const xs = d.stone.map((q) => q[0]);
      const zs = d.stone.map((q) => q[1]);
      const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
      const hw = (x1 - x0) / 2 + 6;
      const hh = (z1 - z0) / 2 + 6;
      camera.fit({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 + hh * 0.35, halfWidth: hw, halfHeight: hh * 1.4 });
    }
  }

  function close(done: boolean) {
    if (!pool || !open) return;
    if (done) {
      if (pool.reached != null) apply((d) => ({ ...d, pools: d.pools.map((q) => (q.id === pool.id ? { ...q, reached: null } : q)) }));
      startFill(pool.id);
    } else if (pool.reached != null && pool.reached !== open.tab) {
      // Left unfinished: it opens again where it was left.
      const tab = open.tab;
      apply((d) => ({ ...d, pools: d.pools.map((q) => (q.id === pool.id ? { ...q, reached: tab } : q)) }));
    }
    setOpen(null);
    setLive(null);
    setArm(null);
    setCorner(null);
    setFeature(null);
    onSelect(pool.id);
    const v = before.current;
    before.current = null;
    if (v && camera) camera.show(v);
  }

  /** The water comes in from the deep end. */
  function startFill(id: string) {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t0 = performance.now() + 200;
    setFill({ id, t: 0 });
    const tick = (t: number) => {
      const u = Math.min(Math.max((t - t0) / 1700, 0), 1);
      setFill((f) => (f && f.id === id ? { id, t: 1 - (1 - u) * (1 - u) } : f));
      if (u < 1) requestAnimationFrame(tick);
      else setFill((f) => (f && f.id === id ? null : f));
    };
    requestAnimationFrame(tick);
  }

  function setTab(tab: PoolStep) {
    if (!open) return;
    if (tab !== 4) returnToPlan();
    if (tab === 4 && pool && pool.reached != null && !pool.finish) {
      edit(p => ({...p, finish: {...newFinish(), materialVersion: 1, copingID: "ivory"}}));
    }
    setOpen({ ...open, tab });
    setArm(null);
    setCorner(null);
    if (tab !== 3) setFeature(null);
  }

  /** A new pool, set down whole. */
  function setDown(shape: PoolShape, at: XZ) {
    const p = placed(shape, at, 0, 0);
    apply((d) => ({ ...d, pools: [...d.pools, p] }));
    openPool(p.id, 1, p);
  }

  /** A traced one, closed. Its length runs along its longest side. */
  function closeTrace(pts: XZ[]) {
    let best = 0;
    let turn = 0;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const l = dist(p, q);
      if (l > best) [best, turn] = [l, Math.atan2(q[1] - p[1], q[0] - p[0])];
    });
    const p = begin({
      id: newId(),
      vertices: pts.map(([x, z]) => ({ id: newId(), positionX: x, positionY: 0, positionZ: z })),
      depthMeters: 5 * FOOT,
      shape: "freehand",
      turn,
    });
    if (!outlineOf(p)) {
      say("That outline crosses itself or is too small for a pool");
      return;
    }
    apply((d) => ({ ...d, pools: [...d.pools, p] }));
    openPool(p.id, 1, p);
  }

  /** A feature dropped where it was clicked: on the nearest spot along the
   *  wall with room. */
  function dropFeature(p: XZ) {
    if (!pool || !arm?.shape) return;
    const placement = PoolPlacement.make(pool);
    if (!placement) return;
    const q = sub(p, placement.centre);
    const nr = placement.wall.nearest(q);
    if (nr.distance > 1 && !placement.wall.contains(q)) return say("Drop it on the inside of the wall.");
    const f = newFeature(arm.kind, arm.shape, p);
    const set = placement.settle(f, nr.s, pool.features ?? []);
    if (!set) {
      return say(
        arm.shape === "whole" && placement.wall.corners.every((c) => !c.convex)
          ? "A whole-end shelf needs square corners to run between."
          : "No room there. Features stop against each other."
      );
    }
    if (edit((x) => ({ ...x, features: [...(x.features ?? []), set.f] }))) {
      setFeature(set.f.id);
      setArm(null);
    }
  }

  /* ── The sheet's pointer ── */

  function down(p: XZ, at: Pt, { S, ppm }: PoolFrame): "drag" | (() => void) {
    if (placing) return () => setDown(placing, p);
    if (tracing) {
      return () => {
        if (tracing.length >= 3 && near(S(tracing[0]), at, 12)) closeTrace(tracing);
        else setTracing([...tracing, p]);
      };
    }
    if (!pool || !open || !editable) return () => {};
    if (open.tab === 1) {
      const t = turnHandle(pool);
      if (near(S(t.at), at, 13)) {
        const m = extent(pool).middle;
        drag.current = { kind: "turn", base: pool, middle: m, a0: Math.atan2(p[1] - m[1], p[0] - m[0]) };
        setTurning(0);
        return "drag";
      }
      const v = pool.vertices.find((q) => near(S(vertexP(q)), at, HIT));
      if (v) {
        setCorner(v.id);
        drag.current = { kind: "corner", base: pool, id: v.id };
        return "drag";
      }
      // A dot between corners: a new corner, dragged from where it was made.
      const runs = runsOf(pool);
      for (let i = 0; i < pool.vertices.length; i++) {
        const mid = middleOfEdge(pool, i);
        const r = runs[i];
        if (!r || dist(r[0], r[r.length - 1]) * ppm < 34) continue;
        if (!near(S(mid), at, HIT)) continue;
        const id = newId();
        const base = put(pool, id, mid, pool.vertices[i].id);
        setCorner(id);
        setLive(base);
        drag.current = { kind: "corner", base, id };
        return "drag";
      }
      if (poolAt([pool], p)) {
        setCorner(null);
        drag.current = { kind: "move", base: pool, from: p };
        return "drag";
      }
      return () => setCorner(null);
    }
    if (open.tab === 3) {
      if (arm?.shape) return () => dropFeature(p);
      const id = featureAt(pool, p, 6 / ppm);
      if (id) {
        const placement = PoolPlacement.make(pool)!;
        const f = pool.features!.find((g) => g.id === id)!;
        const grab = placement.wall.gap(placement.wall.nearest(sub(p, placement.centre)).s, placement.frame(f).s);
        setFeature(id);
        setArm(null);
        drag.current = { kind: "feature", base: pool, id, grab };
        return "drag";
      }
      return () => setFeature(null);
    }
    return () => {};
  }

  function move(p: XZ) {
    const g = drag.current;
    if (!g) return;
    switch (g.kind) {
      case "move":
        setLive(moved(g.base, sub(p, g.from)));
        return;
      case "corner":
        setLive(put(g.base, g.id, squared(g.base, p, g.id, null, 0.15)));
        return;
      case "turn": {
        const a = Math.round((Math.atan2(p[1] - g.middle[1], p[0] - g.middle[0]) - g.a0) / TURN_STEP) * TURN_STEP;
        setTurning(a);
        setLive(a === 0 ? g.base : rotatedBy(g.base, a));
        return;
      }
      case "feature": {
        const r = slidFeature(g.base, g.id, p, g.grab);
        if (r) setLive(r.pool);
      }
    }
  }

  function up() {
    const g = drag.current;
    drag.current = null;
    setTurning(null);
    const next = live;
    setLive(null);
    if (!g || !next || next === g.base) return;
    // The base a new corner was added to isn't in the doc yet: the change
    // runs from the pool as it was.
    edit(() => next);
  }

  function hover(p: XZ | null, at: Pt | null, f: PoolFrame | null) {
    const wants = placing != null || tracing != null || !!arm?.shape;
    if (wants) setCursor(p);
    else if (cursor) setCursor(null);
    let c: string | null = null;
    if (placing || tracing) c = "crosshair";
    else if (arm?.shape) c = "copy";
    else if (pool && open && p && at && f) {
      if (open.tab === 1) {
        if (near(f.S(turnHandle(pool).at), at, 13)) c = "grab";
        else if (pool.vertices.some((q) => near(f.S(vertexP(q)), at, HIT)) || poolAt([pool], p)) c = "move";
      } else if (open.tab === 3 && featureAt(pool, p, 6 / f.ppm)) c = "grab";
    }
    if (c !== pointer) setPointer(c);
  }

  function dbl(_p: XZ, at: Pt, { S }: PoolFrame): boolean {
    if (!pool || !open || open.tab !== 1) return false;
    const v = pool.vertices.find((q) => near(S(vertexP(q)), at, HIT));
    if (!v) return false;
    edit((x) => toggleCurve(x, v.id));
    return true;
  }

  function key(e: KeyboardEvent): boolean {
    if (placing || tracing) {
      if (e.key === "Escape") {
        setPlacing(null);
        setTracing(null);
        setCursor(null);
        return true;
      }
      if (tracing && e.key === "Enter" && tracing.length >= 3) {
        closeTrace(tracing);
        return true;
      }
      if (tracing && (e.key === "Backspace" || e.key === "Delete")) {
        e.preventDefault();
        setTracing(tracing.slice(0, -1));
        return true;
      }
      return false;
    }
    if (!pool || !open) return false;
    if (e.key === "Escape") {
      if (arm) setArm(null);
      else if (corner) setCorner(null);
      else if (feature) setFeature(null);
      return true;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      if (open.tab === 1 && corner) {
        if (pool.vertices.length <= 3) say("A pool keeps three corners at least.");
        else if (edit((x) => removePoint(x, corner))) setCorner(null);
      } else if (open.tab === 3 && feature) {
        if (edit((x) => removeFeature(x, feature))) setFeature(null);
      }
      return true;
    }
    return false;
  }

  const active = editable && (open != null || placing != null || tracing != null);
  const input: PoolInput | null = active
    ? { down, move, up, hover, dbl, key, cursor: placing || tracing ? "crosshair" : pointer }
    : null;

  /* ── Drawing ── */

  /** Every pool built here; `quiet` on the Blueprint tab. */
  function art(S: (p: XZ) => Pt, ppm: number, all: PoolRecipe[], quiet = false) {
    if (!all.length) return null;
    return (
      <g>
        <PoolPatterns />
        {all.map((p) => {
          const isOpen = open?.id === p.id;
          const drawn = isOpen && shown ? shown : p;
          const look: Look = isBare(p, open) ? "shell" : isOpen ? "dry" : "water";
          return (
            <DeskPool
              key={p.id}
              pool={drawn}
              S={S}
              ppm={ppm}
              look={look}
              fill={fill?.id === p.id ? fill.t : 1}
              picked={!open && !quiet && selected === p.id}
              dim={quiet || (open != null && !isOpen)}
              label={!isOpen}
            />
          );
        })}
      </g>
    );
  }

  function over(S: (p: XZ) => Pt, ppm: number) {
    if (placing && cursor) {
      const pts = shapePoints(placing).map((q) => add(cursor, q.p));
      const size = shapeSize(placing);
      return (
        <g pointerEvents="none">
          <path
            d={ringPath(curveRuns(pts, shapePoints(placing).map((q) => q.smooth), true, 0.12, 96).flatMap((r) => r.slice(0, -1)), S)}
            fill="rgba(46,93,67,.14)"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeDasharray="7 5"
          />
          <Chip at={S(cursor)} text={`${feet(size[0])} × ${feet(size[1])}`} dark />
        </g>
      );
    }
    if (tracing) {
      const all = cursor ? [...tracing, cursor] : tracing;
      const last = tracing[tracing.length - 1];
      return (
        <g pointerEvents="none">
          {all.length > 1 && (
            <path d={ringPath(all, S, false)} fill="rgba(46,93,67,.1)" stroke="var(--accent)" strokeWidth={2} strokeDasharray="6 4" />
          )}
          {tracing.map((p, i) => {
            const [x, y] = S(p);
            return i === 0 ? (
              <circle key={i} cx={x} cy={y} r={8} fill="#fff" stroke="var(--accent)" strokeWidth={2} />
            ) : (
              <rect key={i} x={x - 5} y={y - 5} width={10} height={10} fill="#fff" stroke="var(--accent)" strokeWidth={2} />
            );
          })}
          {cursor && last && <Chip at={add2(S(cursor), [0, -22])} text={feet(dist(cursor, last))} />}
        </g>
      );
    }
    if (!shown || !open) return null;
    if (open.tab === 1) return <ShapeHandles pool={shown} S={S} ppm={ppm} corner={corner} turning={turning} />;
    if (open.tab === 3) {
      const f = (shown.features ?? []).find((g) => g.id === feature);
      return (
        <g pointerEvents="none">
          {f &&
            featureRings(shown, f).map((r, i) => (
              <path key={i} d={ringPath(r, S)} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeOpacity={0.85} />
            ))}
          {arm?.shape && cursor && <FeatureGhost pool={shown} arm={arm} at={cursor} S={S} />}
        </g>
      );
    }
    return null;
  }

  const hint = placing
    ? "Click the yard where the pool goes. Esc cancels."
    : tracing
      ? tracing.length < 3
        ? "Click each corner of the pool. Backspace takes the last one off, Esc cancels."
        : "Click the first corner (or press Enter) to close it."
      : !open
        ? null
        : arm?.shape
          ? "Click the inside of the wall where it goes. It lands on the nearest spot with room."
          : [
              "",
              "Drag the pool to move it, a corner to reshape it, the round handle to turn it.",
              shown?.floor?.profile === "flat" ? "One depth all over. Set it in the panel." : "Slide the two points to set where the drop starts and ends. Depths are in the panel.",
              (shown?.features ?? []).length
                ? "Click a feature on the plan, then drag it along the wall. It snaps to corners and wall middles."
                : "Pick a feature on the right, then its shape, then click the wall where it goes.",
              "Pick the pebble, tile and border. Done fills the pool.",
            ][open.tab];

  const name = pool ? `Pool ${pools.indexOf(pool) + 1}` : "";
  const slideBase = useRef<PoolRecipe | null>(null);
  const panel =
    pool && open && shown ? (
      <PoolPanel
        pool={shown}
        name={name}
        tab={open.tab}
        onTab={setTab}
        edit={(c) => edit(c)}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onClose={() => close(false)}
        onDone={() => close(true)}
        feature={feature}
        onFeature={setFeature}
        arm={arm}
        onArm={(a) => {
          setArm(a);
          if (a) setFeature(null);
        }}
        prices={prices}
      />
    ) : null;
  const cut =
    pool && open && shown ? (
      <PoolCut
        pool={shown}
        big={open.tab === 2}
        finish={open.tab === 4}
        picked={open.tab === 3 ? feature : null}
        onSlide={(end, t, done) => {
          if (!editable) return;
          const base = slideBase.current ?? pool;
          slideBase.current = done ? null : base;
          const next = slidDrop(base, end, t);
          if (done) {
            setLive(null);
            edit(() => next);
          } else setLive(next);
        }}
      />
    ) : null;

  return {
    open,
    openPool,
    input,
    art,
    over,
    panel,
    cut,
    hint,
    startPlacing: (shape: PoolShape) => {
      setTracing(null);
      setPlacing(shape);
      onSelect(null);
    },
    startTracing: () => {
      setPlacing(null);
      setTracing([]);
      onSelect(null);
    },
    /** A pool's name in the list: Pool 1, Pool 2… */
    nameOf: (id: string) => `Pool ${pools.findIndex((p) => p.id === id) + 1}`,
  };
}

const add2 = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];

/** The Shape tab's handles: a chip on each straight edge, a dot between
 *  corners, the corners themselves (square sharp, round curved), and the
 *  turning handle. */
function ShapeHandles({
  pool,
  S,
  ppm,
  corner,
  turning,
}: {
  pool: PoolRecipe;
  S: (p: XZ) => Pt;
  ppm: number;
  corner: string | null;
  turning: number | null;
}) {
  const v = pool.vertices;
  const n = v.length;
  const runs = runsOf(pool);
  const placement = PoolPlacement.make(pool);
  const bw = pool.finish?.borderWidth ?? 0.3;
  const t = turnHandle(pool);
  const [hx, hy] = S(t.at);
  const [sx, sy] = S(t.from);
  const deg = Math.round(((((pool.turn ?? 0) * 180) / Math.PI) % 360 + 360) % 360);
  return (
    <g pointerEvents="none">
      {placement &&
        v.map((q, i) => {
          const nx = v[(i + 1) % n];
          if (q.smooth || nx.smooth) return null;
          const a = vertexP(q);
          const b = vertexP(nx);
          const l = dist(a, b);
          if (l * ppm < 46) return null;
          const m: XZ = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          // Out from the water, past the coping.
          const inward = placement.wall.at(placement.wall.nearest(sub(m, placement.centre)).s).n;
          const at: XZ = [m[0] - inward[0] * (bw + 0.75), m[1] - inward[1] * (bw + 0.75)];
          return <Chip key={q.id} at={S(at)} text={feet(l)} />;
        })}
      {runs.map((r, i) => {
        if (!r || dist(r[0], r[r.length - 1]) * ppm < 34) return null;
        const [x, y] = S(middleOfEdge(pool, i));
        return <circle key={i} cx={x} cy={y} r={5} fill="var(--accent)" fillOpacity={0.5} stroke="#fff" strokeWidth={1.5} />;
      })}
      {v.map((q) => {
        const [x, y] = S(vertexP(q));
        const on = q.id === corner;
        const fill = on ? "var(--accent)" : "#fff";
        return q.smooth ? (
          <circle key={q.id} cx={x} cy={y} r={6.5} fill={fill} stroke="var(--accent)" strokeWidth={2} />
        ) : (
          <rect key={q.id} x={x - 6} y={y - 6} width={12} height={12} rx={1.5} fill={fill} stroke="var(--accent)" strokeWidth={2} />
        );
      })}
      <line x1={sx} y1={sy} x2={hx} y2={hy} stroke="var(--accent)" strokeWidth={1.5} strokeDasharray="3 3" />
      <circle cx={hx} cy={hy} r={12} fill="#fff" stroke="var(--accent)" strokeWidth={2} />
      <path d={`M${hx + 4.5} ${hy - 3}a5 5 0 1 0 .6 5`} fill="none" stroke="var(--accent)" strokeWidth={1.8} strokeLinecap="round" />
      <path d={`M${hx + 5.5} ${hy - 6.5}v4h-4`} fill="none" stroke="var(--accent)" strokeWidth={1.6} strokeLinecap="round" />
      {turning != null && <Chip at={[hx, hy - 26]} text={`${deg}°`} dark />}
    </g>
  );
}

/** Where a feature would land if the wall were clicked here. */
function FeatureGhost({ pool, arm, at, S }: { pool: PoolRecipe; arm: Arm; at: XZ; S: (p: XZ) => Pt }) {
  const placement = PoolPlacement.make(pool);
  if (!placement || !arm.shape) return null;
  const q = sub(at, placement.centre);
  const nr = placement.wall.nearest(q);
  const [x, y] = S(at);
  if (nr.distance > 1 && !placement.wall.contains(q)) return <Chip at={[x, y - 22]} text="Bring it to the wall" />;
  const set = placement.settle(newFeature(arm.kind, arm.shape, at), nr.s, pool.features ?? []);
  if (!set) return <Chip at={[x, y - 22]} text="No room there" />;
  return (
    <g>
      {featureRings(pool, set.f).map((r, i) => (
        <path key={i} d={ringPath(r, S)} fill="rgba(46,93,67,.24)" stroke="var(--accent)" strokeWidth={1.6} strokeDasharray="5 4" />
      ))}
      {set.landing.note && <Chip at={[x, y - 22]} text={set.landing.note} />}
    </g>
  );
}
