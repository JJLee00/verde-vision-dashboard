#!/usr/bin/env node
// Checks how a house's looks are kept (src/lib/house/look.ts): its doors
// through a reshape, what's stored read back, and an upload from a headset,
// which knows nothing of them.
//
//   npm run check:house-looks

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, { alias: { "@": join(root, "src") } });
const L = await jiti.import(join(root, "src/lib/house/look.ts"));
const versions = await jiti.import(join(root, "src/lib/versions.ts"));
const plans = await jiti.import(join(root, "src/lib/site-plan/plan.ts"));

let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok    " : "FAIL  "} ${name}${ok ? "" : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};
const ID = "00000000-0000-4000-8000-00000000000a";
const look = { roof: "hip", tile: "#a25d42", wall: "#e2c098", openings: [{ kind: "door", wall: 0, at: 3 }] };
const looks = { [ID]: look };

// ── Walls ─────────────────────────────────────────────────────────────────
const box = [[0, 0], [10, 0], [10, 8], [0, 8]];
const spot = (ring, o) => {
  const w = L.wallsOf(ring)[o.wall];
  return [w.a[0] + w.u[0] * o.at, w.a[1] + w.u[1] * o.at].map((v) => Math.round(v * 100) / 100);
};
check("a box has four walls, whichever way it was traced", L.wallsOf(box).length === 4 && L.wallsOf([...box].reverse()).length === 4);
check("a corner along a straight wall isn't one", L.wallsOf([[0, 0], [5, 0], [10, 0], [10, 8], [0, 8]]).length === 4);
check("every wall faces out", L.wallsOf(box).every((w) => {
  const [x, z] = [(w.a[0] + w.b[0]) / 2 + w.out[0], (w.a[1] + w.b[1]) / 2 + w.out[1]];
  return x < 0 || x > 10 || z < 0 || z > 8;
}));
for (const wall of [0, 1, 2, 3]) {
  // A wing taken out of one corner: two more walls, and the rest renumbered.
  const notched = [[0, 0], [10, 0], [10, 5], [6, 5], [6, 8], [0, 8]];
  const was = { ...look, openings: [{ kind: "door", wall, at: 2 }] };
  const now = L.carryLook(was, box, notched);
  const [a, b] = [spot(box, was.openings[0]), now.openings[0] && spot(notched, now.openings[0])];
  const cut = a[0] > 6 && a[1] > 5;
  check(`a door on wall ${wall + 1} ${cut ? "goes to what's left of its wall" : "stays where it was"} when the house is notched`, !!b && (cut ? b[0] === 10 && b[1] === 5 : b[0] === a[0] && b[1] === a[1]), [a, b]);
  check("  and it still stands, inside its wall", L.standing(L.wallsOf(notched), now.openings).length === 1);
}
check("moved whole, its doors are untouched", L.carryLook(look, box, box.map(([x, z]) => [x + 4, z - 2])) === look);

// ── Fitting ───────────────────────────────────────────────────────────────
const wall = L.wallsOf(box).find((w) => w.len === 10);
check("a door past the corner is brought back onto the wall", L.fitOpening(wall, [], "door", 12) === 10 - 0.28 - 0.46);
check("two openings never overlap", Math.abs(L.fitOpening(wall, [{ kind: "slider", wall: 0, at: 3 }], "slider", 3.4) - 3) >= 2.44 + 0.2 - 1e-9);
check("a garage door doesn't go on a short wall", L.fitOpening({ ...wall, len: 4 }, [], "garage", 2) === null);

// ── Reading ───────────────────────────────────────────────────────────────
check("what's saved reads back the same", JSON.stringify(L.parseLooks(looks)) === JSON.stringify(looks));
check("Swift's upper-case ids find the same house", L.lookOf(L.parseLooks({ [ID.toUpperCase()]: look }), ID.toUpperCase()).roof === "hip");
check("junk is dropped, not thrown", L.parseLooks("x") === undefined && L.parseLooks({ a: 1, [ID]: null }) === undefined && L.parseLooks({ [ID]: { roof: "dome", tile: "red", openings: [{ kind: "moat" }, null, { kind: "door", wall: -1, at: 0 }] } })[ID].openings.length === 0);

// ── Uploads ───────────────────────────────────────────────────────────────
const yard = (extra = {}) => ({ projectName: "Yard", placements: [], featurePolygons: [], ...extra });
const placed = { outlinePlacement: { rotation: 0, translationX: 0, translationZ: 0, padHeight: 0 } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
check("an ordinary upload keeps the project's looks", same(L.keepLooks(yard({ houseLooks: looks }), yard(), undefined).houseLooks, looks));
check("the walk's upload takes the plan's", same(L.keepLooks(yard(), yard(placed), looks).houseLooks, looks));
check("a first upload that's already walked takes the plan's", same(L.keepLooks(null, yard(placed), looks).houseLooks, looks));
const other = { [ID]: { ...look, roof: "gable" } };
check("once walked, the project's win over the plan's", same(L.keepLooks(yard({ ...placed, houseLooks: other }), yard(placed), looks).houseLooks, other));
check("cleared after the walk, they stay cleared", same(L.keepLooks(yard({ ...placed, houseLooks: {} }), yard(placed), looks).houseLooks, {}));
check("with none anywhere, the design is as it was sent", !("houseLooks" in L.keepLooks(null, yard(), undefined)));
check("a headset can't send its own", !("houseLooks" in L.keepLooks(null, yard({ houseLooks: looks }), undefined)));
check("looks alone aren't a new version", versions.sameDesign(yard({ houseLooks: looks }), yard()) && !versions.sameDesign(yard({ houseLooks: looks }), yard({ placements: [{}] })));
check("looks alone send a headset nothing", versions.isEmptyChangeSet(versions.diffDesign(yard(), yard({ houseLooks: looks }))));

// ── The plan ──────────────────────────────────────────────────────────────
{
  const house = { id: ID, type: "House", shape: "area", points: box };
  const draft = { address: "", frame: { cx: 5, cz: 5, halfWidth: 30, halfHeight: 20 }, boundary: [[-5, -5], [20, -5], [20, 20], [-5, 20]], features: [house], houseLooks: { ...looks, "00000000-0000-4000-8000-00000000000b": look } };
  let plan = null;
  try {
    plan = plans.parseDraft(draft);
  } catch (e) {
    check("a plan with a dressed house is read", false, String(e));
  }
  if (plan) check("a plan keeps the looks of the houses on it, and no others", same(plan.houseLooks, looks), plan.houseLooks);
}

if (failed) {
  console.error(`\n${failed} house look check${failed === 1 ? "" : "s"} failed`);
  process.exit(1);
}
console.log("\nevery house look check passes");
