// No network, project writes or GPU required. Use the dev fixture ?lights=100
// on the site plan for the WebGL stress scene.
import { createJiti } from "jiti";
import assert from "node:assert/strict";
const load = createJiti(import.meta.url, { alias: { "@": process.cwd() + "/src" } });
const { lightsFor } = await load.import("../src/lib/viewer/light/night.ts");
const { skyClock, events } = await load.import("../src/lib/viewer/light/sky.ts");
const { buildPlant, plantKey } = await load.import("../src/lib/viewer/gl/shrubs.ts");
const { lightingFixture } = await load.import("../src/lib/viewer/fixture.ts");
const { buildScene } = await load.import("../src/lib/viewer/scene.ts");

const sample = lightingFixture(100);
sample.placements[0].beamTiltDegrees = 43;
assert.equal(buildScene(sample).instances[0].beamTiltDegrees, 43);
const scene = buildScene(sample);
const plants = scene.instances.map((p) => ({
  ...p,
  h: 1,
  rw: 0.5,
  rot: (p.yawDeg * Math.PI) / 180,
  tilt: p.beamTiltDegrees,
  g: 1,
  scale: 1,
}));
const rig = lightsFor(plants, scene.center, [0, 0, 0]);
assert.equal(rig.count, 100);
for (let i = 0; i < rig.count; i++) {
  const [x, z] = rig.lamps.slice(i * 4, i * 4 + 2);
  const k = Math.floor(i / 8) * 4;
  assert(x >= rig.bounds[k] && z >= rig.bounds[k + 1] && x <= rig.bounds[k + 2] && z <= rig.bounds[k + 3]);
}
const lamp = { ...plants[0], x: 1, z: 0, rot: Math.PI / 2, tilt: 60 };
const { lamps } = lightsFor([lamp], [1, 0], [0, 0, 0]);
assert(Math.abs(lamps[2] + 5.5) < 1e-5 && Math.abs(lamps[3]) < 1e-5);
assert.notEqual(plantKey(lamp), plantKey({ ...lamp, tilt: 0 }));
const counts = ["NightUplight", "NightFloodlight", "NightPathlight"].map(
  (model) => buildPlant({ ...lamp, model }).index.length,
);
assert(counts.every((n) => n > 50));
assert.equal(new Set(counts).size, 3);
console.log("PASS geometry, headset tilt, yaw, light groups and 100 fixtures");

const view = { W: 1000, H: 600, focal: 800, rt: [1, 0, 0], up: [0, 1, 0], fw: [0, 0, -1] };
const uniforms = {},
  u = { uLens: "lens", uEvent: "event", uTimeSky: "time", uWind: "wind", uPatch: "patch" };
const gl = {
  uniform1f: (k, v) => (uniforms[k] = v),
  uniform4f: (k, ...v) => (uniforms[k] = v),
  uniformMatrix3fv: (k, _t, v) => (uniforms[k] = [...v]),
};
const now = performance.now,
  random = Math.random;
let ms = 1000;
try {
  performance.now = () => ms;
  const day = skyClock();
  day(gl, u, view, 0, false);
  const dayLens = uniforms.lens;
  const wind = uniforms.wind;
  ms += 60000;
  day(gl, u, view, 0, false);
  assert(uniforms.wind > wind);
  assert.equal(uniforms.event[3], -1);
  day(gl, u, view, 0, true);
  assert.equal(uniforms.wind, 0);
  day(gl, u, view, 1, false);
  assert.deepEqual(uniforms.lens, dayLens);
  assert.equal(events.at(-1)[1], 1);
  for (const [i, [name, threshold, duration]] of events.entries()) {
    const previous = events[i - 1]?.[1] ?? 0;
    assert(threshold > previous);
    Math.random = () => (threshold + previous) / 2;
    const tick = skyClock();
    tick(gl, u, view, 1, false);
    assert.equal(uniforms.event[3], -1);
    ms += 30000;
    tick(gl, u, view, 1, false);
    assert.equal(uniforms.event[3], i, name);
    const { patch, lens, event } = uniforms;
    tick(gl, u, { ...view, focal: view.focal * 10 }, 1, false);
    assert.deepEqual(uniforms.lens, lens, "yard zoom keeps the sky field of view");
    assert.deepEqual(uniforms.event, event, "yard zoom keeps the event in place");
    tick(gl, u, { ...view, W: 1200, H: 720, mid: [460, 330] }, 1, false);
    assert.deepEqual(uniforms.event, event, "resize keeps the event in its original sky patch");
    ms += duration * 500;
    tick(gl, u, { ...view, fw: [1, 0, 0], rt: [0, 0, 1] }, 1, false);
    assert.deepEqual(uniforms.patch, patch);
    ms += duration * 600;
    tick(gl, u, view, 1, false);
    assert.equal(uniforms.event[3], -1);
    ms += 90000;
    tick(gl, u, view, 1, true);
    assert.equal(uniforms.time, 0);
    assert.equal(uniforms.event[3], -1);
  }
} finally {
  performance.now = now;
  Math.random = random;
}
console.log("PASS all six event tiers, camera anchoring, lifetime and reduced motion");

