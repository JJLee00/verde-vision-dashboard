// Where things go on a pool's wall, and what shape that makes them: where a
// feature lands when it's dropped on a spot, how many steps fit, the treads
// and shelves to draw. Everything is in the pool's own frame (plan about its
// centre, heights about its level). Mirrors PoolPlacement.swift: the floor
// (PoolFloorShape), the placement and the hot tub (PoolSpa).

import {
  FOOT, INCH, WATER_Y, depthAtShare, feet, floorDeepest, floorShallowest, inches, isRound, rampOf, spotOf, spotP,
  type FeatureKind, type PoolEdge, type PoolFeature, type PoolFloor, type PoolRecipe, type Spillway, type Flow, SPILLWAY_WIDTHS,
} from "./design";
import { add, clamp, dist2, dot, len, mix, mul, signedArea, sub, thinned, type XZ } from "./geom";
import { rounded, shared } from "./plan-path";
import { centre as centreOf, extent, vertexP } from "./recipe";
import { PoolWall, type WallCorner, type WallSpot } from "./wall";

// ── The floor ──────────────────────────────────────────────────────────────

/** The floor, as a depth at every spot. */
export class PoolFloorShape {
  readonly floor: PoolFloor;
  private readonly axis: XZ;
  private readonly low: number;
  /** How far the floor runs, end to end along its fall. */
  readonly run: number;
  /** Share of the pool's length each break in the slope is eased over. */
  private readonly ease: number;

  private constructor(floor: PoolFloor, axis: XZ, low: number, run: number, ease: number) {
    this.floor = floor;
    this.axis = axis;
    this.low = low;
    this.run = run;
    this.ease = ease;
  }

  static flat(depth: number): PoolFloorShape {
    return new PoolFloorShape({ profile: "flat", shallow: depth, deep: depth, grade: "medium" }, [1, 0], 0, 1, 0);
  }

  static make(floor: PoolFloor, shallow: XZ, deep: XZ, wall: PoolWall): PoolFloorShape {
    const d = sub(deep, shallow);
    const l = len(d);
    const axis: XZ = l > 0.3 ? mul(d, 1 / l) : [1, 0];
    let lo = Number.MAX_VALUE;
    let hi = -lo;
    for (const p of wall.points) {
      const v = dot(p, axis);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    const run = Math.max(hi - lo, 0.1);
    return new PoolFloorShape(floor, axis, lo, run, Math.min(0.25 / run, 0.04));
  }

  /** Water depth. A plasterer rounds the breaks. */
  depth(p: XZ): number {
    if (this.floor.profile === "flat") return this.floor.shallow;
    const t = clamp((dot(p, this.axis) - this.low) / this.run, 0, 1);
    let sum = 0;
    for (let k = -2; k <= 2; k++) sum += depthAtShare(this.floor, clamp(t + (this.ease * k) / 2, 0, 1));
    return sum / 5;
  }

  y(p: XZ) {
    return WATER_Y - this.depth(p);
  }

  get deepest() {
    return floorDeepest(this.floor);
  }
  get shallowest() {
    return floorShallowest(this.floor);
  }
  /** Of the length of the pool, how much a foot of fall is spread over. */
  runPerDrop(): number | null {
    const drop = Math.abs(this.floor.deep - this.floor.shallow);
    if (this.floor.profile === "flat" || !(drop > 0.01)) return null;
    const [lo, hi] = rampOf(this.floor);
    const share = (hi - lo) * (this.floor.profile === "middle" ? 0.5 : 1);
    return (share * this.run) / drop;
  }
  get direction(): XZ {
    return this.axis;
  }
  get isFlat() {
    return this.floor.profile === "flat" || Math.abs(this.floor.deep - this.floor.shallow) < 0.01;
  }
}

// ── Where something stands ─────────────────────────────────────────────────

/** Where something stands, and which way is out from the wall. */
export type Frame = { p: XZ; t: XZ; n: XZ; s: number; edge: number | null; corner: WallCorner | null };
export const frameAt = (fr: { p: XZ; t: XZ; n: XZ }, u: number, v: number): XZ => add(add(fr.p, mul(fr.t, u)), mul(fr.n, v));
export const frameLocal = (fr: { p: XZ; t: XZ; n: XZ }, q: XZ): XZ => [dot(sub(q, fr.p), fr.t), dot(sub(q, fr.p), fr.n)];

/** Where something landed, and what to say about it. */
export type Landing = { s: number; corner: string | null; note: string };

/** One flat top: a tread, a shelf, a seat. */
export type PoolLayer = { outline: XZ[]; uncut: XZ[]; top: number };

/** What a feature takes up: wall, and floor. */
type Room = {
  f: PoolFeature;
  frame: Frame;
  span: { from: number; to: number };
  /** A circle round all of it. */
  middle: XZ;
  radius: number;
  has: (p: XZ) => boolean;
};
const isNear = (a: Room, b: Room) => dist2(a.middle, b.middle) < (a.radius + b.radius) * (a.radius + b.radius);

export const CORNER_NOSE = 0.5;
/** Touching isn't covering: set against a corner, a thing's side is exactly
 *  on the next wall, which stays free. Without it, whether that wall counted
 *  would come down to the last bit of a float, and the headset's 32-bit
 *  answer and this 64-bit one would differ. PoolPlacement.touch. */
const TOUCH = 0.002;
/** Corners out in the water, where edges are smooth. */
export const SMOOTH_CORNER = 0.2;
const TREAD = 12 * INCH;
const range = (lo: number, hi: number) => Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i);

