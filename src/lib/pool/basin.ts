// A pool as the 3D view builds it: the hole in the ground and everything in
// it — walls with their tile band, the floor falling as the recipe says,
// each step, bench and shelf, hot tubs standing in, on or beside the wall,
// the coping round the top and the water. The same shapes the headset
// builds (PoolMesh, PoolFeatureMesh), drawn the viewer's way: flat colours,
// lit once, with material coordinates on the coping.
//
// Local metres, ground at 0 (the pool is level with the yard), colours as
// straight-alpha bytes. A triangle any part of which is under the ground
// can only be seen down through the hole, so it's kept apart (`under`) for
// the renderer to clip to `holes` and `rooms`; what stands above the ground
// (`over`) is drawn as it is.

import { WATER_Y, copingEdge, stoneOf, newFinish, type PoolRecipe } from "./design";
import { building } from "./build";
import { PoolFloorShape, PoolSpa, SPA_BORDER, SPA_DEPTH } from "./placement";
import { add, contains, dot, len, mul, sub, type XZ } from "./geom";
import { centre } from "./recipe";
import { copingColor, PEBBLES, SHELL, TILES, mixHex, waterColours } from "./swatches";
import { earcut } from "@/lib/viewer/gl/geom";

export type Rgba = [number, number, number, number];

/** What a vertex is made of, for a renderer that does its own light. */
export const MADE = { plaster: 0, tile: 1, stone: 2, water: 3 } as const;
/** A colour that remembers what it's the colour of, before it was lit. */
type Tone = Rgba & { made?: number; plain?: Rgba };

export type Basin = {
  /** x, y, z a vertex. */
  pos: number[];
  stoneID?: string;
  // Vertex number -> distance along the rim and across the coping in metres.
  stoneUV?: Record<number, XZ>;
  /** r, g, b, a a vertex. */
  col: number[];
  /** The same without the light: r, g, b a vertex, and what it's made of
   *  (MADE). The lit 3D view (viewer/light) lights it itself. */
  raw: number[];
  /** Triangles, three indices each: seen only down the hole; standing
   *  above the ground; the pool's water (only where no hot tub stands);
   *  a spillway's water under the ground (anywhere down the pool's hole);
   *  and a hot tub's water, under the ground or over it. */
  under: number[];
  over: number[];
  water: number[];
  spill: number[];
  tubUnder: number[];
  tubOver: number[];
  /** The holes in the ground, at ground level: the pool's wall. */
  holes: XZ[][];
  /** Each hot tub's footprint, convex: the ground it takes is open too. */
  rooms: XZ[][];
  /** Lines to ink: the top of the wall and the coping's outer edge (open
   *  runs where a hot tub's stone covers them), a hot tub's stone. A
   *  strong line is an edge you'd stub a toe on; the rest are lighter. */
  lines: { pts: XZ[]; y: number; closed: boolean; strong: boolean }[];
};

/* ── Heights, as the headset has them (PoolMesh) ─────────────────── */

const COPING_TOP = 0.012;
const TILE_TOP = -0.03;
const TILE_BOTTOM = -0.1904;
/** A hot tub's seat: how far under its water, and how far it reaches in. */
const SEAT_UNDER = 1.6 * 0.3048;
const SEAT_REACH = 1.5 * 0.3048;
/** Wall segments no longer than this, so their foot follows the floor. */
const SEG = 0.3;

/* ── Light ───────────────────────────────────────────────────────── */

/** The sun, from over one shoulder: a flat top is lit full, a wall by how
 *  much it faces it. */
const SUN: XZ = (() => {
  const s: XZ = [-0.55, -0.83];
  const l = len(s);
  return [s[0] / l, s[1] / l];
})();
const facing = (n: XZ) => 0.74 + 0.22 * dot(n, SUN);

