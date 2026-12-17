const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), ts = require("typescript"), THREE = require("three");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);
const A = require("../src/lib/game/street-atmosphere.ts");
const { StreetAtmosphere, atmosphereBudget, falloffTexture, hazeRange, terrainHeight, TERRAIN_GLSL, terrainDecalMaterial } = A;
const { BLOCK_PX, TILE } = require("../src/lib/game/world.ts");
const { cloudShadeFinish, ENV_UNIFORMS } = require("../src/lib/game/scene-finish.ts");
const { StreetCutaway } = require("../src/lib/game/city-art.ts");

const lamps = Array.from({ length: 192 }, (_, i) => ({ x: (i % 16) * 300, z: Math.floor(i / 16) * 300, rot: i }));
const prints = Array.from({ length: 300 }, (_, i) => ({ x: i * 10, z: i * 7, w: 60, d: 40, h: 80 }));
const tiers = ["low", "medium", "high"];

test("terrain rule matches the renderer's road/sidewalk/lawn levels", () => {
  // Reference copy of the original Renderer3D.groundAt.
  const legacy = (x, z) => {
    const lx = ((x % BLOCK_PX) + BLOCK_PX) % BLOCK_PX, lz = ((z % BLOCK_PX) + BLOCK_PX) % BLOCK_PX;
    const edge = TILE * 2;
    if (lx < edge || lz < edge) return 0;
    const inner = edge + 28;
    if (lx < inner || lz < inner || lx > BLOCK_PX - 28 || lz > BLOCK_PX - 28) return 2;
    return 2.4;
  };
  for (let i = 0; i < 4000; i++) {
    const x = (i * 37.3) % 5200 - 200, z = (i * 91.7) % 5200 - 200;
    assert.equal(terrainHeight(x, z), legacy(x, z));
  }
  assert.equal(terrainHeight(10, 10), 0);
  assert.equal(terrainHeight(TILE * 2 + 5, TILE * 2 + 5), 2);
  assert.equal(terrainHeight(BLOCK_PX / 2, BLOCK_PX / 2), 2.4);
  assert(TERRAIN_GLSL.includes(`mod(p, ${BLOCK_PX.toFixed(1)})`));
});

test("decals conform to terrain in the vertex shader and clip curb slopes", () => {
  const m = terrainDecalMaterial({ color: "#fff" }, 0.05);
  const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <project_vertex>", fragmentShader: "#include <common>\n#include <clipping_planes_fragment>" };
  m.onBeforeCompile(shader, {});
  assert(shader.vertexShader.includes("decalW.y = terrainHeight(decalW.xz) + uDecalLift"));
  assert(shader.fragmentShader.includes("discard"));
  assert.equal(m.depthWrite, false);
  m.dispose();
});

test("fog tiers are real, keep nearby streets clear and tighten at night", () => {
  for (const q of tiers) {
    const b = atmosphereBudget(q);
    assert(b.fogNear < b.fogFar);
    for (const fp of [false, true]) {
      const day = hazeRange(q, 1, fp), night = hazeRange(q, 0, fp);
      assert(day.near >= 260 && night.near >= 260);
      assert(night.far < day.far);
      assert(night.far > night.near + 300);
    }
  }
  assert(hazeRange("high", 1, false).far > hazeRange("low", 1, false).far);
  assert(hazeRange("high", 1, true).far < hazeRange("high", 1, false).far);
});

test("light budget is bounded and low tier adds no real lights", () => {
  assert.equal(atmosphereBudget("low").lampLights, 0);
  assert(atmosphereBudget("medium").lampLights <= 2);
  assert(atmosphereBudget("high").lampLights <= 4);
});

test("atmosphere uses only instanced batches regardless of lamp/building count", () => {
  for (const q of tiers) {
    const a = new StreetAtmosphere(lamps, prints, q);
    const meshes = a.group.children.filter(o => o.isMesh);
    assert.equal(meshes.length, 2);
    assert(meshes.every(m => m.isInstancedMesh));
    assert.equal(a.pools.geometry, a.contact.geometry);
    assert.equal(a.lights.length, atmosphereBudget(q).lampLights);
    a.dispose();
  }
});