export class PoolPlacement {
  readonly wall: PoolWall;
  readonly floor: PoolFloorShape;
  readonly centre: XZ;
  private readonly edge: PoolEdge;

  private constructor(wall: PoolWall, floor: PoolFloorShape, centre: XZ, edge: PoolEdge) {
    this.wall = wall;
    this.floor = floor;
    this.centre = centre;
    this.edge = edge;
  }

  static make(pool: PoolRecipe): PoolPlacement | null {
    const c = centreOf(pool);
    const wall = PoolWall.make(pool.vertices.map((v) => ({ id: v.id, p: sub(vertexP(v), c), smooth: !!v.smooth })));
    if (!wall) return null;
    let floor: PoolFloorShape;
    if (pool.floor) {
      const e = PoolPlacement.ends(pool, wall);
      floor = PoolFloorShape.make(pool.floor, e.shallow.p, e.deep.p, wall);
    } else {
      floor = PoolFloorShape.flat(pool.depthMeters);
    }
    return new PoolPlacement(wall, floor, c, pool.edge ?? "smooth");
  }

  /** The two ends the floor falls between. Left alone they're the pool's own. */
  static ends(pool: PoolRecipe, wall: PoolWall): { shallow: WallSpot; deep: WallSpot } {
    const c = centreOf(pool);
    const a = pool.turn ?? 0;
    const d: XZ = [Math.cos(a), Math.sin(a)];
    const ex = extent(pool);
    const m = sub(ex.middle, c);
    const end = (spot: { x: number; z: number } | null | undefined, side: number) =>
      wall.at(wall.nearest(spot ? sub(spotP(spot), c) : add(m, mul(d, ex.size[0] * side))).s);
    return { shallow: end(pool.floor?.shallowAt, -1), deep: end(pool.floor?.deepAt, 1) };
  }

  /** Where a new one starts out by itself: steps and shelves at the shallow
   *  end, seats at the deep one, a hot tub most of the way along. */
  static start(kind: FeatureKind, pool: PoolRecipe, wall: PoolWall): WallSpot {
    const e = PoolPlacement.ends(pool, wall);
    switch (kind) {
      case "steps":
      case "baja":
        return e.shallow;
      case "bench":
        return e.deep;
      case "spa": {
        // Ends straight across from each other are as far apart either way
        // round; then it's forward, not whichever way a float falls.
        const g = wall.gap(e.shallow.s, e.deep.s);
        const way = Math.abs(Math.abs(g) - wall.length / 2) < 0.001 ? Math.abs(g) : g;
        return wall.at(e.shallow.s + way * 0.62);
      }
    }
  }

  frame(f: PoolFeature): Frame {
    const c = this.wall.corner(f.corner);
    if (c) return { p: c.p, t: c.t, n: c.n, s: c.s, edge: null, corner: c };
    const q = this.wall.at(this.wall.nearest(sub(spotP(f.at), this.centre)).s);
    return { p: q.p, t: q.t, n: q.n, s: q.s, edge: q.edge, corner: null };
  }

  /** How its edges are finished. */
  edgeOf(f: PoolFeature): PoolEdge {
    return f.edge ?? this.edge;
  }

