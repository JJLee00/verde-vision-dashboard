// Pools between the desk and the headset (Dec 2026). Pure; no database.
//
// A pool travels whole, like a surface: it's a recipe (PoolArea in the app),
// and patching it field by field would be a diff for both sides to get
// exactly right. The last publish of a pool wins, from either side.
//
// The hard part is the headsets that can't take a pool from the desk: App
// Store 1.0 (no pool builder) and 1.1 (a builder, but no pools in office
// edits). They still upload their whole design when a designer leaves a
// project, and that upload knows nothing of the desk's pools. Taken as it
// comes, it would delete every pool built at the desk and undo every desk
// edit to one of theirs. So an upload is only trusted with pools when it
// says it syncs them (`pools_sync`), and the rest are merged:
//
//   - a pool changed at the desk (`deskEdit`) stays as the desk left it.
//     That headset was never sent the change, so its copy is older, however
//     late it arrives;
//   - a pool deleted at the desk (`poolsRemoved`) stays deleted;
//   - the headset's own pools come and go with it, as they always have;
//   - after it walks the corner walk, the plan's pools are placed through
//     its fit here, since it won't place them.
//
// A headset that syncs pools uploads without `pools_sync` too, while its
// pools aren't yet in step with the desk's, and is merged the same way —
// except that it digs the plan's pools itself (its walk says so with
// `poolIDs`), so one it deleted isn't dug again here.
//
// A headset that syncs pools says which version it last took them at
// (`pools_since`), apart from its plants' — a 1.1 build moves the plants'
// on without taking a pool. One that never has, an older build updated, is
// sent every pool the desk has touched (`catchUpPools`). Its next upload
// brings them back without `deskEdit`, which is what marks them delivered.

import type { PoolAreaJSON, ProjectFileJSON } from "@/lib/viewer/types";
import type { WalkFit } from "@/lib/site-plan/placed";
import { canonical } from "@/lib/canonical";
import type { PoolRecipe } from "./design";
import { uploadFields } from "./build";
import { poolOf } from "./parse";
import { carried } from "./shapes";
import type { XZ } from "./geom";

/* ── Between the plan and the yard ───────────────────────────────── */

const toLocal = (fit: WalkFit, [gx, gz]: XZ): XZ => {
  const c = Math.cos(fit.rotation);
  const s = Math.sin(fit.rotation);
  return [c * gx - s * gz + fit.tx, s * gx + c * gz + fit.tz];
};

const toPlan = (fit: WalkFit, [lx, lz]: XZ): XZ => {
  const c = Math.cos(fit.rotation);
  const s = Math.sin(fit.rotation);
  const dx = lx - fit.tx;
  const dz = lz - fit.tz;
  return [c * dx + s * dz, c * dz - s * dx];
};

/** A pool in the yard, on the plan: every point, and everything on its wall,
 *  back through the walk's fit, and turned with it. Heights are left alone. */
export const poolOnPlan = (pool: PoolRecipe, fit: WalkFit): PoolRecipe =>
  carried(pool, (p) => toPlan(fit, p), -fit.rotation);

/** A pool on the plan, in the yard (OutlinePlacer.pools in the app): the
 *  same, the other way. Heights come from `height`, and each corner is
 *  left for the headset to measure — a desk can't see the ground. */
export function poolInYard(pool: PoolRecipe, fit: WalkFit, height: (p: XZ) => number): PoolRecipe {
  const out = carried(pool, (p) => toLocal(fit, p), fit.rotation);
  return {
    ...out,
    vertices: out.vertices.map((v) => ({ ...v, positionY: height([v.positionX, v.positionZ]), heightPending: true })),
  };
}

/* ── What a pool is ──────────────────────────────────────────────── */

/** A stored pool's recipe, or null for one that can't be read. */
export function recipeOf(pool: PoolAreaJSON): PoolRecipe | null {
  const r = poolOf(pool);
  return typeof r === "string" ? null : r;
}

