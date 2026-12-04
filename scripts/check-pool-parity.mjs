#!/usr/bin/env node
// Checks the dashboard's pool builder (src/lib/pool) against
// src/lib/pool/pool-parity.json — the same pools the headset app builds in
// Test/TestTests/PoolParityTests.swift (Verde-Vision repo).
//
// The headset is the reference here: its pool builder came first, and a pool
// drawn at the desk has to be the pool that's built in the yard. So the
// `expect`s are written by the app's test (see the fixture's `about`), never
// by this script; when a rule changes, change it in both and regenerate there,
// then copy the file here.
//
//   npm run check:pools
//
// The app works in 32-bit floats and draws outlines with CoreGraphics; this
// uses 64-bit and polygon-clipping. So numbers match to a couple of
// millimetres, and an outline matches if it's the same shape (every point
// within 5 mm of the other, the same area) even when its points are
// numbered differently.

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, { alias: { "@": join(root, "src") } });
const lib = (f) => jiti.import(join(root, "src/lib/pool", f));
const design = await lib("design.ts");
const shapes = await lib("shapes.ts");
const build = await lib("build.ts");
const recipe = await lib("recipe.ts");
const { PoolPlacement } = await lib("placement.ts");

const FIXTURE = join(root, "src/lib/pool/pool-parity.json");
const fixture = JSON.parse(readFileSync(FIXTURE, "utf8"));

// ── Running a case, as PoolParityTests runs it ────────────────────────────

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function start(c) {
  if (c.pool) return structuredClone(c.pool);
  const s = c.start;
  const pool = shapes.placed(s.shape, s.at, s.height, s.turn, s.size ?? undefined, uid(1));
  return { ...pool, vertices: pool.vertices.map((v, k) => ({ ...v, id: uid(100 + k) })) };
}

function apply(op, pool, log) {
  const placement = () => PoolPlacement.make(pool);
  const at = (id) => (pool.features ?? []).findIndex((f) => f.id === id);
  const withFeature = (i, f) => ({ ...pool, features: pool.features.map((g, k) => (k === i ? f : g)) });
  switch (op.op) {
    case "add": {
      const p = placement();
      if (!p) { log.push("add: no pool"); return pool; }
      const from = PoolPlacement.start(op.kind, pool, p.wall);
      const f = design.newFeature(op.kind, op.shape, [from.p[0] + p.centre[0], from.p[1] + p.centre[1]], op.id);
      const set = p.settle(f, from.s, pool.features ?? []);
      if (!set) { log.push(`add ${op.kind}: no room`); return pool; }
      log.push(`add ${op.kind}: ${set.landing.note}`);
      return { ...pool, features: [...(pool.features ?? []), set.f] };
    }
    case "tune": {
      const p = placement();
      const i = at(op.id);
      if (!p || i < 0) { log.push("tune: nothing"); return pool; }
      const f = p.resettled({ ...pool.features[i], ...op.set });
      const other = p.blocker(f, pool.features);
      if (other) { log.push(`tune: runs into the ${other.kind}`); return pool; }
      log.push("tune: ok");
      return withFeature(i, f);
    }
    case "slide": {
      const p = placement();
      const i = at(op.id);
      if (!p || i < 0) { log.push("slide: nothing"); return pool; }
      const set = p.settle(pool.features[i], op.raw, pool.features);
      if (!set) { log.push("slide: no room"); return pool; }
      log.push(`slide: ${set.landing.note}`);
      return withFeature(i, set.f);
    }
    case "floor": return { ...pool, floor: { ...(pool.floor ?? design.newFloor()), ...op.set } };
    case "finish": return { ...pool, finish: { ...(pool.finish ?? design.newFinish()), ...op.set } };
    case "edge": return { ...pool, edge: op.to };
    case "swap": {
      const p = placement();
      if (!p || !pool.floor) return pool;
      const e = PoolPlacement.ends(pool, p.wall);
      const spot = (q) => design.spotOf([q[0] + p.centre[0], q[1] + p.centre[1]]);
      return { ...pool, floor: { ...pool.floor, shallowAt: spot(e.deep.p), deepAt: spot(e.shallow.p) } };
    }
    case "move": return shapes.moved(pool, op.by);
    case "raise": return shapes.raised(pool, op.by);
    case "rotate": return shapes.rotatedBy(pool, op.by);
    case "resize": return shapes.resized(pool, op.width, op.feet);
    case "reshape": return shapes.reshaped(pool, op.to);
    case "put":
    case "square": {
      const after = op.after != null ? pool.vertices[op.after].id : undefined;
      const id = op.index != null ? pool.vertices[op.index].id : op.id;
      const q = op.op === "square" ? shapes.squared(pool, op.at, id, after) : op.at;
      return shapes.put(pool, id, q, after);
    }
    case "height":
      return { ...pool, vertices: pool.vertices.map((v, k) => (k === op.index ? { ...v, positionY: op.y } : v)) };
    case "datum": return { ...pool, datumVertexID: pool.vertices[op.index].id };
    case "refit": return shapes.refit(pool);
    default: throw new Error(`unknown op ${op.op}`);
  }
}

