// Plants coming up out of the ground: each from its own plan mark, the low
// ones first and the trees last and slowest, in a ripple from the front of
// the view to the back. One planted later comes up the moment it's placed.

import { PLANTS_AT, RISEN } from "./light/rise";

type Sprout = { start: number; dur: number; down?: boolean };
export type Growth = { of: Map<string, Sprout>; seen: Set<string> | null; until: number; /** The yard under them, building itself or going back. */ yard?: { start: number; down?: boolean } };
export const newGrowth = (): Growth => ({ of: new Map(), seen: null, until: 0 });

/** A little past full size and back: it springs up rather than inflating. */
const spring = (u: number) => 1 + 2.1 * (u - 1) ** 3 + 1.1 * (u - 1) ** 2;

/** How much of itself a plant is, 0 to 1 (a little over on the way). */
export function upOf(g: Growth, id: string, now: number): number {
  const s = g.of.get(id);
  if (!s) return 1;
  const u = (now - s.start) / s.dur;
  if (s.down) return u <= 0 ? 1 : u >= 1 ? 0 : (1 - u) * (1 - u);
  return u <= 0 ? 0 : u >= 1 ? 1 : Math.max(0, spring(u));
}

/** The yard and every plant up from nothing, from `start`. */
export function sproutAll(g: Growth, list: { id: string; tall: number; far: number }[], start: number) {
  // The yard builds itself under them, and they come up once it's laid.
  g.yard = { start };
  g.until = start + RISEN * 1000;
  const tallest = Math.max(1, ...list.map((p) => p.tall));
  g.of.clear();
  for (const p of list) {
    const t = Math.sqrt(Math.min(1, p.tall / tallest));
    sprout(g, p.id, start + PLANTS_AT * 1000 + p.far * 480 + t * 400, 450 + t * 400);
  }
}
export function sprout(g: Growth, id: string, start: number, dur: number) {
  g.of.set(id, { start, dur });
  g.until = Math.max(g.until, start + dur);
}
/** Back to the plan's lines in this many milliseconds. */
const DOWN = 820;
/** How many seconds into building itself the yard is. */
export function risenBy(g: Growth, now: number): number {
  if (!g.yard) return RISEN;
  const t = Math.max(0, now - g.yard.start);
  return g.yard.down ? RISEN * 0.8 * Math.max(0, 1 - t / DOWN) : t / 1000;
}
/** All of it there, at once. */
export function finish(g: Growth) {
  g.of.clear();
  g.yard = undefined;
  g.until = 0;
}

/** Every plant back into its mark. */
export function sinkAll(g: Growth, list: { id: string; far: number }[], start: number) {
  g.of.clear();
  g.until = Infinity;
  g.yard = { start: start + 60, down: true };
  for (const p of list) g.of.set(p.id, { start: start + (1 - p.far) * 160, dur: 300, down: true });
}
