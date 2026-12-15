// The shape of a roof over any house outline: every edge slopes up and in at
// the same pitch until it meets another, which is how a hip roof is framed.
// (It's the outline's straight skeleton: the outline shrinks, and where its
// corners travel are the hips, ridges and valleys.) A gable roof is the same
// one with its three-cornered ends stood up straight.

import { area2, areaOf, type XZ } from "./shape";

/** One slope: its eave a → b, and its outline from there. `up` is how far
 *  above the eaves each corner is, over the pitch (its distance in from the
 *  eave). */
export type RoofFace = { edge: number; pts: { x: number; z: number; up: number }[]; gable: boolean };
/** Where two slopes meet. A valley takes no ridge tiles. */
export type RoofSeam = { a: { x: number; z: number; up: number }; b: { x: number; z: number; up: number }; kind: "ridge" | "valley" };
export type Roof = { faces: RoofFace[]; seams: RoofSeam[] };

type Node = { x: number; z: number; t: number };
/** One corner of the shrinking outline: where it set out from. */
type Corner = { from: number };
type Loop = { edges: number[]; corners: Corner[] };

/**
 * The roof over `outline`, or null when it can't be framed (a shape that
 * crosses itself, or is too fine to make sense of): the caller keeps it
 * flat. With `gables`, ends that come to a point are walls, not slopes.
 */