const hex = (h: string): Rgba => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const lit = (c: Tone, k: number): Rgba => {
  const out: Tone = [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), c[3]];
  out.made = c.made;
  out.plain = c.plain ?? c;
  return out;
};
const madeOf = (c: Rgba, made: number): Rgba => Object.assign(c, { made });

/** The pool's surfaces, by how deep: the water's colour over its pebble
 *  when it's done, the bare shell while it's being built. */
function palette(pool: PoolRecipe, dry: boolean) {
  const done = !dry && pool.reached == null;
  const fin = pool.finish ?? newFinish();
  const water = waterColours(pool);
  const pebble = PEBBLES[fin.pebble][1];
  const shallow = dry ? mixHex(pebble, "#ffffff", .4) : done ? water.shallow : SHELL[0];
  const deep = dry ? mixHex(pebble, "#ffffff", .16) : done ? water.deep : SHELL[1];
  const plaster = (y: number) => hex(mixHex(shallow, deep, Math.min(Math.max((WATER_Y - y) / 2.4, 0), 1)));
  const tile = madeOf(hex(TILES[fin.tile][1]), MADE.tile);
  return {
    done,
    finished: done || dry,
    tiledSteps: fin.tiledSteps,
    plaster,
    /** The band under the coping: tile when it's done, plaster before. */
    band: (y: number) => (!done && !dry ? plaster(y) : y > TILE_TOP ? lit(tile, 0.78) : tile),
    tile,
    stone: madeOf(hex(copingColor(pool)), MADE.stone),
    /** The water's face: the deep water's colour, seen through. */
    water: madeOf([...hex(water.deep).slice(0, 3), 100] as Rgba, MADE.water),
    /** Falling water: white where it's thick. */
    spill: hex(mixHex(water.shallow, "#ffffff", 0.45)).slice(0, 3) as [number, number, number],
  };
}

/** The basin of one pool, in local metres; null when there's nothing to
 *  build (the outline doesn't make a pool). */
