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
  u = { uEvent: "event", uTimeSky: "time", uPatch: "patch" };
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
    const patch = uniforms.patch;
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