/** Whether two pools are the same pool: the recipe, never what's derived
 *  from it (estimate, cover, sheet) or the desk's mark. Numbers match to a
 *  micrometre (or a microradian), so a pool carried to the yard and back
 *  through the fit is still the same pool. */
export function sameRecipe(a: PoolAreaJSON | PoolRecipe, b: PoolAreaJSON | PoolRecipe): boolean {
  const ra = poolOf(a);
  const rb = poolOf(b);
  if (typeof ra === "string" || typeof rb === "string") return canonical(a) === canonical(b);
  return nearly(ra, rb);
}

/** The same JSON, numbers within `eps`. */
function nearly(a: unknown, b: unknown, eps = 1e-6): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= eps;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => nearly(v, b[i], eps));
  const ka = Object.keys(a as object).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b as object).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => nearly((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], eps));
}

/** A recipe as a stored pool: with the estimate, cover and sheet the
 *  headset uploads with one, worked out here the same way. */
export const storedPool = (pool: PoolRecipe): PoolAreaJSON => ({ ...pool, ...uploadFields(pool) }) as PoolAreaJSON;

/** A design with its pools set — the key left out when there are none, as
 *  the headset leaves it, so an unchanged design compares as unchanged. A
 *  deletion is only remembered while no pool by that id stands. */
function withPools(design: ProjectFileJSON, pools: PoolAreaJSON[], removed: string[] = []): ProjectFileJSON {
  const out: ProjectFileJSON = { ...design };
  delete out.pools;
  delete out.poolsRemoved;
  const standing = new Set(pools.map((p) => p.id));
  const gone = [...new Set(removed)].filter((id) => !standing.has(id));
  if (pools.length) out.pools = pools;
  if (gone.length) out.poolsRemoved = gone;
  return out;
}

/* ── Publishing at the desk ──────────────────────────────────────── */

/**
 * A design the desk is publishing, its pools marked: every pool added or
 * changed since the published design is `deskEdit`, with its estimate,
 * cover and sheet worked out again; one left as it was is kept exactly as
 * stored, mark and all; one taken away is remembered in `poolsRemoved`.
 */
function retainMaterial(previous: PoolAreaJSON | undefined, incoming: PoolAreaJSON): PoolAreaJSON {
  if (!previous) return incoming;
  const old = recipeOf(previous)?.finish;
  const next = recipeOf(incoming);
  if (!old?.materialVersion || !next || next.finish?.materialVersion != null) return incoming;
  if (next.finish && next.finish.border !== old.border) return incoming;
  // An older editor cannot express a material reset. New editors always
  // write the version, even when switching back to a classic border.
  return { ...incoming, finish: {
    ...(next.finish ?? old), materialVersion:old.materialVersion,
    copingID:old.copingID, copingProfile:old.copingProfile,
  }} as PoolAreaJSON;
}

export function stampDeskPools(previous: ProjectFileJSON | null, next: ProjectFileJSON): ProjectFileJSON {
  const before = new Map((previous?.pools ?? []).map((p) => [p.id, p]));
  const pools = (next.pools ?? []).map((p) => {
    const was = before.get(p.id);
    p = retainMaterial(was, p);
    if (was && sameRecipe(was, p)) return was;
    const r = recipeOf(p);
    // One this can't read can't be priced or drawn again either: it goes
    // through as it came.
    return r ? { ...storedPool(r), deskEdit: true } : p;
  });
  const removed = [...(previous?.poolsRemoved ?? []), ...(next.poolsRemoved ?? []), ...before.keys()];
  return withPools(next, pools, removed);
}

/* ── An upload from a headset ────────────────────────────────────── */

/**
 * An upload from a headset that syncs pools: its pools are the yard's, as
 * it found them after taking the desk's. Only the desk's deletions are
 * carried over, for a headset that has yet to hear of them.
 */
