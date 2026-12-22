// A building for the lit yard, from its outline and its look: walls with
// their doors and windows, and a flat, gable or hip roof over any shape.
// Plain on purpose — nothing is on it that nobody asked for. Metres.

import { SIZES, standing, wallsOf, type HouseLook, type OpeningKind, type Wall, type XZ } from "@/lib/house/look";
import { add, clamp, cross, hex, lerp, M, MAX_EMITTERS, Mesh, mix, mul, noise, norm, rng, shade, smooth, sub, type V3 } from "./mesh";
import { boards, drops, hinges, lands, LAST, lids, PITCH, rains, slots, STANDS, stepsOf, tumbles, type Rise, type Rising, type Way } from "./rise";
import { roofOver, type Roof } from "./roof";
import { areaOf, fill, offset, within } from "./shape";

const Y: V3 = [0, 1, 0];
/** How round a corner is, and how far a roof's eaves reach. */
const ROUND = 0.07;
const EAVES = 0.5;
/** The low wall round a flat roof stands this far over its ceiling. */
const PARAPET = 0.36;

export type Building = { outline: XZ[]; height: number; look: HouseLook };

/** A picked colour, a touch deeper: the sun lifts it back. Its warmth is
 *  evened out where the sun is added, in the shader. */
const paint = (h: string, dark: number): V3 => {
  const c = hex(h).map((v) => v ** 2.2);
  const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  return c.map((v) => clamp(v * l ** (dark - 1), 0, 1) ** (1 / 2.2));
};
const tint = (c: V3, r: number, g: number, b: number): V3 => [clamp(c[0] * r, 0, 1), clamp(c[1] * g, 0, 1), clamp(c[2] * b, 0, 1)];

/** The roof it can have: what was picked, or flat where that can't be
 *  framed. Walls and roof must agree, so they both ask here. */
function roofFor(b: Building): { roof: Roof; eaves: XZ[] } | null {
  if (b.look.roof === "flat") return null;
  const walls = wallsOf(b.outline);
  const ring = walls.map((w) => w.a);
  if (ring.length < 3) return null;
  const eaves = offset(ring, EAVES);
  const roof = roofOver(eaves, b.look.roof === "gable");
  return roof && { roof, eaves };
}

/** How high the top of a building is, for the sun and the camera. */
export const topOf = (b: Building) => b.height + (b.look.roof === "flat" ? PARAPET + 0.2 : Math.min(5, Math.sqrt(areaOf(b.outline)) * 0.3));

/** Its slopes, as flat shapes in space: what a click on the roof hits. */
export function slopesOf(b: Building): V3[][] {
  const framed = roofFor(b);
  const eaveY = b.height - EAVES * PITCH + 0.15;
  if (!framed) return [wallsOf(b.outline).map((w): V3 => [w.a[0], b.height + PARAPET, w.a[1]])];
  return framed.roof.faces.map((f) => f.pts.map((p): V3 => [p.x, eaveY + p.up * PITCH, p.z]));
}
/** The lines of its roof, to be ruled: eaves, then ridges, valleys and the
 *  sloping edges of a gable. */
export function roofEdges(b: Building): [a: V3, b: V3, eave: boolean][] {
  const framed = roofFor(b);
  if (!framed) return [];
  const eaveY = b.height - EAVES * PITCH + 0.1;
  const at = (p: { x: number; z: number; up: number }, lift: number): V3 => [p.x, eaveY + p.up * PITCH + lift, p.z];
  const out: [V3, V3, boolean][] = [];
  for (const f of framed.roof.faces) {
    if (f.gable) for (const foot of [f.pts[0], f.pts[1]]) out.push([at(foot, 0.04), at(f.pts[2], 0.04), false]);
    else
      f.pts.forEach((p, i) => {
        const q = f.pts[(i + 1) % f.pts.length];
        if (Math.max(p.up, q.up) < 0.01) out.push([at(p, -0.02), at(q, -0.02), true]);
      });
  }
  for (const s of framed.roof.seams) out.push([at(s.a, s.kind === "ridge" ? 0.17 : 0.02), at(s.b, s.kind === "ridge" ? 0.17 : 0.02), false]);
  return out;
}

/** How high its walls are where doors and windows go. */
export const wallTop = (b: Building) => b.height + (b.look.roof === "flat" ? PARAPET : 0.04);

/* ── Walls ───────────────────────────────────────────────────────── */

/** The blocks a wall goes up in, about this long and this high. */
const BLOCK = [1.02, 0.62];