test("night pools fade in, lights recycle to nearest lamps without new objects", () => {
  const a = new StreetAtmosphere(lamps, prints, "high");
  a.update(0.016, 0, 0, 0);
  assert.equal(a.pools.visible, false);
  assert(a.lights.every(l => l.intensity === 0));
  const before = a.group.children.length, lightRefs = a.lights.slice();
  a.update(1, 600, 600, 1);
  assert.equal(a.pools.visible, true);
  assert(a.pools.material.opacity > 0.3);
  assert(a.lights.every(l => l.intensity > 0 && Math.hypot(l.position.x - 600, l.position.z - 600) < 400));
  a.update(1, 3000, 3000, 1);
  assert.equal(a.group.children.length, before);
  assert(a.lights.every((l, i) => l === lightRefs[i]));
  a.dispose();
});

test("tessellated ground batches have fixed nearby budgets even as the city grows", () => {
  for (const quality of tiers) {
    const a = new StreetAtmosphere(lamps, prints, quality);
    const budget = atmosphereBudget(quality);
    const poolBuffer = a.pools.instanceMatrix, contactBuffer = a.contact.instanceMatrix;
    a.update(.016, 0, 0, 0);
    assert(a.pools.count <= budget.poolInstances);
    assert(a.contact.count <= budget.contactInstances);
    assert(a.pools.instanceMatrix.count <= budget.poolInstances);
    assert(a.contact.instanceMatrix.count <= budget.contactInstances);
    const first = new THREE.Matrix4(), moved = new THREE.Matrix4();
    a.contact.getMatrixAt(0, first);
    a.update(1, 2990, 2093, 1);
    a.contact.getMatrixAt(0, moved);
    assert.notEqual(first.elements[12], moved.elements[12]);
    assert(Math.hypot(moved.elements[12] - 2990, moved.elements[14] - 2093) < 20);
    assert.equal(a.pools.instanceMatrix, poolBuffer);
    assert.equal(a.contact.instanceMatrix, contactBuffer);
    a.dispose();
  }
});

test("with no lamps, recycled lights stay dark instead of glowing at the origin", () => {
  const a = new StreetAtmosphere([], prints, "high");
  a.update(1, 0, 0, 1);
  assert(a.lights.every(l => l.intensity === 0));
  assert.equal(a.pools.visible, false);
  const b = new StreetAtmosphere(lamps.slice(0, 1), [], "high");
  b.update(1, 0, 0, 1);
  assert.equal(b.lights.filter(l => l.intensity > 0).length, 1);
  a.dispose(); b.dispose();
});

test("renderer teardown releases atmosphere instance buffers and shared owned geometry once", () => {
  const a = new StreetAtmosphere(lamps, prints, "medium");
  const events = { pool: 0, contact: 0, geometry: 0 };
  a.pools.addEventListener("dispose", () => events.pool++);
  a.contact.addEventListener("dispose", () => events.contact++);
  a.pools.geometry.addEventListener("dispose", () => events.geometry++);
  a.dispose();
  assert.deepEqual(events, { pool: 1, contact: 1, geometry: 1 });
  assert.equal(a.group.parent, null);
});

test("falloff textures are bright at center and transparent at edges", () => {
  for (const kind of ["pool", "contact"]) {
    const t = falloffTexture(32, kind), d = t.image.data;
    assert(d[(16 * 32 + 16) * 4 + 3] > 150);
    assert(d[3] < 20);
    t.dispose();
  }
});

test("cloud shade keeps the wrapped cache identity, survives cutaway, and is idempotent", () => {
  const mat = new THREE.MeshStandardMaterial();
  mat.customProgramCacheKey = () => "ground-pattern-lawn";
  mat.onBeforeCompile = (sh) => { sh.vertexShader += "\n//lawn"; };
  cloudShadeFinish(mat);
  const once = mat.customProgramCacheKey();
  cloudShadeFinish(mat);
  assert.equal(mat.customProgramCacheKey(), once);
  new StreetCutaway().apply(mat);
  assert(mat.customProgramCacheKey().includes("ground-pattern-lawn"));
  assert(mat.customProgramCacheKey().includes("cloud-shade"));
  const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <project_vertex>",
    fragmentShader: "#include <common>\n#include <lights_fragment_end>\n#include <clipping_planes_fragment>" };
  mat.onBeforeCompile(shader, {});
  assert(shader.vertexShader.includes("//lawn"));
  assert.equal(shader.uniforms.uEnvTime, ENV_UNIFORMS.uEnvTime);
  assert(shader.fragmentShader.includes("reflectedLight.directDiffuse *= cloudShade"));
  mat.dispose();
});