export function basinOf(pool: PoolRecipe, dry = false): Basin | null {
  const b = building(pool);
  if (!b) return null;
  const o = b.outline;
  const c = centre(pool);
  const floor = b.placement?.floor ?? PoolFloorShape.flat(pool.depthMeters);
  const pal = palette(pool, dry);
  const inPool = insideOf(o.points.map((q) => q.p));

  const out: Basin = { pos: [], col: [], raw: [], under: [], over: [], water: [], spill: [], tubUnder: [], tubOver: [], holes: [], rooms: [], lines: [] };
  /** A vertex at a spot in the pool's frame. */
  const vert = (p: XZ, y: number, col: Rgba) => {
    const q = add(p, c);
    out.pos.push(q[0], y, q[1]);
    out.col.push(Math.round(col[0]), Math.round(col[1]), Math.round(col[2]), col[3]);
    const { plain = col, made = MADE.plaster } = col as Tone;
    out.raw.push(plain[0], plain[1], plain[2], made);
    return out.pos.length / 3 - 1;
  };
  const yOf = (i: number) => out.pos[i * 3 + 1];
  const tri = (a: number, b2: number, d: number, water: "pool" | "spill" | "tub" | null = null) => {
    const below = Math.min(yOf(a), yOf(b2), yOf(d)) < -0.001;
    (water === "pool" ? out.water : water === "spill" ? out.spill : water === "tub" ? (below ? out.tubUnder : out.tubOver) : below ? out.under : out.over).push(a, b2, d);
  };
  /** A sheet of rows, every row as long: quads between neighbours. */
  const sheet = (rows: number[][], closed = false) => {
    for (let r = 0; r + 1 < rows.length; r++) {
      const n = rows[r].length;
      for (let i = 0; i + 1 < n + (closed ? 1 : 0); i++) {
        const j = (i + 1) % n;
        tri(rows[r][i], rows[r][j], rows[r + 1][j]);
        tri(rows[r][i], rows[r + 1][j], rows[r + 1][i]);
      }
    }
  };

  // ── Hot tubs: where they stand, and the room the pool makes for them ──
  const spas = b.placement
    ? b.features.filter((f) => f.kind === "spa").map((f) => new PoolSpa(f, b.placement!.frame(f)))
    : [];
  const faceOf = (s: PoolSpa) => (s.raised > 0.02 ? SPA_BORDER - 0.03 : SPA_BORDER - 0.012);
  /** The pool's own wall stops short of a tub; its coping goes round one
   *  that stands up, and under one that's flush. */
  const roomOf = spas.map((s) => s.ring(faceOf(s) - 0.06));
  const spaStones = spas.map((s) => s.ring(s.raised > 0.02 ? faceOf(s) : SPA_BORDER));
  const inAny = (rings: XZ[][], p: XZ) => rings.some((r) => contains(r, p));

  // ── The wall, its tile band, and the floor ──
  const wall: { p: XZ }[] = [];
  const pts = o.points;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const q = pts[(i + 1) % pts.length];
    const l = len(sub(q.p, a.p));
    const k = Math.max(1, Math.ceil(l / SEG));
    for (let j = 0; j < k; j++) wall.push({ p: add(a.p, mul(sub(q.p, a.p), j / k)) });
  }
  out.holes.push(wall.map((w) => add(w.p, c)));
  for (let i = 0; i < wall.length; i++) {
    const a = wall[i];
    const q = wall[(i + 1) % wall.length];
    const mid = mul(add(a.p, q.p), 0.5);
    if (inAny(roomOf, mid)) continue;
    const n = edgeNormal(a.p, q.p);
    const k = facing([-n[0], -n[1]]);
    const rows = (p: XZ) => {
      const foot = Math.min(floor.y(p), TILE_BOTTOM - 0.02);
      const ys = [0, TILE_TOP, TILE_BOTTOM, ...[0.25, 0.5, 0.75, 1].map((t) => TILE_BOTTOM + (foot - TILE_BOTTOM) * t)];
      return ys.map((y) => vert(p, y, lit(y >= TILE_BOTTOM - 1e-4 ? pal.band(y) : pal.plaster(y), k)));
    };
    const ra = rows(a.p);
    const rq = rows(q.p);
    // The tile band is its own colour top to bottom: its rows don't blend
    // into the plaster's.
    const bandFoot = (p: XZ) => vert(p, TILE_BOTTOM, lit(pal.plaster(TILE_BOTTOM), k));
    const fa = bandFoot(a.p);
    const fq = bandFoot(q.p);
    const col = (r: number[], foot: number) => [r[0], r[1], r[2], foot, r[3], r[4], r[5], r[6]];
    const A = col(ra, fa);
    const Q = col(rq, fq);
    for (const r of [0, 1, 3, 4, 5, 6]) {
      tri(A[r], Q[r], Q[r + 1]);
      tri(A[r], Q[r + 1], A[r + 1]);
    }
  }

  // The floor: a grid down to the foot of the wall. A cell over the edge
  // is hidden behind the wall it runs under; one far out is left out.
  const xs = wall.map((w) => w.p[0]);
  const zs = wall.map((w) => w.p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const cell = Math.max(0.2, Math.sqrt(((x1 - x0) * (z1 - z0)) / 2500));
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell));
  const nz = Math.max(1, Math.ceil((z1 - z0) / cell));
  const at = (i: number, j: number): XZ => [x0 + i * cell, z0 + j * cell];
  const reach = new Map<number, number>();
  const inside = (i: number, j: number) => {
    const key = j * (nx + 1) + i;
    let v = reach.get(key);
    if (v === undefined) {
      const [x, z] = at(i, j);
      reach.set(key, (v = inPool(x, z)));
    }
    return v;
  };
  const floorIds = new Map<number, number>();
  const waterIds = new Map<number, number>();
  const corner = (ids: Map<number, number>, i: number, j: number, y: (p: XZ) => number, col: (p: XZ, y: number) => Rgba) => {
    const key = j * (nx + 1) + i;
    let v = ids.get(key);
    if (v === undefined) {
      const p = at(i, j);
      const h = y(p);
      ids.set(key, (v = vert(p, h, col(p, h))));
    }
    return v;
  };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const cs: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      if (!cs.some(([a, b2]) => inside(a, b2) > -cell * 0.75)) continue;
      const f = cs.map(([a, b2]) => corner(floorIds, a, b2, (p) => floor.y(p), (_, y) => pal.plaster(y)));
      tri(f[0], f[1], f[2]);
      tri(f[0], f[2], f[3]);
      // The water, where it's done. The renderer keeps it out of a hot
      // tub's room.
      if (pal.done) {
        const w = cs.map(([a, b2]) => corner(waterIds, a, b2, () => WATER_Y, () => pal.water));
        tri(w[0], w[1], w[2], "pool");
        tri(w[0], w[2], w[3], "pool");
      }
    }
  }

  // ── Steps, benches, shelves: each top, and its face down to the floor ──
  if (b.placement) {
    for (const f of b.features) {
      if (f.kind === "spa") continue;
      for (const layer of b.placement.layers(f)) {
        const ring = layer.outline;
        const top = ring.map((p) => vert(p, layer.top, lit(pal.plaster(layer.top), 1.04)));
        for (let t = 0, ix = earcut(ring); t < ix.length; t += 3) tri(top[ix[t]], top[ix[t + 1]], top[ix[t + 2]]);
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i];
          const q = ring[(i + 1) % ring.length];
          // Along the wall, its face is the wall's.
          if (inPool((a[0] + q[0]) / 2, (a[1] + q[1]) / 2) < 0.03) continue;
          const k = facing(edgeNormal(a, q));
          const trim = pal.finished && pal.tiledSteps;
          const ys = (p: XZ) => [layer.top, layer.top - 0.05, Math.min(floor.y(p), layer.top - 0.06)];
          const face = (p: XZ) => ys(p).map((y, r) => vert(p, y, lit(trim && r === 0 ? pal.tile : pal.plaster(y), k)));
          const fa = face(a);
          const fq = face(q);
          // The trim's foot is the plaster's top, in its own colour.
          const ta = trim ? vert(a, layer.top - 0.05, lit(pal.tile, k)) : fa[1];
          const tq = trim ? vert(q, layer.top - 0.05, lit(pal.tile, k)) : fq[1];
          tri(fa[0], fq[0], tq);
          tri(fa[0], tq, ta);
          tri(fa[1], fq[1], fq[2]);
          tri(fa[1], fq[2], fa[2]);
        }
      }
    }
  }

  // ── Hot tubs: a small pool of their own, standing in, on or by the wall ──
  spas.forEach((s) => {
    const R = s.raised;
    const rimY = R + COPING_TOP;
    const floorY = R + WATER_Y - SPA_DEPTH;
    const seatY = R + WATER_Y - SEAT_UNDER;
    const waterY = R + (s.spillsOver ? TILE_TOP + 0.003 : WATER_Y);
    const face = faceOf(s);
    const inner = s.ring(0);
    const seat = s.ring(-SEAT_REACH);
    const stone = s.ring(SPA_BORDER);
    const outer = s.ring(face);
    out.rooms.push(outer.map((p) => add(p, c)));
    const n = inner.length;
    const inward = (p: XZ): XZ => {
      const d = sub(s.middle, p);
      const l = len(d) || 1;
      return [d[0] / l, d[1] / l];
    };
    const band = (y: number) => pal.band(y - R);
    const tubPlaster = (y: number) => pal.plaster(y - R);
    // Its wall, inside: tile, then plaster down past the seat to the floor.
    const levels = (top: number, foot: number, extra: number[]) =>
      [...new Set([top, ...extra.filter((y) => y < top && y > foot), foot])].sort((x, y) => y - x);
    const wallRows = levels(R, floorY, [R + TILE_TOP, R + TILE_BOTTOM, 0]);
    sheet(
      wallRows.map((y) =>
        inner.map((p, i) => {
          const nb = inward(mul(add(p, inner[(i + 1) % n]), 0.5));
          return vert(p, y, lit(y >= R + TILE_BOTTOM - 1e-4 ? band(y) : tubPlaster(y), facing(nb)));
        }),
      ),
      true,
    );
    // The seat round it, its face, and the floor in the middle.
    const seatTop = [inner, seat].map((ring) => ring.map((p) => vert(p, seatY, lit(tubPlaster(seatY), 1.04))));
    sheet(seatTop, true);
    sheet(
      levels(seatY, floorY, [0]).map((y) => seat.map((p) => vert(p, y, lit(tubPlaster(y), facing(inward(p)))))),
      true,
    );
    const mid = vert(s.middle, floorY, tubPlaster(floorY));
    const rim = seat.map((p) => vert(p, floorY, tubPlaster(floorY)));
    for (let i = 0; i < n; i++) tri(mid, rim[i], rim[(i + 1) % n]);
    // Its stone, and its water when the pool's done.
    sheet([inner, stone].map((ring) => ring.map((p) => vert(p, rimY, pal.stone))), true);
    if (pal.done) {
      const w = inner.map((p) => vert(p, waterY, pal.water));
      const m = vert(s.middle, waterY, pal.water);
      for (let i = 0; i < n; i++) tri(m, w[i], w[(i + 1) % n], "tub");
    }
    // Its wall, outside: down into the pool where it stands in the water —
    // tile to the pool's band, then plaster to the floor — and stone down
    // to the ground where it stands on the yard.
    const high = R + COPING_TOP - 0.05;
    const m = outer.length;
    for (let i = 0; i < m; i++) {
      const a = outer[i];
      const q = outer[(i + 1) % m];
      const midp = mul(add(a, q), 0.5);
      const out2 = sub(midp, s.middle);
      const nl = len(out2) || 1;
      const kf = facing([out2[0] / nl, out2[1] / nl]);
      if (inPool(midp[0], midp[1]) > 0) {
        const ys = (p: XZ) => levels(high, Math.min(floor.y(p), TILE_BOTTOM - 0.02), [0, TILE_TOP, TILE_BOTTOM]);
        const colAt = (y: number) => lit(pal.finished && y >= TILE_BOTTOM - 1e-4 ? pal.tile : pal.plaster(y), kf);
        const ra = ys(a).map((y) => vert(a, y, colAt(y)));
        const rq = ys(q).map((y) => vert(q, y, colAt(y)));
        for (let r = 0; r + 1 < Math.min(ra.length, rq.length); r++) {
          tri(ra[r], rq[r], rq[r + 1]);
          tri(ra[r], rq[r + 1], ra[r + 1]);
        }
      } else if (high > 0.01) {
        const sc = lit(pal.stone, kf * 0.92);
        const ra = [vert(a, high, sc), vert(a, 0, sc)];
        const rq = [vert(q, high, sc), vert(q, 0, sc)];
        tri(ra[0], rq[0], rq[1]);
        tri(ra[0], rq[1], ra[1]);
      }
    }
    out.lines.push(
      { pts: stone.map((p) => add(p, c)), y: rimY, closed: true, strong: true },
      { pts: inner.map((p) => add(p, c)), y: rimY, closed: true, strong: false },
    );

    // Its spillway: water running over the stone, then a sheet falling
    // from its edge in a curve, white where it lands in the pool's.
    if (pal.done && s.spillsOver) {
      const film = rimY + 0.004;
      const fall = film - WATER_Y;
      const fs = [0, 0.08, 0.25, 0.5, 0.75, 1];
      if (film > 0 && WATER_Y < 0) fs.push(film / fall);
      fs.sort((x, y) => x - y);
      const wet = (alpha: number, white = 0): Rgba =>
        [...pal.spill.map((v) => Math.round(v + (255 - v) * white)), alpha] as Rgba;
      const strip = (rows: number[][], kind: (y: number) => "spill" | "tub") => {
        for (let r = 0; r + 1 < rows.length; r++)
          for (let i = 0; i + 1 < rows[r].length; i++) {
            const k = kind(Math.min(yOf(rows[r][i]), yOf(rows[r + 1][i + 1])));
            tri(rows[r][i], rows[r][i + 1], rows[r + 1][i + 1], k);
            tri(rows[r][i], rows[r + 1][i + 1], rows[r + 1][i], k);
          }
      };
      const above = () => "tub" as const;
      const byHeight = (y: number) => (y < -0.001 ? "spill" : "tub");
      for (const run of spillRuns(s)) {
        // Out from the tub, at each spot along the run.
        const dirs = run.map((p): XZ => {
          if (!s.isRound) return s.n;
          const d = sub(p, s.middle);
          const l = len(d) || 1;
          return [d[0] / l, d[1] / l];
        });
        const at = (i: number, out: number): XZ =>
          s.isRound ? add(s.middle, mul(dirs[i], s.half + out)) : add(run[i], mul(dirs[i], out - SPA_BORDER / 2));
        strip(
          [0, 1].map((k) => run.map((_, i) => vert(at(i, SPA_BORDER * k), film, wet(120)))),
          above,
        );
        strip(
          fs.map((f) => run.map((_, i) => vert(at(i, SPA_BORDER + 0.15 * Math.sqrt(f)), film - fall * f, wet(Math.round(150 + 50 * f), 0.5 * f)))),
          byHeight,
        );
        // Foam where it lands.
        strip(
          [0.06, 0.15, 0.3].map((out) => run.map((_, i) => vert(at(i, SPA_BORDER + out), WATER_Y + 0.003, wet(out < 0.1 ? 170 : out < 0.2 ? 110 : 0, 0.75)))),
          () => "spill",
        );
      }
    }
  });

  // ── The coping, round the top: cut back where a hot tub stands ──
  const ring = o.points;
  const material = stoneOf(pool.finish);
  if (material) { out.stoneID=material; out.stoneUV={}; }
  const scale = Math.max(1, Math.round(o.length / .61)) * .61 / o.length;
  const round = copingEdge(pool) === "bullnose";
  // The pool wall remains in place. Only the visible lip projects over it.
  // [inset, drop, developed length, diffuse weight], in metres.
  const lip = round
    ? [[.02,0,.02,1],[.0377,.0073,.0396,.95],[.045,.025,.0593,.77],[.0377,.0427,.0789,.58],[.02,.05,.0985,.49]]
    : [[.042,0,.042,1],[.045,.003,.046,.85],[.045,.047,.09,.69],[.042,.05,.094,.49]];
  const edge = ring.map((q) => o.at(q, o.border));
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const mid = mul(add(add(ring[i].p, ring[j].p), add(edge[i], edge[j])), 0.25);
    if (inAny(spaStones, mid)) continue;
    const a = vert(ring[i].p, COPING_TOP, pal.stone);
    const b2 = vert(ring[j].p, COPING_TOP, pal.stone);
    const d = vert(edge[j], COPING_TOP, pal.stone);
    const e = vert(edge[i], COPING_TOP, pal.stone);
    if (out.stoneUV) {
      const start = ring[i].s*scale, end = (j===0?o.length:ring[j].s)*scale;
      out.stoneUV[a]=[start,0]; out.stoneUV[b2]=[end,0];
      out.stoneUV[d]=[end,o.border]; out.stoneUV[e]=[start,o.border];
      let left=a, right=b2;
      for (const [inset,drop,distance,weight] of lip) {
        const shade = lit(pal.stone,weight);
        const l=vert(o.at(ring[i],-inset),COPING_TOP-drop,shade);
        const r=vert(o.at(ring[j],-inset),COPING_TOP-drop,shade);
        out.stoneUV[l]=[start,-distance];
        out.stoneUV[r]=[end,-distance];
        tri(left,l,r);
        tri(left,r,right);
        left=l;
        right=r;
      }
    }
    tri(a, b2, d);
    tri(a, d, e);
  }
  const underStone = (p: XZ) => inAny(spaStones, p);
  [wall.map((w) => w.p), o.footprint(o.border)].forEach((loop, i) => {
    for (const run of runsOutside(loop, underStone))
      out.lines.push({ pts: run.pts.map((p) => add(p, c)), y: COPING_TOP, closed: run.closed, strong: i === 0 });
  });

  return out;
}