/** `due` is when its turn comes, as the yard builds itself. */
export function addWalls(g: Mesh, b: Building, due = 0) {
  const walls = wallsOf(b.outline);
  if (walls.length < 3) return;
  const framed = roofFor(b);
  const H = b.height;
  const wallC = paint(b.look.wall, 1.22);
  const [warm, low] = [tint(wallC, 0.97, 0.94, 0.9), tint(wallC, 0.84, 0.78, 0.74)];
  const top = framed ? H + 0.04 : H + PARAPET;
  const coat = (y: number, x: number): V3 => {
    const k = noise(x * 0.7, y * 0.9, 5) * 0.5 + 0.5;
    return mix(mix(wallC, warm, k * 0.45), low, smooth(0.5, 0, y) * 0.5);
  };
  // A hand's unevenness, so a long wall isn't a ruler.
  const wob = (p: V3) => noise(p[0] * 1.1 + 3, p[1] * 1.1, p[2] * 1.1) * 0.014 + noise(p[0] * 4, p[1] * 4, p[2] * 4) * 0.003;

  const n = walls.length;
  /** How much of a wall its corner's rounding takes, at its start. */
  const bend = walls.map((w, i) => {
    const p = walls[(i + n - 1) % n];
    const out = w.u[0] * p.out[0] + w.u[1] * p.out[1] < -1e-6;
    const cos = clamp(p.out[0] * w.out[0] + p.out[1] * w.out[1], -1, 1);
    const half = Math.acos(cos) / 2;
    const take = out ? Math.min(ROUND * Math.tan(Math.min(half, 1.2)), p.len * 0.3, w.len * 0.3) : 0;
    // At an inside corner the two run on past each other, so their
    // unevenness leaves no gap between them.
    const inside = w.u[0] * p.out[0] + w.u[1] * p.out[1] > 0.05;
    return { take, r: take > 0.004 ? take / Math.tan(half) : 0, on: inside ? -0.03 : take };
  });

  const open = standing(walls, b.look.openings);
  // Under a gable the wall goes on up to the ridge.
  const gables = new Map<number, (u: number) => number>();
  if (framed)
    for (const f of framed.roof.faces) {
      if (!f.gable) continue;
      const w = walls[f.edge];
      const tip = f.pts[2];
      // The roof's underside over this wall: down either side of the ridge.
      const at = (tip.x - w.a[0]) * w.u[0] + (tip.z - w.a[1]) * w.u[1];
      const peak = (tip.up - EAVES) * PITCH;
      gables.set(f.edge, (u) => H + Math.max(0.02, peak * Math.min(u / Math.max(at, 0.1), (w.len - u) / Math.max(w.len - at, 0.1))) + 0.02);
    }

  /* how each part of it goes up: along the house from its first corner */
  const round = walls.reduce((t, w) => t + w.len, 0);
  const along = (i: number, u: number) => (walls.slice(0, i).reduce((t, w) => t + w.len, 0) + clamp(u, 0, walls[i].len)) / round;
  const rows = Math.max(3, Math.round(top / BLOCK[1]));
  const high = top / rows;
  /** With the rest of its wall, unless the wall's going up in blocks. */
  const wallUp = (i: number, way: Way, body: boolean) => {
    const w = walls[i];
    const at = due + stepsOf(way).walls;
    return way === "fold"
      ? hinges(w.a, w.out, at + 0.5 + (i / (n - 1)) * 0.4, (i % 5) * 0.014, body)
      : lands([(w.a[0] + w.b[0]) / 2, 0.2, (w.a[1] + w.b[1]) / 2], at + (i / n) * (stepsOf(way).wallsFor - 0.65), body);
  };
  /** One block of it, from its middle and how far along its wall that is. */
  const blockUp = (i: number, mid: V3, u: number, body = false): Rising => {
    const row = clamp(Math.floor(mid[1] / high), 0, rows + 4);
    const { walls: first, wallsFor } = stepsOf("blocks");
    const at = due + first + ((wallsFor - 0.95) * row) / (rows - 1) + along(i, u) * 0.34 + noise(mid[0] * 3.1, mid[1] * 2.3, mid[2] * 3.7) * 0.07;
    return (way) => (way === "blocks" ? tumbles(mid, Math.max(0.05, at), body) : wallUp(i, way, body));
  };
  /** Its doors and windows, once there's a hole for them. */
  const openUp = (i: number, mid: V3, u: number): Rising => (way) => (way === "fold" ? wallUp(i, way, false) : slots(mid, walls[i].out, due + stepsOf(way).open + along(i, u) * 0.35));

  walls.forEach((w, i) => {
    const N: V3 = [w.out[0], 0, w.out[1]];
    const U: V3 = [w.u[0], 0, w.u[1]];
    const o: V3 = [w.a[0], 0, w.a[1]];
    const P = (u: number, v: number, d = 0): V3 => {
      const p = add(add(o, U, u), Y, v);
      return add(p, N, d + wob(p));
    };
    /** The blocks at its start, for the corner there to go up with. */
    const first: { y: number; from: Rising }[] = [];
    const patch = (u0: number, u1: number, bot: () => number, up: (u: number) => number, steps = 0) => {
      if (u1 - u0 < 1e-4) return;
      const [y0, y1] = [bot(), up((u0 + u1) / 2)];
      const [nu, nv] = [Math.max(1, Math.ceil((u1 - u0) / 0.16)), steps || Math.max(1, Math.ceil((y1 - y0) / 0.16))];
      const spot = (x: number, y: number): [u: number, v: number] => {
        const u = lerp(u0, u1, x / nu);
        return [u, lerp(y0, up(u), y / nv)];
      };
      // Each point of its face is worked out once: blocks share their edges.
      const face: { p: V3; n: V3; c: V3 }[] = [];
      const dot = (x: number, y: number) =>
        (face[y * (nu + 1) + x] ??= (() => {
          const [u, v] = spot(x, y);
          const e = 0.06;
          const A = P(u, v);
          const f = norm(cross(sub(P(u + e, v), P(u - e, v)), sub(P(u, v + e), P(u, v - e))));
          return { p: A, n: f[0] * N[0] + f[2] * N[2] < 0 ? mul(f, -1) : f, c: coat(A[1], A[0] + A[2]) };
        })());
      /** One block: its face, and plain sides and a back till it's down. */
      const block = (i0: number, i1: number, j0: number, j1: number, starts: boolean) => {
        const [u, v] = spot((i0 + i1) / 2, (j0 + j1) / 2);
        const mid = P(u, v, -0.13);
        g.from = blockUp(i, mid, u);
        if (starts) first.push({ y: v, from: blockUp(i, mid, u) });
        g.grid(i1 - i0, j1 - j0, (p, q) => dot(i0 + Math.round(p * (i1 - i0)), j0 + Math.round(q * (j1 - j0))), M.stucco);
        g.from = blockUp(i, mid, u, true);
        const c = shade(coat(mid[1], mid[0] + mid[2]), 0.95);
        const front = (x: number, y: number) => add(dot(x, y).p, N, -0.008);
        // Its back's kept clear of the next wall's.
        const inner = Math.min(0.25, w.len / 2);
        const back = (x: number, y: number) => {
          const [u, v] = spot(x, y);
          return add(add(add(o, U, clamp(u, inner, w.len - inner)), Y, v), N, -0.26);
        };
        // Round it from corner to corner; a gable's top isn't straight.
        const edge: [x: number, y: number, n: V3][] = [[i0, j0, [0, -1, 0]], [i1, j0, U]];
        for (let x = i1; x > i0; x = steps ? x - 1 : i0) edge.push([x, j1, Y]);
        edge.push([i0, j1, mul(U, -1)]);
        edge.forEach(([x, y, n], k) => {
          const [x1, y1] = edge[(k + 1) % edge.length];
          const [a, b, d, e] = [front(x, y), front(x1, y1), back(x1, y1), back(x, y)].map((p) => g.v(p, n, c, M.stucco));
          g.q(a, b, d, e);
        });
        const ring = edge.map(([x, y]) => g.v(back(x, y), mul(N, -1), c, M.stucco));
        for (let k = 2; k < ring.length; k++) g.t(ring[0], ring[k - 1], ring[k]);
      };
      // Cut into blocks along its own lines, so it's the same wall once
      // they're down. Rows are level all round the house, bar a sliver.
      const levels = [0];
      for (let y = high; y < y1 - 0.24; y += high) if (y > y0 + 0.24) levels.push(Math.round(((y - y0) / (y1 - y0)) * nv));
      levels.push(nv);
      const many = Math.max(1, Math.round((u1 - u0) / BLOCK[0]));
      for (let j = 1; j < levels.length; j++) {
        const [j0, j1] = [levels[j - 1], levels[j]];
        const half = many > 1 && (Math.round(spot(0, j0)[1] / high) + i) % 2 !== 0;
        const stops = [0];
        for (let x = half ? 0.5 : 1; x < many; x++) stops.push(Math.round((x / many) * nu));
        stops.push(nu);
        for (let k = 1; k < stops.length; k++) if (stops[k] > stops[k - 1] && j1 > j0) block(stops[k - 1], stops[k], j0, j1, u0 === from && k === 1);
      }
    };
    const R = 0.035;
    const foot = () => -0.1;
    const head = () => top;
    const [from, to] = [bend[i].on, w.len - bend[(i + 1) % n].on];
    let u = from;
    for (const q of open.filter((x) => x.wall === i).sort((a, c) => a.at - c.at)) {
      const k = SIZES[q.kind];
      const half = k.wide / 2;
      const [a, c] = [q.at - half - R, q.at + half + R];
      patch(u, a, foot, head);
      patch(a, c, () => k.top + R, head);
      if (k.foot > 0) patch(a, c, foot, () => k.foot - R);
      u = c;
      g.from = openUp(i, add(o, U, q.at), q.at);
      reveal(g, k, q.at, P, N, U, (A) => shade(coat(A[1], A[0] + A[2]), 0.97));
      const at = (x: number, v: number, d: number) => add(add(add(o, U, q.at + x), Y, v), N, d);
      addOpening(g, q.kind, at, [U, Y, N], N, wallC);
    }
    patch(u, to, foot, head);
    const gable = gables.get(i);
    if (gable) patch(from, to, head, gable, 10);
    // The corner at this wall's start.
    const { take, r } = bend[i];
    const p = walls[(i + n - 1) % n];
    if (r > 0) {
      const c: V3 = [w.a[0] + w.u[0] * take - w.out[0] * r, 0, w.a[1] + w.u[1] * take - w.out[1] * r];
      const a0 = Math.atan2(p.out[1], p.out[0]);
      const turn = Math.atan2(p.out[0] * w.out[1] - p.out[1] * w.out[0], p.out[0] * w.out[0] + p.out[1] * w.out[1]);
      // As much of it with each block as that stands beside.
      const nv = Math.ceil(top / 0.16);
      const beside = first.filter((f) => f.y < top);
      const stops = [0, ...beside.slice(1).map((f, k) => Math.round((((beside[k].y + f.y) / 2 + 0.1) / (top + 0.1)) * nv)), nv];
      beside.forEach((f, k) => {
        const [j0, j1] = [stops[k], stops[k + 1]];
        if (j1 <= j0) return;
        g.from = f.from;
        g.grid(
          5,
          j1 - j0,
          (s, v) => {
            const t = a0 + turn * s;
            const m: V3 = [Math.cos(t), 0, Math.sin(t)];
            const q: V3 = [c[0] + m[0] * r, lerp(-0.1, top, lerp(j0, j1, v) / nv), c[2] + m[2] * r];
            return { p: add(q, m, wob(q)), n: m, c: coat(q[1], q[0] + q[2]) };
          },
          M.stucco,
        );
      });
    }
    // Something solid behind, so no light leaks through a window's frame.
    const dark = hex("#4a3a36");
    g.from = LAST;
    g.grid(
      Math.max(1, Math.ceil(w.len / 0.8)),
      3,
      (s, v) => ({ p: add(add(add(o, U, lerp(0.24, w.len - 0.24, s)), Y, lerp(-0.1, H + 0.1, v)), N, -0.26), n: N, c: dark }),
      M.metal,
    );
  });

  if (!framed)
    addParapet(g, walls, bend, top, H, coat, wob, (i, mid) => {
      const w = walls[i];
      const u = (mid[0] - w.a[0]) * w.u[0] + (mid[2] - w.a[1]) * w.u[1];
      return blockUp(i, mid, u);
    });
  g.from = STANDS;
}