const { WalkCamera } = await load.import("../src/lib/viewer/walk.ts");
const walker = new WalkCamera(0, 0, 20, 0);
walker.keys.add("arrowright");
walker.keys.add("arrowup");
for (let i = 0; i < 60; i++) walker.step(1 / 60);
assert.equal(walker.z, 17);
assert.equal(walker.x, 0);
assert(Math.abs(walker.az + 120) < 1e-6 && walker.pitch === -12);
assert(!walker.bob);
walker.stop();
walker.look(0, -500);
assert.equal(walker.pitch, -12);
walker.az = 0;
walker.keys.add("w");
for (let i = 0; i < 60; i++) walker.step(1 / 60);
assert(walker.z > 7 && walker.z < 7.5);
assert(Math.abs(walker.bob) > 0 && Math.abs(walker.bob) <= .048);
walker.keys.clear();
for (let i = 0; i < 90; i++) walker.step(1 / 60);
assert(!walker.bob);
walker.keys.add("w");
walker.keys.add("d");
const z = walker.z;
walker.step(.05, true);
assert(Math.abs(Math.hypot(walker.x, walker.z - z) - .5) < 1e-6);
assert(!walker.bob && !walker.sway && !walker.roll);
walker.stop();
walker.look(-300, 1000);
assert.equal(walker.az, 90);
assert.equal(walker.pitch, 82);
walker.keys.add("w");
for (let i = 0; i < 200; i++) walker.step(.05);
assert.equal(walker.x, -27);
console.log("PASS walk, independent look, stride, reduced motion and limits");

const pose = new WalkCamera(0, 0, 20, 0);
pose.look(120, 40);
const beforeEdit = [pose.x, pose.z, pose.az, pose.pitch];
pose.recenter(3, 5, 22, 0);
assert.deepEqual([pose.x, pose.z, pose.az, pose.pitch], beforeEdit);
console.log("PASS walk position and heading survive design edits");

const jumping = new WalkCamera(0, 0, 80, 0);
jumping.keys.add("w");
jumping.jump();
let peak = 0;
const contacts = [];
for (let i = 0; i < 56; i++) {
  if (i === 12) jumping.jump();
  const sound = jumping.step(1 / 60);
  peak = Math.max(peak, jumping.lift);
  if (jumping.lift) assert(!sound && !jumping.bob && !jumping.sway);
  if (sound) contacts.push(sound);
}
assert(peak > 3 && peak < 3.1 && jumping.lift === 0);
assert.deepEqual(contacts, ["landing"]);
for (let i = 0; i < 60; i++) {
  const sound = jumping.step(1 / 60);
  if (sound) contacts.push(sound);
}
assert.deepEqual(contacts, ["landing", "step", "step"]);
jumping.stop();
for (let i = 0; i < 60; i++) assert.equal(jumping.step(1 / 60), undefined);
console.log("PASS jump arc, single landing, silent airtime and stride contacts");

const { wheelZoom } = await load.import("../src/lib/viewer/wheel.ts");
assert.equal(wheelZoom({ deltaMode: 1, deltaY: 3 }), wheelZoom({ deltaMode: 0, deltaY: 96 }));
assert.equal(wheelZoom({ deltaMode: 2, deltaY: -1 }), -0.15);
assert.equal(wheelZoom({ deltaMode: 0, deltaY: 1200 }), 0.18);
assert.equal(wheelZoom({ deltaMode: 0, deltaY: -2 }, 0.01), -0.02);
console.log("PASS wheel lines, pages, accelerated scrolling and trackpad zoom");

const { buildingsOf, buildHouses, buildYard } = await load.import("../src/lib/viewer/light/yard.ts");
const houses = buildingsOf(scene, scene.center, scene.looks);
const { walls } = buildHouses(houses, false, {walls:true}, "blocks");
assert.equal(walls.emitters.length, 3 * 4, "two windows and a slider emit light, the solid door does not");
const poolLamps = buildYard(scene, true).water.emitters;
assert(poolLamps.length >= 4 && poolLamps.every(Number.isFinite));
assert(poolLamps.every((v,i) => i % 4 !== 1 || v < 0), "pool lamps sit underwater");
console.log("PASS glass openings and submerged pool lights");