/** A closed loop's runs outside a region: the whole loop when none of it
 *  is inside, else open runs, each cut where it crosses in. */
function runsOutside(pts: XZ[], inside: (p: XZ) => boolean): { pts: XZ[]; closed: boolean }[] {
  const n = pts.length;
  const ins = pts.map(inside);
  const first = ins.indexOf(true);
  if (first < 0) return [{ pts, closed: true }];
  // Where a → b crosses the region's edge (a outside, b in).
  const cross = (a: XZ, b: XZ): XZ => {
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 12; k++) {
      const m = (lo + hi) / 2;
      if (inside(add(a, mul(sub(b, a), m)))) hi = m;
      else lo = m;
    }
    return add(a, mul(sub(b, a), lo));
  };
  const runs: { pts: XZ[]; closed: boolean }[] = [];
  let run: XZ[] | null = null;
  for (let k = 1; k <= n; k++) {
    const i = (first + k) % n;
    const prev = (first + k - 1) % n;
    if (!ins[i]) {
      run ??= [cross(pts[i], pts[prev])];
      run.push(pts[i]);
    } else if (run) {
      run.push(cross(pts[prev], pts[i]));
      runs.push({ pts: run, closed: false });
      run = null;
    }
  }
  return runs;
}

/** Where a hot tub spills, along the middle of its stone, as the plan
 *  marks it (pool-art's spillMarks): its front, a run as wide as the
 *  spillway, three, or the whole front. */