/** The plaster rounding in to an opening's frame. */
function reveal(
  g: Mesh,
  k: { wide: number; foot: number; top: number },
  mid: number,
  P: (u: number, v: number, d?: number) => V3,
  N: V3,
  U: V3,
  coat: (p: V3) => V3,
) {
  const R = 0.035;
  const w = k.wide / 2;
  const foot = Math.max(k.foot, -0.1);
  const window = k.foot > 0;
  // Round the opening: a spot, and which way is away from the hole there.
  const path: number[][] = [];
  const edge = (x0: number, y0: number, x1: number, y1: number, a: number, b: number, n: number) => {
    for (let i = 0; i <= n; i++) path.push([lerp(x0, x1, i / n), lerp(y0, y1, i / n), a, b]);
  };
  if (window) {
    edge(w, k.foot, -w, k.foot, 0, -1, 8);
    path.push([-w, k.foot, -1, -1]);
  }
  edge(-w, foot, -w, k.top, -1, 0, 10);
  path.push([-w, k.top, -1, 1]);
  edge(-w, k.top, w, k.top, 0, 1, 10);
  path.push([w, k.top, 1, 1]);
  edge(w, k.top, w, foot, 1, 0, 10);
  if (window) path.push([w, k.foot, 1, -1], [...path[0]]);
  const rows = [0, 30, 60, 90].map((d) => {
    const t = (d * Math.PI) / 180;
    return [R * (1 - Math.sin(t)), -R * (1 - Math.cos(t)), Math.cos(t), Math.sin(t)];
  });
  rows.push([0, -0.1, 0, 1], [0, -0.17, 0, 1]);
  g.grid(
    path.length - 1,
    rows.length - 1,
    (p, r) => {
      const e = path[Math.round(p * (path.length - 1))];
      const s = rows[Math.round(r * (rows.length - 1))];
      const A = P(mid + e[0] + e[2] * s[0], e[1] + e[3] * s[0], s[1]);
      return { p: A, n: norm(add(add(mul(N, s[2]), U, -e[2] * s[3]), Y, -e[3] * s[3])), c: coat(A) };
    },
    M.stucco,
  );
}

