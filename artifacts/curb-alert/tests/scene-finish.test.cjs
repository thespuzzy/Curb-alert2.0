const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), ts = require("typescript"), THREE = require("three");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);
const { binGeometry, NeighborhoodSky, foliageFinish } = require("../src/lib/game/scene-finish.ts");
const { StreetCutaway } = require("../src/lib/game/city-art.ts");

test("detailed bins retain compact world proportions in a single colored geometry", () => {
  for (const kind of ["can", "dumpster"]) for (const detailed of [false, true]) {
    const g = binGeometry(kind, detailed);
    assert(g && g.getAttribute("normal") && g.getAttribute("uv"));
    assert.equal(g.getAttribute("color").count, g.getAttribute("position").count);
    g.computeBoundingBox();
    const size = g.boundingBox.getSize(new THREE.Vector3());
    assert(size.y < 19 && size.y > 14);
    assert(size.x < (kind === "can" ? 14 : 30));
    assert(size.z < (kind === "can" ? 14 : 19));
    for (const value of g.getAttribute("position").array) assert(Number.isFinite(value));
    g.dispose();
  }
});

test("sky follows the world position and updates day/night without new resources", () => {
  const sky = new NeighborhoodSky(), m = sky.material, geometry = sky.mesh.geometry;
  const sun = new THREE.Vector3(0.4, 0.8, 0.2).normalize();
  const horizon = new THREE.Color("#9ddbe8");
  sky.update(420, 800, 1, 0, horizon, sun);
  assert.deepEqual(sky.mesh.position.toArray(), [420, 0, 800]);
  assert.equal(m.uniforms.daylight.value, 1);
  assert(m.uniforms.horizon.value.equals(horizon));
  const day = m.uniforms.zenith.value.clone();
  sky.update(700, 500, 0, 0, new THREE.Color("#223853"), sun);
  assert.equal(m.uniforms.daylight.value, 0);
  assert(!m.uniforms.zenith.value.equals(day));
  assert.equal(sky.material, m);
  assert.equal(sky.mesh.geometry, geometry);
  assert.equal(m.depthWrite, false);
  assert.equal(m.side, THREE.BackSide);
  geometry.dispose(); m.dispose();
});

test("vegetation finish survives the architecture cutaway wrapper", () => {
  const material = foliageFinish(new THREE.MeshStandardMaterial());
  const originalKey = material.customProgramCacheKey();
  new StreetCutaway().apply(material);
  const shader = {
    uniforms: {},
    vertexShader: "#include <common>\n#include <project_vertex>",
    fragmentShader: "#include <common>\n#include <color_fragment>\n#include <clipping_planes_fragment>",
  };
  material.onBeforeCompile(shader, {});
  assert(material.customProgramCacheKey().includes(originalKey));
  assert(shader.vertexShader.includes("instanceMatrix * leafWorld"));
  assert(shader.fragmentShader.includes("fwidth(vLeafPosition)"));
  assert(shader.fragmentShader.includes("discard"));
  material.dispose();
});

test("sky clouds drift with time and night layers reuse the same material", () => {
  const sky = new NeighborhoodSky(), m = sky.material;
  const sun = new THREE.Vector3(0, 1, 0);
  sky.update(0, 0, 0, 0.3, new THREE.Color("#223853"), sun, 42);
  assert.equal(m.uniforms.time.value, 42);
  assert.equal(m.uniforms.sunset.value, 0.3);
  const zen = m.uniforms.zenith.value, haze = m.uniforms.haze.value;
  sky.update(0, 0, 1, 0, new THREE.Color("#b5d9e4"), sun, 43);
  assert.equal(m.uniforms.zenith.value, zen);
  assert.equal(m.uniforms.haze.value, haze);
  assert(m.fragmentShader.includes("skyline(") && m.fragmentShader.includes("star"));
  sky.mesh.geometry.dispose(); m.dispose();
});

test("foliage sway is vertex-only and shares the global environment clock", () => {
  const { ENV_UNIFORMS } = require("../src/lib/game/scene-finish.ts");
  const material = foliageFinish(new THREE.MeshStandardMaterial());
  const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <project_vertex>", fragmentShader: "#include <common>\n#include <color_fragment>" };
  material.onBeforeCompile(shader, {});
  assert.equal(shader.uniforms.uEnvTime, ENV_UNIFORMS.uEnvTime);
  assert(shader.vertexShader.indexOf("transformed.x +=") < shader.vertexShader.indexOf("#include <project_vertex>"));
  material.dispose();
});