/** Everything the headset wrote down about the pool, worked out here. */
function expect(pool, log) {
  const names = new Map(pool.vertices.map((v, k) => [v.id, `v${k}`]));
  const named = (id) => (id ? names.get(id) ?? "?" : null);
  const out = {
    recipe: {
      ...pool,
      vertices: pool.vertices.map((v, k) => ({ ...v, id: `v${k}` })),
      datumVertexID: named(pool.datumVertexID),
      features: pool.features?.map((f) => ({ ...f, corner: named(f.corner) })),
    },
    extent: recipe.extent(pool),
    areaSquareFeet: recipe.areaSquareFeet(pool),
    longTurn: shapes.longTurn(pool),
    edgeMiddles: pool.vertices.map((_, i) => shapes.middleOfEdge(pool, i)),
    upload: build.uploadFields(pool),
    log,
  };
  const p = PoolPlacement.make(pool);
  if (p) {
    const e = PoolPlacement.ends(pool, p.wall);
    out.wall = { length: p.wall.length, corners: p.wall.corners.map((c) => ({ vertex: named(c.id), s: c.s, convex: c.convex })) };
    out.floor = {
      direction: p.floor.direction,
      shallowest: p.floor.shallowest,
      deepest: p.floor.deepest,
      run: p.floor.run,
      runPerDrop: p.floor.runPerDrop(),
      ends: [{ p: e.shallow.p, s: e.shallow.s }, { p: e.deep.p, s: e.deep.s }],
    };
    out.features = (pool.features ?? []).map((f) => {
      const fr = p.frame(f);
      const st = p.steps(f);
      const sp = p.span(f);
      return {
        id: f.id,
        place: p.place(f),
        summary: p.summary(f),
        span: [sp.from, sp.to],
        steps: { count: st.count, rise: st.rise, depth: st.depth },
        frame: { p: fr.p, s: fr.s, edge: fr.edge, corner: named(fr.corner?.id) },
        tops: p.layers(f).map((l) => l.top),
        resettled: p.resettled(f),
      };
    });
  }
  return out;
}

// ── Comparing ─────────────────────────────────────────────────────────────

const NUMBER = 2e-3;
const RING = 5e-3;

const isPoint = (v) => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number");
const isRing = (v) => Array.isArray(v) && v.length >= 3 && v.every(isPoint);
const area = (r) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

function toSegment(q, a, b) {
  const ex = b[0] - a[0], ez = b[1] - a[1];
  const l2 = ex * ex + ez * ez;
  const t = l2 > 1e-12 ? Math.min(Math.max(((q[0] - a[0]) * ex + (q[1] - a[1]) * ez) / l2, 0), 1) : 0;
  return Math.hypot(q[0] - a[0] - ex * t, q[1] - a[1] - ez * t);
}
/** How far the furthest point of `a` is from the outline `b`. */
const furthest = (a, b) => Math.max(...a.map((q) => Math.min(...b.map((p, i) => toSegment(q, p, b[(i + 1) % b.length])))));

/** Two outlines are the same if each lies along the other and they hold the same ground. */
function sameShape(x, y) {
  const h = Math.max(furthest(x, y), furthest(y, x));
  const ax = Math.abs(area(x));
  const ay = Math.abs(area(y));
  return h <= RING && Math.abs(ax - ay) <= Math.max(0.005 * ay, 1e-3) ? null : `off by ${(h * 1000).toFixed(1)} mm, area ${ax.toFixed(3)} vs ${ay.toFixed(3)}`;
}

function differences(a, b, path = "") {
  if (a == null && b == null) return [];
  if (isRing(a) && isRing(b)) {
    const exact = a.length === b.length && a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) <= NUMBER);
    if (exact) return [];
    const why = sameShape(a, b);
    return why ? [`${path}: outline ${why} (${a.length} points, expected ${b.length})`] : [];
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return [`${path}: ${a.length} items, expected ${b.length}`];
    return a.flatMap((x, i) => differences(x, b[i], `${path}[${i}]`));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    return keys.flatMap((k) => differences(a[k], b[k], `${path}.${k}`));
  }
  if (typeof a === "number" && typeof b === "number") {
    const scale = Math.max(1, Math.abs(b) / 100);
    // Rounded to the cent from a 32-bit area, it can fall either side.
    const cents = path.endsWith("waterSquareFeet") ? 0.0101 : 0;
    return Math.abs(a - b) <= Math.max(NUMBER * scale, cents) ? [] : [`${path}: ${a}, expected ${b}`];
  }
  // Booleans the headset wrote as numbers.
  if (typeof a === "boolean" && typeof b === "number") return Number(a) === b ? [] : [`${path}: ${a}, expected ${b}`];
  return a === b ? [] : [`${path}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`];
}

// ── The run ───────────────────────────────────────────────────────────────

let failed = 0;
const report = (name, wrong) => {
  if (!wrong.length) return console.log(`ok     ${name}`);
  failed++;
  console.log(`FAIL   ${name}  (${wrong.length})`);
  for (const w of wrong.slice(0, 12)) console.log(`         ${w}`);
};

for (const s of fixture.shapes) {
  const got = shapes.shapePoints(s.shape, s.size ?? undefined);
  report(`shape ${s.shape}${s.size ? ` ${s.size.join("×")}` : ""}`, differences(JSON.parse(JSON.stringify(got)), s.expect));
}

for (const c of fixture.cases) {
  let pool = start(c);
  const log = [];
  let crash = null;
  try {
    for (const op of c.ops ?? []) pool = apply(op, pool, log);
  } catch (e) {
    crash = e;
  }
  if (crash) { report(c.name, [`threw: ${crash.stack ?? crash}`]); continue; }
  // As the file would hold it.
  const got = JSON.parse(JSON.stringify(expect(pool, log)));
  report(c.name, differences(got, c.expect));
}

// The headset checks its own copy; they must be the same file.
const appCopy = join(process.env.HOME ?? "", "Verde-Vision/Test/TestTests/pool-parity.json");
if (existsSync(appCopy) && readFileSync(appCopy, "utf8") !== readFileSync(FIXTURE, "utf8")) {
  failed++;
  console.log(`FAIL   the app's copy differs: ${appCopy}`);
}
console.log(failed ? `${failed} failed` : "every pool parity case passes");
process.exit(failed ? 1 : 0);