const BRONZE = hex("#5b5048");

/** What fills an opening, kept plain. `at` places a spot by how far along
 *  from the middle, how high, and how far out. */
function addOpening(g: Mesh, kind: OpeningKind, at: (x: number, y: number, d: number) => V3, ax: V3[], N: V3, wallC: V3) {
  const { foot: b, top: t, wide } = SIZES[kind];
  const w = wide / 2;
  const m = (b + t) / 2;
  const h = (t - b) / 2;
  const D = -0.12;
  const bar = (c: V3, size: V3, col: V3, mat: number = M.metal, a = 0) => g.box(c, size, ax, 0.01, mat, col, { cuts: [2, 2, 0], a });
  if (kind !== "door" && kind !== "garage" && g.emitters.length < MAX_EMITTERS * 4) {
    const center = at(0, m, 0);
    g.emitters.push(center[0], center[2], N[0], N[2]);
  }
  const glass = (u0: number, u1: number, v0: number, v1: number, d: number) => {
    g.grid(6, 6, (p, q) => ({
      p: at(lerp(u0, u1, p), lerp(v0, v1, q), d),
      n: N,
      c: mix(hex("#a98a72"), hex("#433f55"), smooth(0.05, 0.8, q)),
    }), M.glass);
  };
  const frame = (u0: number, u1: number, v0: number, v1: number, d: number, s = 0.035) => {
    const [c, e, q, z] = [(u0 + u1) / 2, (u1 - u0) / 2, (v0 + v1) / 2, (v1 - v0) / 2];
    bar(at(c, v0 + s, d), [e, s, 0.03], BRONZE);
    bar(at(c, v1 - s, d), [e, s, 0.03], BRONZE);
    for (const x of [u0 + s, u1 - s]) bar(at(x, q, d), [s, z, 0.03], BRONZE);
  };
  // A door's sill.
  if (b === 0) g.box(at(0, -0.02, -0.08), [w + 0.02, 0.03, 0.11], ax, 0.01, M.stone, hex("#d9c8b0"), { cuts: [4, 0, 0] });
  if (kind === "door") {
    const c = hex("#6d5242");
    for (const s of [-1, 1]) bar(at(s * (w - 0.03), m, -0.1), [0.03, h, 0.045], shade(c, 0.82), M.wood, 1);
    bar(at(0, t - 0.03, -0.1), [w, 0.03, 0.045], shade(c, 0.82), M.wood);
    g.box(at(0, m - 0.02, -0.125), [w - 0.06, h - 0.02, 0.02], ax, 0.006, M.wood, c, { cuts: [2, 4, 0], a: 1.2 });
    for (const [y0, y1] of [[0.2, 0.92], [1.04, 1.86]])
      g.box(at(0, (y0 + y1) / 2, -0.1), [w - 0.2, (y1 - y0) / 2, 0.014], ax, 0.012, M.wood, shade(c, 1.1), { cuts: [2, 4, 0], a: 1.6 });
    g.ball(at(w - 0.14, 0.98, -0.065), [0.03, 0.03, 0.03], M.metal, hex("#b8925a"));
  } else if (kind === "garage") {
    const c = mix(wallC, hex("#f4ede0"), 0.55);
    const [rows, cols] = [4, 8];
    g.box(at(0, m, -0.15), [w, h, 0.012], ax, 0.004, M.metal, shade(c, 0.62), { cuts: [10, 5, 0] });
    for (let j = 0; j < rows; j++) {
      const y0 = lerp(0.015, t - 0.01, j / rows);
      const y1 = lerp(0.015, t - 0.01, (j + 1) / rows);
      g.box(at(0, (y0 + y1) / 2, -0.125), [w - 0.012, (y1 - y0) / 2 - 0.007, 0.02], ax, 0.01, M.stucco, shade(c, 0.96), { cuts: [14, 1, 0] });
      for (let i = 0; i < cols; i++)
        g.box(at(lerp(-w, w, (i + 0.5) / cols), (y0 + y1) / 2, -0.1), [w / cols - 0.05, (y1 - y0) / 2 - 0.075, 0.012], ax, 0.011, M.stucco, c, { cuts: [2, 1, 0] });
    }
  } else if (kind === "slider") {
    frame(-w, w, 0.01, t, D);
    glass(-w + 0.06, 0.02, 0.06, t - 0.06, D - 0.02);
    glass(-0.02, w - 0.06, 0.06, t - 0.06, D + 0.012);
    frame(-0.035, w - 0.06, 0.06, t - 0.06, D + 0.03, 0.028);
    frame(-w + 0.06, 0.035, 0.06, t - 0.06, D - 0.005, 0.028);
  } else {
    frame(-w, w, b, t, D);
    glass(-w + 0.05, w - 0.05, b + 0.05, t - 0.05, D - 0.015);
    bar(at(0, m, D + 0.004), [0.022, h - 0.05, 0.022], BRONZE, M.metal, 1);
    if (kind === "tall") bar(at(0, m, D + 0.004), [w - 0.05, 0.018, 0.02], BRONZE);
  }
}

