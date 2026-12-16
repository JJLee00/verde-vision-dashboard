#!/usr/bin/env node
// Checks how pools pass between the desk and the headset (src/lib/pool/sync.ts):
// a desk publish, an upload from a headset that syncs pools and from one that
// doesn't (App Store 1.0 / 1.1), what a headset is sent, and the Design tab's
// round trip through the walk's fit.
//
//   npm run check:pool-sync

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, { alias: { "@": join(root, "src") } });
const sync = await jiti.import(join(root, "src/lib/pool/sync.ts"));
const shapes = await jiti.import(join(root, "src/lib/pool/shapes.ts"));
const edit = await jiti.import(join(root, "src/lib/pool/edit.ts"));
const versions = await jiti.import(join(root, "src/lib/versions.ts"));
const design = await jiti.import(join(root, "src/lib/site-plan/design.ts"));

let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok    " : "FAIL  "} ${name}${ok ? "" : `  ${detail}`}`);
  if (!ok) failed++;
};

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`.toUpperCase();
/** A finished pool with steps, its middle at `at`. */
function pool(n, at, shape = "rectangle") {
  let p = edit.readied(shapes.placed(shape, at, 0, 0.2, undefined, uid(n)));
  delete p.reached;
  const s = edit.addFeature(p, "steps", "straight");
  if ("pool" in s) p = s.pool;
  return p;
}
const stored = (p) => sync.storedPool(p);
const ids = (d) => (d?.pools ?? []).map((p) => p.id);
const fit = { rotation: 0.35, tx: 3, tz: -2 };
const walked = (pools, extra = {}) => ({
  projectName: "Yard",
  placements: [],
  ...(pools.length ? { pools } : {}),
  outlinePlacement: { rotation: fit.rotation, translationX: fit.tx, translationZ: fit.tz, padHeight: 0.4 },
  ...extra,
});

// ── Between the plan and the yard ─────────────────────────────────────────
{
  const p = pool(1, [4, 6], "kidney");
  const yard = sync.poolInYard(p, fit, () => 0.25);
  const back = sync.poolOnPlan(yard, fit);
  check("a pool to the yard and back is the same pool", sync.sameRecipe(
    { ...back, vertices: back.vertices.map((v) => ({ ...v, positionY: p.vertices[0].positionY, heightPending: undefined })) },
    p,
  ));
  check("in the yard, every corner waits on a measured height", yard.vertices.every((v) => v.heightPending === true && v.positionY === 0.25));
  check("in the yard, it's turned with the fit", Math.abs((yard.turn ?? 0) - ((p.turn ?? 0) + fit.rotation)) < 1e-9);
  const f0 = p.features[0];
  const fy = yard.features[0];
  const want = [Math.cos(0.35) * f0.at.x - Math.sin(0.35) * f0.at.z + 3, Math.sin(0.35) * f0.at.x + Math.cos(0.35) * f0.at.z - 2];
  check("its steps go with it", Math.hypot(fy.at.x - want[0], fy.at.z - want[1]) < 1e-9);
}

// ── A desk publish ────────────────────────────────────────────────────────
{
  const a = stored(pool(1, [0, 0]));
  const b = stored(pool(2, [12, 0]));
  const c = stored(pool(3, [0, 12]));
  const previous = walked([a, b, c]);
  const bMoved = shapes.moved(b, [1, 0]);
  const d = pool(4, [12, 12]);
  const next = sync.stampDeskPools(previous, walked([a, bMoved, d]));
  const byId = new Map(next.pools.map((p) => [p.id, p]));
  check("a pool left alone is kept exactly", byId.get(uid(1)) === a);
  check("a pool changed is the desk's", byId.get(uid(2)).deskEdit === true);
  check("…and priced and drawn again", byId.get(uid(2)).estimate != null && byId.get(uid(2)).sheet != null);
  check("a pool added is the desk's", byId.get(uid(4)).deskEdit === true);
  check("a pool taken away is remembered", JSON.stringify(next.poolsRemoved) === JSON.stringify([uid(3)]));
  const again = sync.stampDeskPools(next, next);
  check("publishing it again changes nothing", versions.sameDesign(again, next));
  const none = sync.stampDeskPools(walked([a]), walked([]));
  check("taking the last one away leaves no pools key", none.pools === undefined && none.poolsRemoved?.[0] === uid(1));
}

// ── An upload from a headset that doesn't sync pools (1.0 / 1.1) ─────────
{
  const mine = stored(pool(1, [0, 0])); // built in the headset
  const deskPool = { ...stored(pool(2, [12, 0])), deskEdit: true }; // built at the desk
  const deskEdited = { ...stored(shapes.moved(pool(3, [0, 12]), [0.5, 0])), deskEdit: true }; // theirs, changed at the desk
  const gone = uid(9); // deleted at the desk
  const previous = walked([mine, deskPool, deskEdited], { poolsRemoved: [gone] });

  const mineEdited = stored(shapes.moved(pool(1, [0, 0]), [2, 0]));
  const theirStale = stored(pool(3, [0, 12]));
  const resurrect = stored(pool(9, [20, 20]));
  const fresh = stored(pool(5, [20, 0]));
  const upload = walked([mineEdited, theirStale, resurrect, fresh]);
  const merged = sync.poolBlindUpload(previous, upload);
  const byId = new Map(merged.pools.map((p) => [p.id, p]));
  check("its own pool comes as it sends it", sync.sameRecipe(byId.get(uid(1)), mineEdited));
  check("a desk pool it never had stays", byId.get(uid(2)) === deskPool);
  check("a pool edited at the desk keeps the desk's edit", byId.get(uid(3)) === deskEdited);
  check("a pool deleted at the desk stays deleted", !byId.has(gone));
  check("a pool new on the headset is added", byId.has(uid(5)));
  check("the deletions are carried", merged.poolsRemoved?.[0] === gone);

  const dropped = sync.poolBlindUpload(walked([mine]), walked([]));
  check("its own pool deleted there is deleted", dropped.pools === undefined);
  const kept = sync.poolBlindUpload(walked([deskPool]), walked([]));
  check("a desk pool isn't deleted by an upload that never had it", kept.pools?.[0] === deskPool);
}

// ── After an older headset walks the plan into the yard ──────────────────
{
  const planPool = pool(6, [4, 6], "kidney");
  const upload = walked([]);
  const merged = sync.poolBlindUpload(null, upload, [planPool], () => 0.4);
  const placed = merged.pools?.[0];
  check("the plan's pools are placed here", placed?.id === uid(6) && placed.deskEdit === true);
  check("…through the walk's fit", sync.sameRecipe(sync.poolOnPlan(placed, fit), { ...planPool, vertices: planPool.vertices.map((v) => ({ ...v, positionY: 0.4, heightPending: true })) }));
  const again = sync.poolBlindUpload(merged, walked([]), [planPool], () => 0.4);
  check("placed once, not twice", again.pools.length === 1 && again.pools[0] === placed);
  const deleted = sync.poolBlindUpload(walked([], { poolsRemoved: [uid(6)] }), walked([]), [planPool]);
  check("not placed once deleted at the desk", deleted.pools === undefined);
  const selfDug = walked([], { outlinePlacement: { ...walked([]).outlinePlacement, poolIDs: [uid(6)] } });
  check("not placed for a headset that digs them itself", sync.poolBlindUpload(null, selfDug, [planPool]).pools === undefined);
  const notWalked = { ...walked([]) };
  delete notWalked.outlinePlacement;
  check("not placed before the walk", sync.poolBlindUpload(null, notWalked, [planPool]).pools === undefined);
}

// ── An upload from a headset that syncs pools ────────────────────────────
{
  const a = { ...stored(pool(1, [0, 0])), deskEdit: true };
  const previous = walked([a], { poolsRemoved: [uid(9), uid(8)] });
  const upload = walked([stored(pool(1, [0, 0])), stored(pool(5, [9, 0])), stored(pool(8, [0, 9]))]);
  const out = sync.poolAwareUpload(previous, upload);
  check("its pools are the yard's", JSON.stringify(ids(out)) === JSON.stringify([uid(1), uid(5), uid(8)]));
  check("its copy clears the desk's mark", out.pools[0].deskEdit === undefined);
  check("the desk's deletions are carried", out.poolsRemoved?.length === 1 && out.poolsRemoved[0] === uid(9));
  check("…but not one for a pool it uploads", !out.poolsRemoved.includes(uid(8)));
}

// ── What a headset is sent ────────────────────────────────────────────────
{
  const a = stored(pool(1, [0, 0]));
  const b = stored(pool(2, [12, 0]));
  const base = walked([a, b]);
  const next = walked([{ ...a, deskEdit: true }, b, stored(pool(3, [0, 12]))]);
  const d = sync.diffPools(base, next);
  check("a pool new since is sent as new", d.added.length === 1 && d.added[0].id === uid(3));
  check("a mark alone isn't a change", d.updated.length === 0);
  const desk = walked([{ ...a, deskEdit: true }, b], { poolsRemoved: [uid(7)] });
  const caught = sync.catchUpPools(desk);
  check("one that never took pools is sent the desk's", caught.added.length === 1 && caught.added[0].id === uid(1));
  check("…and the desk's deletions", JSON.stringify(caught.removed) === JSON.stringify([uid(7)]));
  check("…but not its own", !caught.added.some((p) => p.id === uid(2)));
  const gone = sync.diffPools(walked([a, b]), walked([b]));
  check("a pool deleted is sent as removed", JSON.stringify(gone.removed) === JSON.stringify([uid(1)]));
  const changes = versions.diffDesign(walked([a]), walked([stored(shapes.moved(a, [1, 0]))]));
  check("a change set names the pool", versions.summarize(changes) === "1 pool changed");
  check("…and a headset that can't take pools hears nothing", versions.isEmptyChangeSet(versions.withoutPools(changes)));
}

// ── The whole way round ──────────────────────────────────────────────────
{
  // The desk builds a pool after the walk and publishes it.
  const v1 = walked([]);
  const v2 = sync.stampDeskPools(v1, walked([stored(sync.poolInYard(pool(1, [4, 6]), fit, () => 0))]));
  // A 1.1 headset pulls (nothing it can take), then uploads without it.
  const v3 = sync.poolBlindUpload(v2, walked([]));
  check("1.1: the desk's pool survives its upload", ids(v3)[0] === uid(1));
  // Updated to 1.2, it has never taken pools: the pool comes, whichever
  // version it last saw — the one it wrote, or the desk's if it never
  // uploaded before the update.
  const pulled = sync.catchUpPools(v3);
  check("1.2: its first pull brings the pool", pulled.added[0]?.id === uid(1));
  check("1.2: …whether or not 1.1 uploaded first", sync.catchUpPools(v2).added[0]?.id === uid(1));
  // It uploads with the pool, as its own copy (no mark).
  const theirs = { ...pulled.added[0] };
  delete theirs.deskEdit;
  const v4 = sync.poolAwareUpload(v3, walked([theirs]));
  check("1.2: its upload is the yard, marked delivered", v4.pools[0].deskEdit === undefined);
  check("1.2: and nothing is left to send it", sync.diffPools(v4, v4).added.length === 0 && sync.catchUpPools(v4).added.length === 0);
}

// ── The Design tab, after the walk ────────────────────────────────────────
{
  const headsetPool = stored(sync.poolInYard(pool(1, [4, 6], "kidney"), fit, () => 0.3));
  headsetPool.vertices = headsetPool.vertices.map((v) => {
    const measured = { ...v };
    delete measured.heightPending;
    return measured;
  });
  const base = walked([headsetPool]);
  const d = design.designOnPlan(base, fit);
  check("a yard pool comes back as a recipe on the plan", d.pools.length === 1 && d.fixedPools.length === 0);
  const same = design.designFromPlan(base, fit, d.plants, d.surfaces, d.others, d.pools);
  check("untouched, it publishes nothing", !design.designChanged(base, same) && same.pools[0] === headsetPool);
  const movedOnPlan = shapes.moved(d.pools[0], [1.5, 0]);
  const moved = design.designFromPlan(base, fit, d.plants, d.surfaces, d.others, [movedOnPlan]);
  check("moved on the plan, it's a change", design.designChanged(base, moved));
  check("…its corners wait on the headset's measure", moved.pools[0].vertices.every((v) => v.heightPending === true));
  const f = d.pools[0].floor;
  const deeper = { ...d.pools[0], floor: { ...f, deep: f.deep + 0.3 } };
  const redone = design.designFromPlan(base, fit, d.plants, d.surfaces, d.others, [deeper]);
  check("made deeper in place, it's a change", design.designChanged(base, redone) && redone.pools[0] !== headsetPool);
  check("…and its corners keep their heights", redone.pools[0].vertices.every((v, i) => v.positionY === headsetPool.vertices[i].positionY && !v.heightPending));
  const published = sync.stampDeskPools(base, moved);
  const reread = design.designOnPlan(published, fit);
  const after = design.designFromPlan(published, fit, reread.plants, reread.surfaces, reread.others, [movedOnPlan]);
  check("once published, the same edit is nothing new", !design.designChanged(published, after));
  const gone = design.designFromPlan(base, fit, d.plants, d.surfaces, d.others, []);
  check("deleted on the plan, it's gone", gone.pools === undefined);
}

{
  const {stones,paving}=await jiti.import(join(root,"src/lib/pool/stone.ts"));
  const {buildYard}=await jiti.import(join(root,"src/lib/viewer/gl/yard.ts"));
  const {VSTRIDE}=await jiti.import(join(root,"src/lib/viewer/gl/mesh.ts"));
  const pts=[[0,0],[2,0],[2,2],[0,2]];
  const hardscape=[
    ...paving.map(p=>({style:p.style,pts})),
    ...stones.map(s=>({style:"Travertine",stoneID:s.id,pts})),
  ];
  const {built}=buildYard({ground:{pts,x0:0,x1:2,z0:0,z1:2},hardscape,features:[],pools:[],removals:[],boundary:[]});
  const codes=new Set();
  const bytes=built.verts;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  for(let offset=0;offset<bytes.byteLength;offset+=VSTRIDE){
    if(view.getUint8(offset+19)===1) codes.add(view.getFloat32(offset+36,true));
  }
  check("distinct renderer codes for all patios",codes.size===hardscape.length &&
    stones.every(s=>codes.has(20+s.index)) && paving.every((_,i)=>codes.has(41+i)));
}

{
  const {basinOf} = await jiti.import(join(root,"src/lib/pool/basin.ts"));
  const {newFinish,stoneOf} = await jiti.import(join(root,"src/lib/pool/design.ts"));
  for(const shape of ["rectangle","kidney"]) {
    const basic = pool(91,[3,4],shape);
    const {stones}=await jiti.import(join(root,"src/lib/pool/stone.ts"));
    for (const id of [...stones.map(s=>s.id),"future-stone"]) {
      const p = {...basic,finish:{...newFinish(),materialVersion:1,copingID:id,copingProfile:"eased"}};
      const copy = sync.recipeOf(JSON.parse(JSON.stringify(stored(p))));
      check(shape+" "+id+" finish retained",copy?.finish?.copingID===id && copy.finish.copingProfile==="eased");
      const basin = basinOf(copy);
      const dry = basinOf({...copy,reached:null},true);
      check(shape+" "+id+" dry finish preview has no water",dry.water.length===0 && dry.spill.length===0 &&
        dry.tubOver.length===0 && dry.tubUnder.length===0 && dry.stoneID===basin.stoneID);
      const coords = Object.values(basin.stoneUV??{});
      check(shape+" "+id+" preview",id==="future-stone" ? !stoneOf(copy.finish) && !coords.length :
        coords.length>0 && coords.flat().every(Number.isFinite) && basin.stoneID===id);
      const older = {...basic,depthMeters:1.8,finish:newFinish()};
      const yard = sync.poolAwareUpload(walked([stored(p)]),walked([stored(older)]));
      const merged = sync.recipeOf(yard.pools[0]);
      check(shape+" "+id+" older depth edit preserves stone",merged.depthMeters===1.8 && merged.finish?.copingID===id);
      check(shape+" "+id+" estimate unchanged",JSON.stringify(stored(basic).estimate)===JSON.stringify(stored(p).estimate));
    }
  }
}

{
  const patio = {id:uid(94), style:"Travertine", shape:"area", points:[[0,0],[8,0],[8,6],[0,6]]};
  const matched = {...patio,stoneID:"silver"};
  const plan = await jiti.import(join(root,"src/lib/site-plan/plan.ts"));
  check("matching a patio carries the stone to the corner walk",plan.headsetSurfaces({surfaces:[matched]})[0].stoneID==="silver");
  const base=walked([]);
  const yard=design.designFromPlan(base,fit,[],[matched],[],[]);
  check("patio material survives the walk and return",design.designOnPlan(yard,fit).surfaces[0].stoneID==="silver");
  const kept={...base,hardscapeAreas:JSON.parse(JSON.stringify(design.designFromPlan(base,fit,[],[patio],[],[]).hardscapeAreas))};
  const again=design.designOnPlan(kept,fit);
  const resent=versions.diffSurfaces(kept,design.designFromPlan(kept,fit,[],again.surfaces,[],[]));
  check("an untouched patio isn't counted as changed",resent.updated.length===0 && resent.added.length===0 && resent.removed.length===0);
  check("matching preserves patio square footage and price key",design.surfaceSqFtOf(patio)===design.surfaceSqFtOf(matched) && yard.hardscapeAreas[0].style===patio.style);
}

if (failed) {
  console.error(`\n${failed} pool sync check${failed === 1 ? "" : "s"} failed`);
  process.exit(1);
}
console.log("\nevery pool sync check passes");