  private set(f: PoolFeature, landing: Landing): PoolFeature {
    return { ...f, corner: landing.corner, at: spotOf(add(this.wall.at(landing.s).p, this.centre)) };
  }

  /** Half the straight wall it takes up, for standing it against a corner. */
  private half(f: PoolFeature): number {
    if (f.kind === "spa") return f.length / 2 + SPA_BORDER;
    if (f.kind === "baja" && f.shape === "whole") return 300;
    if (f.kind === "steps" && f.shape === "rounded") return this.stepsRadius(f);
    return f.length / 2;
  }

  /** A round flight's outer edge: wide enough for its treads to fit inside each other. */
  stepsRadius(f: PoolFeature): number {
    return Math.max(f.length / 2, 0.3 + Math.max(this.stepCount(f) - 1, 0) * f.reach);
  }

  // ── Steps ────────────────────────────────────────────────────

  /** How many, and how high each is. Both follow from the depth where the
   *  flight comes down, which the count moves. */
  steps(f: PoolFeature): { count: number; rise: number; depth: number } {
    const fr = this.frame(f);
    let depth = this.floor.shallowest;
    let n = 1;
    for (let k = 0; k < 3; k++) {
      const far =
        f.shape === "rounded"
          ? Math.max(f.length / 2, 0.3 + (n - 1) * f.reach)
          : n * f.reach + (fr.corner && f.shape === "straight" ? CORNER_NOSE : 0);
      depth = this.floor.depth(frameAt(fr, 0, far + 0.1));
      n = clamp(Math.round(depth / Math.max(f.rise, 0.1)) - 1, 1, 9);
    }
    return { count: n, rise: depth / (n + 1), depth };
  }

  private stepCount(f: PoolFeature) {
    return f.kind === "steps" ? this.steps(f).count : 0;
  }

  /** The rise that gives this many steps. */
  riseFor(count: number, f: PoolFeature) {
    return this.steps(f).depth / (clamp(count, 1, 9) + 1);
  }

  // ── Shape ────────────────────────────────────────────────────

  private ring(fr: Frame, r: number): XZ[] {
    return Array.from({ length: 64 }, (_, i) => {
      const a = (i / 64) * 2 * Math.PI;
      return frameAt(fr, r * Math.cos(a), r * Math.sin(a));
    });
  }

  private rect(fr: Frame, h: number, v: number): XZ[] {
    return [frameAt(fr, -h, -2), frameAt(fr, h, -2), frameAt(fr, h, v), frameAt(fr, -h, v)];
  }

  /** The band along the wall between two places, out to `v`. */
  private band(a: number, bIn: number, v: number): XZ[] {
    const out: XZ[] = [];
    const inner: XZ[] = [];
    const b = Math.min(bIn, a + this.wall.length - 0.3);
    for (const { spot: q, corner: c } of this.wall.walk(a, b)) {
      if (c) {
        out.push(sub(c.p, mul(c.n, 0.3)));
        // Round a corner that juts in, the edge stays its distance off the
        // whole way.
        if (c.convex) {
          inner.push(add(c.p, mul(c.n, v * c.miter)));
        } else {
          const ea = this.wall.at(c.s - 0.02).n;
          const eb = this.wall.at(c.s + 0.02).n;
          for (let k = 0; k <= 6; k++) {
            const m = mix(ea, eb, k / 6);
            const l = len(m);
            if (l > 1e-3) inner.push(add(c.p, mul(m, v / l)));
          }
        }
      } else {
        out.push(sub(q.p, mul(q.n, 0.3)));
        inner.push(add(q.p, mul(q.n, v)));
      }
    }
    // On a tight bend, or across a narrow pool, the far side of the band
    // folds over itself: keep only what is really `v` from the wall.
    const kept = inner.filter((p) => this.wall.contains(p) && this.wall.nearest(p).distance > v - 0.025);
    return [...out, ...kept.reverse()];
  }