/** The low wall round a flat roof: up, over a soft top, and down inside. */
function addParapet(
  g: Mesh,
  walls: Wall[],
  bend: { take: number; r: number }[],
  top: number,
  H: number,
  coat: (y: number, x: number) => V3,
  wob: (p: V3) => number,
  up: (wall: number, mid: V3) => Rising,
) {
  const n = walls.length;
  const [r, T] = [0.09, 0.28];
  // How far in from the wall's face, how high, and which way it faces.
  const rows: number[][] = [[0, top, 1, 0]];
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI;
    const c = i <= 5 ? r : T - r;
    rows.push([c - Math.cos(a) * r, top + Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
  }
  rows.push([T, H + 0.06, -1, 0]);
  // Each corner, d in from the face.
  const inner = (i: number, d: number): XZ => {
    const [p, w] = [walls[(i + n - 1) % n], walls[i]];
    const k = 1 / Math.max(1 + p.out[0] * w.out[0] + p.out[1] * w.out[1], 0.3);
    return [w.a[0] - (p.out[0] + w.out[0]) * k * d, w.a[1] - (p.out[1] + w.out[1]) * k * d];
  };
  type Spot = { at: (d: number) => XZ; out: XZ; wall: number };
  const path: Spot[] = [];
  walls.forEach((w, i) => {
    const { take, r: round } = bend[i];
    const p = walls[(i + n - 1) % n];
    if (round > 0) {
      const a0 = Math.atan2(p.out[1], p.out[0]);
      const turn = Math.atan2(p.out[0] * w.out[1] - p.out[1] * w.out[0], p.out[0] * w.out[0] + p.out[1] * w.out[1]);
      const c: XZ = [w.a[0] + w.u[0] * take - w.out[0] * round, w.a[1] + w.u[1] * take - w.out[1] * round];
      for (let k = 0; k < 6; k++) {
        const a = a0 + (turn * k) / 5;
        const out: XZ = [Math.cos(a), Math.sin(a)];
        path.push({ wall: i, out, at: (d) => (d < round ? [c[0] + out[0] * (round - d), c[1] + out[1] * (round - d)] : inner(i, d)) });
      }
    } else path.push({ wall: i, out: p.out, at: (d) => inner(i, d) }, { wall: i, out: w.out, at: (d) => inner(i, d) });
    const next = bend[(i + 1) % n].take;
    const steps = Math.ceil((w.len - take - next) / 0.16);
    for (let k = 1; k < steps; k++) {
      const u = lerp(take, w.len - next, k / steps);
      path.push({
        wall: i,
        out: w.out,
        at: (d) => {
          // Along the wall, kept between its two corners as they close in.
          const [a, b] = [inner(i, d), inner((i + 1) % n, d)];
          const lo = (a[0] - w.a[0]) * w.u[0] + (a[1] - w.a[1]) * w.u[1];
          const hi = (b[0] - w.a[0]) * w.u[0] + (b[1] - w.a[1]) * w.u[1];
          const c = clamp(u, Math.min(lo, hi), Math.max(lo, hi));
          return [w.a[0] + w.u[0] * c - w.out[0] * d, w.a[1] + w.u[1] * c - w.out[1] * d];
        },
      });
    }
  });
  path.push({ ...path[0], wall: -1 });
  // Each wall's run of it, in pieces as long as a block.
  for (let a = 0; a < path.length - 1; ) {
    const wall = path[a].wall;
    const end = path.findIndex((s, k) => k > a && s.wall !== wall);
    const many = Math.max(1, Math.round(((end - a) * 0.16) / BLOCK[0]));
    for (let k = 0; k < many; k++) {
      const [k0, k1] = [0, 1].map((e) => Math.round(lerp(a, end, (k + e) / many)));
      const [x, z] = path[Math.round((k0 + k1) / 2)].at(T / 2);
      g.from = up(wall, [x, top + 0.05, z]);
      g.grid(
        k1 - k0,
        rows.length - 1,
        (u, v) => {
          const s = path[Math.round(lerp(k0, k1, u))];
          const q = rows[Math.round(v * (rows.length - 1))];
          const [x, z] = s.at(q[0]);
          const m = norm([s.out[0] * q[2], q[3], s.out[1] * q[2]]);
          const [fx, fz] = s.at(0);
          return { p: add([x, q[1], z], m, wob([fx, q[1], fz])), n: m, c: coat(q[1], fx + fz) };
        },
        M.stucco,
      );
    }
    a = end;
  }
}

/* ── Roof ────────────────────────────────────────────────────────── */

/** Let down whole, about the building's middle. */
const roofDown = (b: Building, due: number): ((way: Way) => Rise) => {
  const [x, z] = [0, 1].map((k) => b.outline.reduce((t, p) => t + p[k], 0) / b.outline.length);
  return (way) => (way === "blocks" ? boards : lands)([x, b.height, z], due + stepsOf(way).roof);
};

/** `fine` is how many sides a round tile is drawn with, and `due` when the
 *  house's turn comes as the yard builds itself. */
export function addRoof(g: Mesh, b: Building, fine: number, due = 0) {
  roofOn(g, b, fine, due);
  g.from = STANDS;
}

/** The same roof for a look without tiles: its slopes as they are, with a
 *  board's thickness. Where each spot is on its slope, along the eave and up
 *  from it, goes with it. */
export function addPlainRoof(g: Mesh, b: Building, due = 0) {
  g.from = roofDown(b, due);
  const col = hex(b.look.tile);
  const framed = roofFor(b);
  if (!framed) {
    const ring = wallsOf(b.outline).map((w) => w.a);
    if (ring.length > 2) fill(g, offset(ring, -0.2), 1e9, (x, z) => ({ p: [x, b.height + 0.09, z], n: Y, c: mix(col, hex("#f3dfc0"), 0.2) }), M.plain, -99);
    g.from = STANDS;
    return;
  }
  const THICK = 0.17;
  const eaveY = b.height - EAVES * PITCH + 0.1;
  const at = (p: { x: number; z: number; up: number }, drop = 0): V3 => [p.x, eaveY + p.up * PITCH - drop, p.z];
  const [cs, sn] = [Math.cos(Math.atan(PITCH)), Math.sin(Math.atan(PITCH))];
  const trim = shade(col, 0.8);
  /** The board along an edge. */
  const board = (p: V3, q: V3, out: V3) => {
    const s = g.v(p, out, trim, M.plain, -99);
    g.v(q, out, trim, M.plain, -99);
    g.v([q[0], q[1] - THICK, q[2]], out, trim, M.plain, -99);
    g.v([p[0], p[1] - THICK, p[2]], out, trim, M.plain, -99);
    g.q(s, s + 1, s + 2, s + 3);
  };
  for (const f of framed.roof.faces) {
    const [p0, p1] = [f.pts[0], f.pts[1]];
    const wide = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    if (wide < 0.01) continue;
    const u: V3 = [(p1.x - p0.x) / wide, 0, (p1.z - p0.z) / wide];
    // The house is on this side of an eave.
    const out: V3 = [u[2], 0, -u[0]];
    if (f.gable) {
      board(at(p0), at(f.pts[2]), out);
      board(at(p1), at(f.pts[2]), out);
      continue;
    }
    const N = norm([out[0] * sn, cs, out[2] * sn]);
    const flat: XZ[] = f.pts.map((p) => [(p.x - p0.x) * u[0] + (p.z - p0.z) * u[2], p.up / cs]);
    const t = new Mesh(64);
    fill(t, flat, 1e9, (x, s) => ({ p: [x, 0, s], n: Y, c: col }), 0);
    for (const [drop, side] of [[0, 1], [THICK, -1]]) {
      const s = g.nv;
      for (let i = 0; i < t.nv; i++) {
        const [x, up] = [t.p[i * 3], t.p[i * 3 + 2]];
        g.v([p0.x + u[0] * x - out[0] * up * cs, eaveY + up * sn - drop, p0.z + u[2] * x - out[2] * up * cs], mul(N, side), side > 0 ? col : trim, M.plain, side > 0 ? x : -99, up);
      }
      for (let i = 0; i < t.ni; i += 3) g.t(s + t.i[i], s + t.i[i + 1], s + t.i[i + 2]);
    }
    board(at(p0), at(p1), out);
  }
  g.from = STANDS;
}

function roofOn(g: Mesh, b: Building, fine: number, due: number) {
  const whole = roofDown(b, due);
  const framed = roofFor(b);
  const base = paint(b.look.tile, 1.08);
  const H = b.height;
  if (!framed) {
    const c = mix(base, hex("#d8c8ae"), 0.22);
    const walls = wallsOf(b.outline);
    if (walls.length < 3) return;
    // In two halves, for shutting like a box: either side of the middle,
    // along its longest wall.
    const ring = offset(walls.map((w) => w.a), -0.2);
    const { out } = walls.reduce((a, w) => (w.len > a.len ? w : a));
    const far = ring.map((p) => p[0] * out[0] + p[1] * out[1]);
    const [near, off] = [Math.max(...far), Math.min(...far)];
    for (const side of [1, -1]) {
      const n = mul(out, side);
      const edge = side > 0 ? near : -off;
      g.from = (way) => (way === "fold" ? lids(mul(n, edge), n, H + 0.09, due + stepsOf(way).roof, true) : whole(way));
      fill(g, within(ring, mul(n, -1), (-(near + off) / 2) * side), 0.5, (x, z) => ({ p: [x, H + 0.09 + noise(x * 0.6, 1, z * 0.6) * 0.006, z], n: Y, c: mix(c, shade(c, 0.84), noise(x * 0.7, 2, z * 0.7) * 0.5 + 0.5) }), M.stucco);
    }
    return;
  }
  const r = rng(3);
  // Every tile is a little off the picked colour, as a fired batch is; a
  // grey roof's stay grey.
  const picked = hex(b.look.tile);
  const strength = clamp((Math.max(...picked) - Math.min(...picked)) * 2.4 - 0.06, 0, 1);
  const batch = [
    [1.05, 1.02, 1], [0.92, 0.88, 0.84], [1.14, 1.2, 1.2], [0.84, 0.78, 0.74], [1.22, 1.42, 1.5],
    [1, 1.06, 1.08], [0.76, 0.7, 0.68], [1.28, 1.58, 1.74], [0.95, 1.04, 1.1], [1.1, 1.18, 1.2],
  ].map((k) => k.map((v, i) => clamp(base[i] * lerp((k[0] + k[1] + k[2]) / 3, v, strength), 0, 1)));
  const fired = () => batch[Math.min(batch.length - 1, (r() * batch.length) | 0)];

  const ph = Math.atan(PITCH);
  const [cs, sn] = [Math.cos(ph), Math.sin(ph)];
  const { roof, eaves } = framed;
  const eaveY = H - EAVES * PITCH + 0.1;
  // A big roof's tiles are drawn a little bigger, so there are never more
  // than a computer can take.
  const big = clamp(Math.sqrt(areaOf(eaves) / 420), 1, 1.8);
  const [span, course] = [0.232 * big, 0.335 * big];

  // Tiles go on from the eaves up, near enough a row at a time.
  const ridge = Math.max(0.1, ...roof.faces.flatMap((f) => f.pts.map((p) => p.up))) / cs;
  const { tiles, tilesFor } = stepsOf("blocks");
  const laidAt = (s: number, i: number, j: number) => due + tiles + tilesFor * clamp(s / ridge, 0, 1) + (((i * 73 + j * 151) % 97) / 97) * 0.1;

  for (const f of roof.faces) {
    if (f.gable) continue;
    const [p0, p1] = [f.pts[0], f.pts[1]];
    const wide = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    if (wide < 0.05) continue;
    const o: V3 = [p0.x, eaveY, p0.z];
    const u: V3 = [(p1.x - p0.x) / wide, 0, (p1.z - p0.z) / wide];
    // A slope's outline always runs with the house on this side of its eave.
    const inn: V3 = [-u[2], 0, u[0]];
    const d: V3 = norm([inn[0] * cs, sn, inn[2] * cs]);
    const N: V3 = norm([-inn[0] * sn, cs, -inn[2] * sn]);
    /** With the rest of the slope, or else as it would. */
    const slopeUp = (or: (way: Way) => Rise): Rising => (way) => (way === "fold" ? lids([o[0], o[2]], [-inn[0], -inn[2]], eaveY, due + stepsOf(way).roof) : or(way));
    // Its outline as laid out flat: along the eave, and up the slope.
    const flat: XZ[] = f.pts.map((p) => [(p.x - o[0]) * u[0] + (p.z - o[2]) * u[2], p.up / cs]);
    const [a0, a1] = [Math.min(...flat.map((p) => p[0])), Math.max(...flat.map((p) => p[0]))];
    // How far up it starts and stops at each place along, read off a table.
    const STEP = 0.04;
    const cells = Math.max(2, Math.ceil((a1 - a0) / STEP));
    const lo = new Float32Array(cells + 1);
    const hi = new Float32Array(cells + 1);
    for (let i = 0; i <= cells; i++) {
      const a = clamp(a0 + ((a1 - a0) * i) / cells, a0 + 1e-4, a1 - 1e-4);
      let [x, y] = [Infinity, -Infinity];
      for (let k = 0; k < flat.length; k++) {
        const [p, q] = [flat[k], flat[(k + 1) % flat.length]];
        if (p[0] > a === q[0] > a) continue;
        const s = p[1] + ((q[1] - p[1]) * (a - p[0])) / (q[0] - p[0]);
        x = Math.min(x, s);
        y = Math.max(y, s);
      }
      lo[i] = x === Infinity ? 0 : x;
      hi[i] = y === -Infinity ? 0 : y;
    }
    const read = (t: Float32Array, a: number) => {
      const x = clamp((a - a0) / (a1 - a0), 0, 1) * cells;
      const i = Math.min(cells - 1, Math.floor(x));
      return lerp(t[i], t[i + 1], x - i);
    };
    /** A spot on the slope, held inside its outline: a tile at a hip or a
     *  valley is cut along it. */
    const at = (a: number, s: number, h: number): V3 => {
      const x = clamp(a, a0, a1);
      const bottom = read(lo, x);
      return add(add(add(o, u, x), d, clamp(s, bottom < 0.02 ? -0.03 : bottom, Math.max(read(hi, x), bottom))), N, h);
    };
    const tile = (uc: number, s0: number, L: number, r0: number, r1: number, cover: boolean, col: V3, seed: number, lift: number, yaw: number) => {
      const sides = cover ? fine : Math.max(2, fine - 3);
      const s1 = cover ? 1 : -1;
      g.grid(
        sides,
        1,
        (p, q) => {
          const a = p * Math.PI;
          const rr = lerp(r0, r1, q);
          const h = s1 * Math.sin(a) * rr * (cover ? 0.92 : 0.55) + lift + (cover ? lerp(0.022, 0, q) : 0);
          return { p: at(uc + Math.cos(a) * rr + yaw * q * L, s0 + q * L, h), n: norm(add(mul(u, Math.cos(a) * s1), N, Math.sin(a))), c: mix(col, shade(col, 0.86), q) };
        },
        M.tile,
        seed,
      );
      if (cover)
        g.grid(
          sides,
          1,
          (p, q) => {
            const a = p * Math.PI;
            const rr = q ? r0 - 0.017 : r0;
            return { p: at(uc + Math.cos(a) * rr, s0, Math.sin(a) * rr * 0.92 + lift + 0.022), n: mul(d, -1), c: shade(col, 0.95) };
          },
          M.tile,
          seed,
        );
    };
    const nc = Math.max(1, Math.floor((a1 - a0) / span) | 1);
    const start = (a0 + a1) / 2 - (span * (nc - 1)) / 2;
    const R = 0.092 * big;
    for (let i = 0; i < nc; i++) {
      const uc = start + i * span;
      const jig = (r() - 0.5) * 0.02;
      const bottom = Math.min(read(lo, uc - R), read(lo, uc), read(lo, uc + R));
      const end = Math.max(read(hi, uc - R), read(hi, uc), read(hi, uc + R));
      for (let j = Math.floor(bottom / course); j * course < end; j++) {
        const s = j * course - 0.02 + (r() - 0.5) * 0.022;
        const c = shade(fired(), 0.9 + r() * 0.2);
        const under = shade(fired(), 0.72);
        const sag = noise(uc * 0.7, j * 0.5, o[0] + o[2]) * 0.02 + 0.03;
        const seed = r() * 10;
        const yaw = (r() - 0.5) * 0.035;
        if (s + course + 0.08 < bottom) continue;
        const mid = at(uc, s + course / 2, 0);
        g.from = slopeUp((way) => (way === "blocks" ? rains(mid, laidAt(s, i, j)) : whole(way)));
        tile(uc + jig, s, course + 0.085, R, R * 0.84, true, c, seed, sag, yaw);
        if (i < nc - 1) tile(uc + span / 2, s, course + 0.05, R * 1.06, R * 0.98, false, under, seed, 0, 0);
      }
    }
    g.from = slopeUp(whole);
    // The deck under them, and the board along the eave.
    for (const [h, side] of [[-0.085, 1], [-0.15, -1]])
      fill(
        g,
        flat,
        0.9,
        (a, s) => ({ p: add(add(add(o, u, a), d, s), N, h), n: mul(N, side), c: side > 0 ? shade(base, 0.4) : hex("#6f6259") }),
        side > 0 ? M.tile : M.wood,
      );
    g.box(add(add(add(o, u, wide / 2), d, 0.02), N, -0.14), [wide / 2 - 0.004, 0.022, 0.078], [u, d, N], 0.012, M.wood, hex("#5e5149"), { cuts: [Math.ceil(wide / 0.5), 0, 0] });
  }

  // Ridge tiles, each lapping the last; and the boards up a gable's edge.
  // On a roof that's shut like a box, they go on one by one after.
  const after = (mid: V3, far: number) => drops(mid[0], mid[2], due + stepsOf("fold").tiles + stepsOf("fold").tilesFor * far);
  const spot = (p: { x: number; z: number; up: number }, lift: number): V3 => [p.x, eaveY + p.up * PITCH + lift, p.z];
  for (const s of roof.seams) {
    if (s.kind !== "ridge") continue;
    const [a, c] = s.a.up <= s.b.up ? [spot(s.a, 0.055), spot(s.b, 0.055)] : [spot(s.b, 0.055), spot(s.a, 0.055)];
    const L = Math.hypot(...sub(c, a));
    if (L < 0.12) continue;
    const dir = norm(sub(c, a));
    const side = norm(cross(dir, Y));
    const up = norm(cross(side, dir));
    const k = Math.max(1, Math.round(L / (0.37 * big)));
    for (let i = 0; i < k; i++) {
      const at = add(add(a, dir, (i / k) * L), up, noise(i, 2, a[0]) * 0.01);
      const col = shade(fired(), 0.92 + r() * 0.2);
      const seed = r() * 10;
      const yaw = (r() - 0.5) * 0.04;
      const R = 0.118 * big;
      const mid = add(at, dir, L / k / 2);
      g.from = (way) => (way === "fold" ? after(mid, i / k) : way === "blocks" ? rains(mid, laidAt((mid[1] - eaveY) / sn, i, 0) + 0.06) : whole(way));
      g.grid(
        fine + 1,
        1,
        (p, q) => {
          const t = p * Math.PI;
          const rr = lerp(R, R * 0.85, q);
          return {
            p: add(add(add(at, side, Math.cos(t) * rr + yaw * q * 0.4), up, Math.sin(t) * rr * 0.92 + lerp(0.022, 0, q)), dir, q * (L / k + 0.09)),
            n: norm(add(mul(side, Math.cos(t)), up, Math.sin(t))),
            c: mix(col, shade(col, 0.86), q),
          };
        },
        M.tile,
        seed,
      );
      g.grid(
        fine + 1,
        1,
        (p, q) => {
          const t = p * Math.PI;
          const rr = q ? R : R * 0.5;
          return { p: add(add(at, side, Math.cos(t) * rr), up, Math.sin(t) * rr * 0.92 + 0.022), n: mul(dir, -1), c: shade(col, 0.9) };
        },
        M.tile,
        seed,
      );
    }
  }
  for (const f of roof.faces) {
    if (!f.gable) continue;
    const tip = spot(f.pts[2], 0);
    for (const foot of [f.pts[0], f.pts[1]]) {
      const a = spot(foot, 0);
      const L = Math.hypot(...sub(tip, a));
      const dir = norm(sub(tip, a));
      const out = norm(cross(dir, Y));
      const n = norm(cross(out, dir));
      const mid = add(a, dir, L / 2);
      g.from = (way) => (way === "fold" ? after(mid, 0) : whole(way));
      g.box(add(mid, n, -0.06), [0.022, L / 2, 0.095], [out, dir, n], 0.012, M.wood, hex("#5e5149"), { cuts: [0, Math.ceil(L / 0.5), 0], a: 2.5 });
    }
  }
}