export function roofOver(outline: XZ[], gables: boolean): Roof | null {
  const n = outline.length;
  if (n < 3 || n > 120) return null;
  // Run it so the inside is on the same hand, and nudge every corner by
  // less than a millimetre: a real house is full of ties — parallel walls,
  // two corners arriving at once — and a tie is the one thing this can't
  // take. The answer is put back on the true lines by rounding after.
  const flip = area2(outline) < 0;
  const src = flip ? [...outline].reverse() : outline;
  const size = Math.max(1, Math.sqrt(areaOf(outline)));
  const jog = (i: number, k: number) => {
    const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return (s - Math.floor(s) - 0.5) * 6e-5 * size;
  };
  const pts: XZ[] = src.map((p, i) => [p[0] + jog(i + 1, 1), p[1] + jog(i + 1, 2)]);
  // Each edge's line: p · in = c, moving in at speed 1.
  const line = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-9;
    const u: XZ = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    const inn: XZ = [-u[1], u[0]];
    return { u, inn, c: p[0] * inn[0] + p[1] * inn[1] };
  });
  /** Where edges i and j meet, t in from where they started. */
  const meet = (i: number, j: number, t: number): XZ | null => {
    const [a, b] = [line[i], line[j]];
    const det = a.inn[0] * b.inn[1] - a.inn[1] * b.inn[0];
    if (Math.abs(det) < 1e-13) return null;
    const [c1, c2] = [a.c + t, b.c + t];
    return [(c1 * b.inn[1] - c2 * a.inn[1]) / det, (a.inn[0] * c2 - b.inn[0] * c1) / det];
  };

  const nodes: Node[] = pts.map(([x, z]) => ({ x, z, t: 0 }));
  const arcs: { a: number; b: number; left: number; right: number }[] = [];
  const work: { loop: Loop; t: number }[] = [
    { loop: { edges: pts.map((_, i) => i), corners: pts.map((_, i) => ({ from: i })) }, t: 0 },
  ];
  const at = (l: Loop, i: number, t: number) => {
    const m = l.edges.length;
    return meet(l.edges[(i + m - 1) % m], l.edges[i], t);
  };

  for (let guard = 0; work.length; guard++) {
    if (guard > n * 6) return null;
    const { loop, t: t0 } = work.pop()!;
    const { edges, corners } = loop;
    const m = edges.length;
    if (m < 3) return null;
    // Two moments are enough to know how every corner moves: they go straight.
    const now: (XZ | null)[] = edges.map((_, i) => at(loop, i, t0));
    const next: (XZ | null)[] = edges.map((_, i) => at(loop, i, t0 + 1));
    if (now.some((p) => !p) || next.some((p) => !p)) return null;
    const P = now as XZ[];
    const V = next.map((q, i) => [q![0] - P[i][0], q![1] - P[i][1]] as XZ);

    let best = Infinity;
    let what: { k: "edge"; i: number } | { k: "split"; i: number; j: number } | null = null;
    for (let i = 0; i < m; i++) {
      // An edge closes up.
      const j = (i + 1) % m;
      const u = line[edges[i]].u;
      const L = (P[j][0] - P[i][0]) * u[0] + (P[j][1] - P[i][1]) * u[1];
      const dL = (V[j][0] - V[i][0]) * u[0] + (V[j][1] - V[i][1]) * u[1];
      if (dL < -1e-12) {
        const s = Math.max(0, L / -dL);
        if (s < best) {
          best = s;
          what = { k: "edge", i };
        }
      }
    }
    if (m > 4)
      for (let i = 0; i < m; i++) {
        // An inside corner runs into an edge across from it.
        const before = line[edges[(i + m - 1) % m]].u;
        const after = line[edges[i]].u;
        if (before[0] * after[1] - before[1] * after[0] > -1e-9) continue;
        for (let j = 0; j < m; j++) {
          // Its own two edges it can't; the next along on either side it
          // only meets as the one between closes up.
          const way = (j - i + m) % m;
          if (way <= 1 || way >= m - 2) continue;
          const e = line[edges[j]];
          const gap = P[i][0] * e.inn[0] + P[i][1] * e.inn[1] - (e.c + t0);
          const close = 1 - (V[i][0] * e.inn[0] + V[i][1] * e.inn[1]);
          if (close < 1e-9 || gap < -1e-7) continue;
          const s = Math.max(0, gap / close);
          if (s >= best) continue;
          // On the edge itself, as it stands by then.
          const hit: XZ = [P[i][0] + V[i][0] * s, P[i][1] + V[i][1] * s];
          const k = (j + 1) % m;
          const from = (hit[0] - P[j][0] - V[j][0] * s) * e.u[0] + (hit[1] - P[j][1] - V[j][1] * s) * e.u[1];
          const to = (P[k][0] + V[k][0] * s - hit[0]) * e.u[0] + (P[k][1] + V[k][1] * s - hit[1]) * e.u[1];
          if (from < -1e-7 || to < -1e-7) continue;
          best = s;
          what = { k: "split", i, j };
        }
      }
    if (!what || !Number.isFinite(best)) return null;

    const t = t0 + best;
    const i = what.i;
    const spot: XZ = [P[i][0] + V[i][0] * best, P[i][1] + V[i][1] * best];
    const id = nodes.length;
    nodes.push({ x: spot[0], z: spot[1], t });
    const arrive = (c: number) => arcs.push({ a: corners[c].from, b: id, left: edges[(c + m - 1) % m], right: edges[c] });
    if (what.k === "edge") {
      if (m === 3) {
        for (let c = 0; c < 3; c++) arrive(c);
        continue;
      }
      const j = (i + 1) % m;
      arrive(i);
      arrive(j);
      const keep = edges.map((_, k) => k).filter((k) => k !== i);
      work.push({
        loop: { edges: keep.map((k) => edges[k]), corners: keep.map((k) => (k === j ? { from: id } : corners[k])) },
        t,
      });
    } else {
      arrive(i);
      const run = (a: number, b: number) => {
        const out = [a];
        for (let k = a; k !== b; ) out.push((k = (k + 1) % m));
        return out;
      };
      // Both halves keep the edge that was hit.
      const one = run(i, what.j);
      const two = run(what.j, (i + m - 1) % m);
      for (const part of [one, two])
        work.push({
          loop: { edges: part.map((k) => edges[k]), corners: part.map((k, x) => (x === 0 ? { from: id } : corners[k])) },
          t,
        });
    }
  }

  // Corners that came out together are one.
  const same = nodes.map((_, i) => i);
  for (let i = 0; i < nodes.length; i++)
    for (let j = 0; j < i; j++)
      if (same[j] === j && Math.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z) < 0.02) {
        same[i] = j;
        break;
      }
  for (let i = 0; i < n; i++) {
    nodes[i].x = src[i][0];
    nodes[i].z = src[i][1];
  }

  // Each slope's outline: along its eave, then round by the seams it has.
  const faces: { edge: number; ring: number[]; gable: boolean }[] = [];
  for (let e = 0; e < n; e++) {
    const mine = arcs.filter((a) => (a.left === e || a.right === e) && same[a.a] !== same[a.b]);
    const ring = [same[e], same[(e + 1) % n]];
    const left = new Set(mine);
    for (let guard = 0; left.size && guard < 400; guard++) {
      const end = ring[ring.length - 1];
      if (end === ring[0]) break;
      const step = [...left].find((a) => same[a.a] === end || same[a.b] === end);
      if (!step) break;
      left.delete(step);
      ring.push(same[step.a] === end ? same[step.b] : same[step.a]);
    }
    if (ring[ring.length - 1] !== ring[0]) return null;
    ring.pop();
    faces.push({ edge: e, ring, gable: false });
  }
  const ringArea = (r: number[]) => areaOf(r.map((k) => [nodes[k].x, nodes[k].z]));
  const total = faces.reduce((s, f) => s + ringArea(f.ring), 0);
  if (Math.abs(total - areaOf(outline)) > Math.max(0.05, areaOf(outline) * 0.004)) return null;

  let seams = arcs
    .filter((a) => same[a.a] !== same[a.b])
    .map((a) => ({ a: same[a.a], b: same[a.b], left: a.left, right: a.right }));

  // A square's four slopes all meet at one point, so it has no ridge to run
  // out to its ends: give it one, between the middles of two walls.
  if (gables && n === 4 && faces.every((f) => f.ring.length === 3)) {
    const wide = (e: number) => Math.hypot(nodes[(e + 1) % 4].x - nodes[e].x, nodes[(e + 1) % 4].z - nodes[e].z);
    const e = wide(0) + wide(2) <= wide(1) + wide(3) ? 0 : 1;
    const tip = nodes[faces[0].ring[2]];
    const ends = [e, e + 2].map((k) => {
      const [a, b] = [nodes[k], nodes[(k + 1) % 4]];
      nodes.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, t: tip.t });
      return nodes.length - 1;
    });
    [0, 1, 2, 3].forEach((k) => {
      const f = faces[(e + k) % 4];
      f.gable = k % 2 === 0;
      f.ring = [f.ring[0], f.ring[1], ...(k === 0 ? [ends[0]] : k === 1 ? [ends[1], ends[0]] : k === 2 ? [ends[1]] : [ends[0], ends[1]])];
    });
    seams = [{ a: ends[0], b: ends[1], left: (e + 1) % 4, right: (e + 3) % 4 }];
  } else if (gables)
    for (const f of faces) {
      if (f.ring.length !== 3) continue;
      const tip = f.ring[2];
      if (tip < n) continue;
      // Three seams at its point: its own two, and the ridge it ends.
      const there = seams.filter((s) => s.a === tip || s.b === tip);
      const ridge = there.filter((s) => s.left !== f.edge && s.right !== f.edge);
      if (there.length !== 3 || ridge.length !== 1) continue;
      const back = nodes[ridge[0].a === tip ? ridge[0].b : ridge[0].a];
      const here = nodes[tip];
      const a = nodes[f.ring[0]];
      const { u, inn } = line[f.edge];
      const run = Math.hypot(here.x - back.x, here.z - back.z) || 1;
      const d: XZ = [(here.x - back.x) / run, (here.z - back.z) / run];
      const toward = -(d[0] * inn[0] + d[1] * inn[1]);
      if (toward < 0.8) continue;
      const s = here.t / toward;
      const tipTo: Node = { x: here.x + d[0] * s, z: here.z + d[1] * s, t: here.t + ((here.t - back.t) / run) * s };
      const wide = Math.hypot(nodes[f.ring[1]].x - a.x, nodes[f.ring[1]].z - a.z);
      const along = ((tipTo.x - a.x) * u[0] + (tipTo.z - a.z) * u[1]) / wide;
      if (along < 0.15 || along > 0.85 || tipTo.t < here.t * 0.8) continue;
      nodes[tip] = tipTo;
      f.gable = true;
    }

  // Which seams stand up and which lie in: on a ridge or a hip, the lower
  // of the two slopes is the roof; in a valley, the higher.
  const rise = (e: number, x: number, z: number) => x * line[e].inn[0] + z * line[e].inn[1] - line[e].c;
  const centre = (e: number): XZ => {
    const r = faces[e].ring;
    return [r.reduce((s, k) => s + nodes[k].x, 0) / r.length, r.reduce((s, k) => s + nodes[k].z, 0) / r.length];
  };
  seams = seams.filter((s) => !faces[s.left].gable && !faces[s.right].gable);
  const point = (k: number) => ({ x: nodes[k].x, z: nodes[k].z, up: nodes[k].t });
  return {
    faces: faces.map((f) => ({ edge: flip ? (2 * n - 2 - f.edge) % n : f.edge, pts: f.ring.map(point), gable: f.gable })),
    seams: seams.map((s) => {
      const [mx, mz] = [(nodes[s.a].x + nodes[s.b].x) / 2, (nodes[s.a].z + nodes[s.b].z) / 2];
      const [cx, cz] = centre(s.left);
      const l = Math.hypot(cx - mx, cz - mz) || 1;
      const [x, z] = [mx + ((cx - mx) / l) * 0.05, mz + ((cz - mz) / l) * 0.05];
      return { a: point(s.a), b: point(s.b), kind: rise(s.left, x, z) <= rise(s.right, x, z) + 1e-6 ? "ridge" : "valley" };
    }),
  };
}