  /** Each flat top, from the bottom up, before the wall cuts them off. */
  private tops(f: PoolFeature): { outline: XZ[]; top: number }[] {
    const fr = this.frame(f);
    const water = WATER_Y;
    switch (f.kind) {
      case "steps": {
        const { count: n, rise: h } = this.steps(f);
        const r = Math.max(f.length / 2, 0.3 + (n - 1) * f.reach);
        return range(1, n).reverse().map((i) => {
          const v = i * f.reach;
          let outline: XZ[];
          if (f.shape === "rounded") outline = this.ring(fr, r - (n - i) * f.reach);
          else if (f.shape === "wall") outline = this.band(fr.s - f.length / 2, fr.s + f.length / 2, v);
          else outline = fr.corner ? this.rect(fr, 20, CORNER_NOSE + v) : this.rect(fr, f.length / 2, v);
          return { outline, top: water - h * i };
        });
      }
      case "baja": {
        const far = f.shape === "rounded" ? f.length / 2 : f.reach;
        const foot = this.floor.depth(frameAt(fr, 0, far + f.stepsDown * TREAD + 0.1));
        const h = Math.max(foot - f.under, 0.05) / (f.stepsDown + 1);
        return range(0, f.stepsDown).reverse().map((i) => {
          const v = far + i * TREAD;
          const outline = f.shape === "rounded" ? this.ring(fr, v) : this.rect(fr, f.shape === "whole" ? 60 : f.length / 2, v);
          return { outline, top: water - f.under - h * i };
        });
      }
      case "bench": {
        const outline = f.shape === "rounded" ? this.ring(fr, f.length / 2) : this.band(fr.s - f.length / 2, fr.s + f.length / 2, f.reach);
        return [{ outline, top: water - f.under }];
      }
      case "spa":
        return [];
    }
  }

  /** Each flat top, from the bottom up, cut to the pool (the wall's line). */
  layers(f: PoolFeature): PoolLayer[] {
    const fr = this.frame(f);
    const smooth = this.edgeOf(f) === "smooth";
    const out: PoolLayer[] = [];
    for (const top of this.tops(f)) {
      const uncut = smooth ? rounded(thinned(top.outline, 0.001), SMOOTH_CORNER) : top.outline;
      if (uncut.length < 3) continue;
      const cut = shared(this.wall.points, uncut, frameAt(fr, 0, 0.08));
      if (!cut) continue;
      // Wound the way outlines are, so out is on the same side.
      out.push({ outline: signedArea(cut) < 0 ? [...cut].reverse() : cut, uncut, top: top.top });
    }
    return out;
  }

  // ── Room on the wall ─────────────────────────────────────────

  /** Whether a spot on the wall is taken by it. */
  private covers(f: PoolFeature): (p: XZ) => boolean {
    if (f.kind === "spa") {
      const spa = new PoolSpa(f, this.frame(f));
      const q = spa.half + SPA_BORDER - TOUCH;
      return (p) => {
        const l = spa.local(p);
        return spa.isRound ? len(l) < q : Math.abs(l[0]) < q && Math.abs(l[1]) < q;
      };
    }
    const fr = this.frame(f);
    if (isRound(f)) {
      const r = f.kind === "steps" ? this.stepsRadius(f) : f.kind === "baja" ? f.length / 2 + f.stepsDown * TREAD : f.length / 2;
      return (p) => len(frameLocal(fr, p)) < r - TOUCH;
    }
    let h: number;
    let v: number;
    if (f.kind === "baja") {
      h = f.shape === "whole" ? 60 : f.length / 2;
      v = f.reach + f.stepsDown * TREAD;
    } else {
      h = fr.corner ? 20 : f.length / 2;
      v = (f.kind === "steps" ? this.stepCount(f) : 1) * f.reach + (fr.corner ? CORNER_NOSE : 0);
    }
    return (p) => {
      const l = frameLocal(fr, p);
      return Math.abs(l[0]) < h - TOUCH && l[1] > -2 && l[1] < v;
    };
  }

  /** Whether a spot on the wall has something standing against it. */
  taken(features: PoolFeature[]): (p: XZ) => boolean {
    const all = features.map((f) => this.covers(f));
    return (p) => all.some((has) => has(p));
  }

  /** The run of wall it takes up. */
  span(f: PoolFeature): { from: number; to: number } {
    const s = this.frame(f).s;
    if (f.shape === "wall") return { from: s - f.length / 2, to: s + f.length / 2 };
    const has = this.covers(f);
    const step = 0.06;
    const reach = (way: number) => {
      let d = 0;
      let part = step / 2;
      while (d < this.wall.length / 2 && has(this.wall.at(s + way * (d + step)).p)) d += step;
      // To a couple of millimetres.
      while (part > 0.002) {
        if (has(this.wall.at(s + way * (d + part)).p)) d += part;
        part /= 2;
      }
      // What touching left out, back now it's decided where to stop.
      return d > 0 ? d + TOUCH : d;
    };
    return { from: s - reach(-1), to: s + reach(1) };
  }

