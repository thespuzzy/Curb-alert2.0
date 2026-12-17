const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const THREE = require("three");
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};
const { StreetCutaway, spatializeInstances, batchAvatarParts } = require("../src/lib/game/city-art.ts");
const { buildAvatar } = require("../src/lib/game/avatar3d.ts");
const { defaultLook, sanitizeLook, GENDERS, BUILDS, HAIRS, FACIALS, TOPS, HATS, GLASSES, BACKS } = require("../src/lib/game/look.ts");
test("every saved customization choice still builds an articulated, bounded avatar", () => {
  const previous = global.document;
  global.document = { createElement: () => ({ width: 64, height: 64, getContext: () => ({ fillRect() {} }) }) };
  try {
    for (const gender of GENDERS) for (const [field, choices] of Object.entries({
      build: BUILDS, hair: HAIRS, facial: FACIALS, top: TOPS,
      hat: HATS, glasses: GLASSES, back: BACKS, chain: [false, true],
    })) for (const choice of choices) {
      const look = { ...defaultLook(), gender, [field]: choice };
      assert.deepEqual(sanitizeLook(look), look);
      const avatar = buildAvatar(look, false);
      assert.equal(avatar.armL.parent, avatar.body);
      assert.equal(avatar.legR.parent, avatar.body);
      const owned = batchAvatarParts(avatar.root);
      assert.equal(avatar.torso.parent, avatar.body);
      const size = new THREE.Box3().setFromObject(avatar.root).getSize(new THREE.Vector3());
      assert(Number.isFinite(size.x) && size.y > 35 && size.y < 60, `${field} ${choice} bounds`);
      let meshes = 0; avatar.root.traverse(o => { if (o.isMesh) meshes++; });
      assert(meshes < 65, `${field} ${choice} draw budget`);
      owned.forEach(g => g.dispose());
    }
  } finally { global.document = previous; }
});
test("cutaway preserves existing facade shaders and shares camera uniforms", () => {
  const cutaway = new StreetCutaway(), material = new THREE.MeshStandardMaterial();
  material.onBeforeCompile = shader => { shader.uniforms.existing = { value: 1 }; };
  cutaway.apply(material);
  const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <project_vertex>",
    fragmentShader: "#include <common>\n#include <clipping_planes_fragment>" };
  material.onBeforeCompile(shader, {});
  assert.equal(shader.uniforms.existing.value, 1);
  assert.equal(shader.uniforms.uStreetTarget, cutaway.target);
  assert(shader.fragmentShader.includes("discard"));
  assert(shader.vertexShader.includes("instanceMatrix * streetWorld"));
});
test("spatial batches retain colors and skip mutable interaction indexes", () => {
  const scene = new THREE.Scene(), geo = new THREE.BoxGeometry(), mat = new THREE.MeshStandardMaterial();
  const mesh = new THREE.InstancedMesh(geo, mat, 120);
  geo.setAttribute("aWin", new THREE.InstancedBufferAttribute(Float32Array.from({ length: 120 }, (_, i) => i % 3), 1));
  const mutable = new THREE.InstancedMesh(new THREE.BoxGeometry(), mat, 120);
  mutable.userData.mutable = true;
  for (let i = 0; i < 120; i++) {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 100, 0, 0));
    mesh.setColorAt(i, new THREE.Color("#ff6600"));
  }
  scene.add(mesh, mutable); spatializeInstances(scene);
  assert(scene.children.includes(mutable));
  assert(!scene.children.includes(mesh));
  const batches = scene.children.filter(o => o !== mutable);
  assert.equal(batches.reduce((n, o) => n + o.count, 0), 120);
  assert(batches.every(o => o.instanceColor && o.boundingSphere));
  const matrix = new THREE.Matrix4(), pos = new THREE.Vector3();
  for (const batch of batches) for (let i = 0; i < batch.count; i++) {
    batch.getMatrixAt(i, matrix); pos.setFromMatrixPosition(matrix);
    assert.equal(batch.geometry.getAttribute("aWin").getX(i), Math.round(pos.x / 100) % 3);
  }
});
test("avatar batching retains animated torso and limb pivots", () => {
  const root = new THREE.Group(), arm = new THREE.Group(), mat = new THREE.MeshStandardMaterial();
  root.add(arm);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(), mat);
  torso.userData.articulated = true; root.add(torso);
  for (let i = 0; i < 3; i++) arm.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
  const owned = batchAvatarParts(root);
  assert(root.children.includes(torso));
  assert(root.children.includes(arm));
  assert.equal(arm.children.length, 1);
  assert.equal(owned.length, 1);
  owned.forEach(g => g.dispose());
});