export function poolAwareUpload(previous: ProjectFileJSON | null, upload: ProjectFileJSON): ProjectFileJSON {
  const before = new Map(previous?.pools?.map(p => [p.id,p]));
  return withPools(upload, (upload.pools ?? []).map(p => retainMaterial(before.get(p.id),p)), previous?.poolsRemoved ?? []);
}

/**
 * An upload from a headset that doesn't sync pools, merged with the design
 * it replaces (see the top of this file). `planPools` are the site plan's,
 * placed here when the upload has walked the plan into the yard and nothing
 * else has placed them; `ground` is the height to start each corner at.
 */
export function poolBlindUpload(
  previous: ProjectFileJSON | null,
  upload: ProjectFileJSON,
  planPools: PoolRecipe[] = [],
  ground: (p: XZ) => number = () => upload.outlinePlacement?.padHeight ?? 0
): ProjectFileJSON {
  const removed = new Set(previous?.poolsRemoved ?? []);
  const theirs = new Map((upload.pools ?? []).map((p) => [p.id, p]));
  const out: PoolAreaJSON[] = [];
  const known = new Set<string>();
  for (const was of previous?.pools ?? []) {
    known.add(was.id);
    if (was.deskEdit) {
      out.push(was);
      continue;
    }
    const now = theirs.get(was.id);
    if (now) out.push(retainMaterial(was, now));
  }
  for (const p of upload.pools ?? []) {
    if (!known.has(p.id) && !removed.has(p.id)) out.push(p);
  }

  // A walk that recorded the plan's pools dug them itself.
  const fit = Array.isArray(upload.outlinePlacement?.poolIDs) ? null : fitOf(upload);
  if (fit) {
    const placed = new Set(out.map((p) => p.id));
    for (const p of planPools) {
      if (placed.has(p.id) || removed.has(p.id)) continue;
      out.push({ ...storedPool(poolInYard(p, fit, ground)), deskEdit: true });
    }
  }
  return withPools(upload, out, [...removed]);
}

/** The walk's fit, as an upload records it. */
function fitOf(design: ProjectFileJSON): WalkFit | null {
  const p = design.outlinePlacement;
  if (!p || p.rotation == null || p.translationX == null || p.translationZ == null) return null;
  return { rotation: p.rotation, tx: p.translationX, tz: p.translationZ };
}

/* ── What a headset is sent ──────────────────────────────────────── */

/** Pools change whole. `added` may name a pool the headset has an older
 *  copy of — one the desk changed while it couldn't take pools — and
 *  replaces it. */
export type PoolChanges = {
  removed: string[];
  updated: PoolAreaJSON[];
  added: PoolAreaJSON[];
};

export const EMPTY_POOLS: PoolChanges = { removed: [], updated: [], added: [] };

/** What changed in the pools between two versions, by pool id. */
export function diffPools(base: ProjectFileJSON | null, next: ProjectFileJSON | null): PoolChanges {
  const before = new Map((base?.pools ?? []).map((p) => [p.id, p]));
  const after = new Map((next?.pools ?? []).map((p) => [p.id, p]));
  const removed = [...before.keys()].filter((id) => !after.has(id));
  const updated: PoolAreaJSON[] = [];
  const added: PoolAreaJSON[] = [];
  for (const [id, pool] of after) {
    const was = before.get(id);
    if (!was) added.push(pool);
    else if (!sameRecipe(was, pool)) updated.push(pool);
  }
  return { removed, updated, added };
}

/** What a headset that has never taken pools from here is sent: every pool
 *  the desk has added or changed and no pool-aware headset has uploaded
 *  since, and every pool the desk deleted. Its own pools it already has. */
export function catchUpPools(current: ProjectFileJSON | null): PoolChanges {
  return {
    removed: current?.poolsRemoved ?? [],
    updated: [],
    added: (current?.pools ?? []).filter((p) => p.deskEdit),
  };
}