function spillRuns(s: PoolSpa): XZ[][] {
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
  const seg = (u: number, w: number): XZ[] => Array.from({ length: 5 }, (_, i) => s.at(u - w / 2 + (w * i) / 4, rr));
  if (s.spillway === "front") return [seg(0, 2 * s.half)];
  if (s.spillway === "three") return [-1, 0, 1].map((i) => seg((i * 2 * s.half) / 3, s.spillWidth));
  return [seg(0, s.spillWidth)];
}

/** How far inside a ring a spot is (negative outside): PoolOutline.nearest's
 *  answer, without making an array a step — it's asked a thousand times. */
function insideOf(ring: XZ[]): (x: number, z: number) => number {
  const n = ring.length;
  const xs = new Float64Array(n);
  const zs = new Float64Array(n);
  ring.forEach(([x, z], i) => {
    xs[i] = x;
    zs[i] = z;
  });
  return (x, z) => {
    let best = Infinity;
    let within = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = xs[j];
      const az = zs[j];
      const dx = xs[i] - ax;
      const dz = zs[i] - az;
      const l = dx * dx + dz * dz;
      const t = l > 1e-12 ? Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / l, 0), 1) : 0;
      const ex = ax + dx * t - x;
      const ez = az + dz * t - z;
      best = Math.min(best, ex * ex + ez * ez);
      if (az > z !== zs[i] > z && x < (dx * (z - az)) / dz + ax) within = !within;
    }
    return within ? Math.sqrt(best) : -Math.sqrt(best);
  };
}

/** Outward from a wall running a → b (outlines are wound so out is (dz, −dx)). */
function edgeNormal(a: XZ, b: XZ): XZ {
  const d = sub(b, a);
  const l = len(d) || 1;
  return [d[1] / l, -d[0] / l];
}