  private clashSpans(a: { from: number; to: number }, b: { from: number; to: number }): boolean {
    const d = this.wall.wrapped(b.from - a.from);
    return d < a.to - a.from - 0.015 || d + (b.to - b.from) > this.wall.length + 0.015;
  }

  /** How far out from the wall it comes. */
  private extentOf(f: PoolFeature, fr: Frame): number {
    switch (f.kind) {
      case "steps":
        return f.shape === "rounded" ? this.stepsRadius(f) : this.stepCount(f) * f.reach + (fr.corner ? CORNER_NOSE : 0);
      case "baja":
        return (f.shape === "rounded" ? f.length / 2 : f.reach) + f.stepsDown * TREAD;
      case "bench":
        return f.shape === "rounded" ? f.length / 2 : f.reach;
      case "spa":
        return f.length / 2 + SPA_BORDER;
    }
  }

  /** Into a corner, or a whole end, it's as wide as the pool is there. */
  private isWide(f: PoolFeature, fr: Frame): boolean {
    return f.kind === "baja" ? f.shape === "whole" : f.kind !== "spa" && f.shape !== "wall" && !isRound(f) && !!fr.corner;
  }

  private room(f: PoolFeature): Room {
    const fr = this.frame(f);
    const far = this.extentOf(f, fr);
    const made: Room = { f, frame: fr, span: this.span(f), middle: fr.p, radius: far, has: this.covers(f) };
    if (f.kind === "spa") {
      const spa = new PoolSpa(f, fr);
      made.middle = spa.middle;
      made.radius = spa.isRound ? far : far * 1.415;
    } else if (f.shape === "wall") {
      const half = f.length / 2;
      const r = half + far;
      made.radius = r;
      // A band is however far it comes off the wall, wherever that turns.
      made.has = (p) => {
        if (!(dist2(p, fr.p) < r * r)) return false;
        const near = this.wall.nearest(p);
        return near.distance < far && Math.abs(this.wall.gap(fr.s, near.s)) < half;
      };
    } else if (!isRound(f)) {
      made.middle = frameAt(fr, 0, far / 2);
      made.radius = len([this.isWide(f, fr) ? 8 : f.length / 2, far / 2]);
    }
    return made;
  }

  /** Places all over where it stands, a little short of its edges. */
  private spots(r: Room): XZ[] {
    const f = r.f;
    const fr = r.frame;
    const far = this.extentOf(f, fr);
    const pace = 0.3;
    const short = 0.03;
    const paces = (a: number, b: number) => {
      const n = Math.max(1, Math.ceil((b - a) / pace));
      return range(0, n).map((k) => a + ((b - a) * k) / n);
    };
    const rings = (at: (u: number, v: number) => XZ) =>
      [0.35, 0.7, 1].flatMap((share) => {
        const q = (far - short) * share;
        return Array.from({ length: 16 }, (_, i) => {
          const a = (i / 16) * 2 * Math.PI;
          return at(q * Math.cos(a), q * Math.sin(a));
        });
      });
    if (f.kind === "spa") {
      const spa = new PoolSpa(f, fr);
      const q = far - short;
      return spa.isRound ? rings((u, v) => spa.at(u, v)) : paces(-q, q).flatMap((u) => paces(-q, q).map((v) => spa.at(u, v)));
    }
    if (isRound(f)) return rings((u, v) => frameAt(fr, u, v));
    if (f.shape === "wall") {
      const half = f.length / 2 - short;
      return paces(fr.s - half, fr.s + half).flatMap((s) => {
        const q = this.wall.at(s);
        return paces(short, far - short).map((d) => add(q.p, mul(q.n, d)));
      });
    }
    const half = this.isWide(f, fr) ? 8 : f.length / 2 - short;
    return paces(short, far - short).flatMap((v) => paces(-half, half).map((u) => frameAt(fr, u, v)));
  }

  private clashRooms(a: Room, b: Room): boolean {
    if (this.clashSpans(a.span, b.span)) return true;
    if (!isNear(a, b)) return false;
    const meets = (x: Room, y: Room) =>
      this.spots(x).some((p) => y.has(p) && (x.f.kind === "spa" || y.f.kind === "spa" || this.wall.contains(p)));
    return meets(a, b) || meets(b, a);
  }

  /** Whatever is already standing where this would. */
  blocker(f: PoolFeature, others: PoolFeature[]): PoolFeature | null {
    if (!others.some((o) => o.id !== f.id)) return null;
    const mine = this.room(f);
    return others.find((o) => o.id !== f.id && this.clashRooms(mine, this.room(o))) ?? null;
  }

  // ── Landing ──────────────────────────────────────────────────

  /** Where it lands when someone looks at this place on the wall. */
  snap(f: PoolFeature, rawIn: number, intoCorners = true): Landing {
    const raw = this.wall.wrapped(rawIn);
    if (intoCorners && (f.kind === "steps" || f.kind === "bench")) {
      for (const c of this.wall.corners) {
        if (!(c.convex && Math.abs(this.wall.gap(raw, c.s)) < (f.kind === "steps" ? 2.4 : 1.8) * FOOT)) continue;
        // A band runs round it, so it's only centred there; the rest turn to
        // face out of it.
        return f.shape === "wall"
          ? { s: c.s, corner: null, note: "Wraps the corner" }
          : { s: c.s, corner: c.id, note: "Snapped to the corner" };
      }
    }
    const e = this.wall.at(raw).edge;
    if (!this.wall.straight[e]) return { s: raw, corner: null, note: "Follows the curve" };
    const a = this.wall.edgeStart[e];
    const length = this.wall.edgeLength[e];
    const mid = a + length / 2;
    const half = this.half(f);
    if (f.kind === "baja" && f.shape === "whole") return { s: mid, corner: null, note: "Whole end" };
    let s = raw;
    let note = "";
    if (f.shape !== "wall") {
      const lo = this.wall.cornerAtVertex(e) ? a + half : a;
      const hi = this.wall.cornerAtVertex((e + 1) % this.wall.vertices.length) ? a + length - half : a + length;
      if (!(lo < hi)) return { s: mid, corner: null, note: "Fills the wall" };
      s = raw < lo + 0.8 * FOOT ? lo : raw > hi - 0.8 * FOOT ? hi : raw;
      if (s !== raw) note = "Against the corner";
    }
    if (!note && Math.abs(s - mid) < 0.9 * FOOT) {
      s = mid;
      note = "Centered on the wall";
    }
    return { s, corner: null, note };
  }

  /** The nearest place along the wall it fits. null when there isn't one. */
  settle(f: PoolFeature, raw: number, others: PoolFeature[]): { f: PoolFeature; landing: Landing } | null {
    const rooms = others.filter((o) => o.id !== f.id).map((o) => this.room(o));
    for (let d = 0; d < this.wall.length / 2; d += 0.12) {
      for (const side of d > 0 ? [1, -1] : [1]) {
        let landing = this.snap(f, raw + d * side);
        let g = this.set(f, landing);
        // A round flight's size follows the depth it's now over.
        if (this.half(g) !== this.half(f)) {
          landing = this.snap(g, raw + d * side);
          g = this.set(g, landing);
        }
        if (!rooms.length) return { f: g, landing };
        const mine = this.room(g);
        if (!rooms.some((r) => this.clashRooms(mine, r))) return { f: g, landing };
      }
    }
    return null;
  }

  /** After a change of size: the same place, or against whatever it now
   *  reaches. A wall it no longer fits on is the caller's to refuse. */
  resettled(f: PoolFeature): PoolFeature {
    if (f.corner) return f;
    // Growing near a corner doesn't turn it into a corner piece.
    return this.set(f, this.snap(f, this.frame(f).s, false));
  }

  // ── Saying it ────────────────────────────────────────────────

  place(f: PoolFeature): string {
    const fr = this.frame(f);
    if (fr.corner) return "In the corner";
    if (f.shape === "wall" && this.wall.corners.some((c) => c.convex && Math.abs(this.wall.gap(fr.s, c.s)) < 0.04)) return "Wraps the corner";
    const e = fr.edge;
    if (e == null || !this.wall.straight[e]) return "Follows the curve";
    if (f.kind === "baja" && f.shape === "whole") return "Whole end";
    if (Math.abs(fr.s - this.wall.edgeStart[e] - this.wall.edgeLength[e] / 2) < 0.02) return "Centered on the wall";
    const g = this.gaps(f);
    if (!g) return "";
    const near = Math.min(g.before.length, g.after.length);
    return near < 0.04 ? "Against the corner" : feet(near) + " from the corner";
  }

  /** The bare wall either side of it on a straight wall, and the middle of each. */
  gaps(f: PoolFeature): { before: { length: number; mid: XZ }; after: { length: number; mid: XZ } } | null {
    const fr = this.frame(f);
    const e = fr.edge;
    if (fr.corner || e == null || !this.wall.straight[e] || (f.kind === "baja" && f.shape === "whole")) return null;
    const a = this.wall.edgeStart[e];
    const b = a + this.wall.edgeLength[e];
    const sp = this.span(f);
    const left = Math.max(a, fr.s - this.wall.wrapped(fr.s - sp.from));
    const right = Math.min(b, fr.s + this.wall.wrapped(sp.to - fr.s));
    const gap = (x: number, y: number) => ({ length: Math.max(0, y - x), mid: this.wall.at((x + y) / 2).p });
    return { before: gap(a, left), after: gap(right, b) };
  }

  summary(f: PoolFeature): string {
    switch (f.kind) {
      case "steps": {
        const { count: n, rise: h } = this.steps(f);
        return `${n} ${n === 1 ? "step" : "steps"}, ${inches(h)} each`;
      }
      case "baja":
        return (
          inches(f.under) + " of water, " +
          (f.shape === "whole" ? "whole end" : f.shape === "rounded" ? feet(f.length) + " across" : feet(f.length) + " long")
        );
      case "bench":
        return feet(f.length) + (f.shape === "rounded" ? " across, " : " long, ") + inches(f.under) + " under water";
      case "spa":
        return feet(f.length) + (f.shape === "rounded" ? " round, " : " square, ") + (f.raised > 0.01 ? "raised " + inches(f.raised) : "flush");
    }
  }
}

// ── Hot tub ────────────────────────────────────────────────────────────────

/** Stone round a hot tub's rim, which is also how thick its wall is. */
export const SPA_BORDER = 0.28;
export const SPA_DEPTH = 3.1 * FOOT;

/** A hot tub's own plan: a small pool of its own, standing in, on or beside
 *  the big one's wall. */
export class PoolSpa {
  readonly middle: XZ;
  readonly t: XZ;
  readonly n: XZ;
  /** Half its size, inside. */
  readonly half: number;
  readonly isRound: boolean;
  readonly raised: number;
  readonly spills: boolean;
  readonly spillway: Spillway;
  readonly spillWidth: number;
  readonly flow: Flow;

  constructor(f: PoolFeature, fr: { p: XZ; t: XZ; n: XZ }) {
    this.half = f.length / 2;
    const out = f.sits === "outside" ? -0.55 * this.half : f.sits === "inside" ? 0.62 * this.half : 0;
    this.middle = frameAt(fr, 0, out);
    this.t = fr.t;
    this.n = fr.n;
    this.isRound = f.shape !== "square";
    this.raised = f.raised;
    this.spills = f.spills;
    this.spillway = f.spillway ?? "sheet";
    const w = SPILLWAY_WIDTHS[this.spillway];
    this.spillWidth = clamp(f.spillWidth ?? w.width, w.range[0], w.range[1]);
    this.flow = f.flow ?? "full";
  }

  /** Whether any water goes over: it has to stand above the pool to. */
  get spillsOver() {
    return this.spills && this.raised > 0.1;
  }

  local(q: XZ): XZ {
    return [dot(sub(q, this.middle), this.t), dot(sub(q, this.middle), this.n)];
  }
  at(u: number, v: number): XZ {
    return add(add(this.middle, mul(this.t, u)), mul(this.n, v));
  }

  /** The line `out` from the inside of its wall. */
  ring(out: number): XZ[] {
    const q = this.half + out;
    if (this.isRound) {
      return Array.from({ length: 64 }, (_, i) => {
        const a = (i / 64) * 2 * Math.PI;
        return this.at(q * Math.cos(a), q * Math.sin(a));
      });
    }
    return [this.at(-q, -q), this.at(q, -q), this.at(q, q), this.at(-q, q)];
  }
}

