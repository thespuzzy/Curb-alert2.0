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
global.document = { createElement: () => ({ width: 64, height: 64, getContext: () => ({ fillRect() {} }) }) };
const { buildAvatar } = require("../src/lib/game/avatar3d.ts");
const { batchAvatarParts } = require("../src/lib/game/city-art.ts");
const { defaultLook, GENDERS, BUILDS, HATS, GLASSES, BACKS } = require("../src/lib/game/look.ts");

const find = (root, name) => { let hit = null; root.traverse(o => { if (!hit && o.name === name) hit = o; }); return hit; };
const box = o => { o.updateWorldMatrix(true, true); return new THREE.Box3().setFromObject(o); };

test("back item is returned only when selected and requested; straps stay outside it", () => {
  for (const back of BACKS) for (const include of [true, false]) {
    const a = buildAvatar({ ...defaultLook(), back }, false, include);
    const want = include && back !== "none";
    assert.equal(!!a.backItem, want, `${back} include=${include}`);
    assert.equal(!!find(a.root, "backStraps"), want);
    if (!want) continue;
    assert.equal(a.backItem.parent, a.body);
    const b = box(a.backItem), torso = box(a.torso);
    assert(b.max.z <= a.backItem.position.z + 0.5, "bag extends behind its attachment plane");
    assert(a.backItem.position.z < 0 && a.backItem.position.z > torso.min.z - 1, "anchored on the back surface");
    const straps = find(a.root, "backStraps");
    let inside = false; straps.traverse(o => { if (o.parent === a.backItem) inside = true; });
    assert(!inside && straps.parent === a.body);
  }
});

test("headwear orientation and fit; no hat means no hat group", () => {
  for (const hat of HATS) {
    const a = buildAvatar({ ...defaultLook(), hat }, false);
    const group = find(a.head, "hat");
    assert.equal(!!group, hat !== "none", hat);
    if (!group) continue;
    const hb = box(group), headB = box(a.head.children[0]);
    assert(hb.max.y >= headB.max.y - 0.3, `${hat} covers crown`);
    assert(hb.max.x - hb.min.x < 24, `${hat} bounded width`);
    if (hat === "cap" || hat === "backwards") {
      const brim = box(find(group, "hatBrim")).getCenter(new THREE.Vector3());
      const headC = headB.getCenter(new THREE.Vector3());
      assert(hat === "cap" ? brim.z > headC.z + 3 : brim.z < headC.z - 3, `${hat} brim direction`);
    }
  }
});

test("glasses sit in front of the eyes and reach the ears", () => {
  for (const glasses of GLASSES) {
    const a = buildAvatar({ ...defaultLook(), glasses }, false);
    const group = find(a.head, "glasses");
    assert.equal(!!group, glasses !== "none");
    if (!group) continue;
    let pupilFront = -Infinity;
    a.head.traverse(o => { if (o.name === "pupil") pupilFront = Math.max(pupilFront, box(o).max.z); });
    group.traverse(o => { if (o.name === "lens") assert(box(o).min.z > pupilFront, "lens ahead of pupil"); });
    const armB = box(find(group, "templeArm"));
    assert(armB.min.z < a.head.getWorldPosition(new THREE.Vector3()).z + 1.5, "temple reaches ear");
  }
});

test("hoodie hood stays down regardless of hat, bounded heights and shared resources", () => {
  for (const hat of HATS) {
    const a = buildAvatar({ ...defaultLook(), top: "hoodie", hat }, false);
    assert(find(a.body, "hood").userData.hoodDown);
  }
  const heights = [];
  for (const gender of GENDERS) for (const build of BUILDS) {
    const a = buildAvatar({ ...defaultLook(), gender, build, hat: "none", hair: "bald", back: "none" }, false);
    heights.push(box(a.root).getSize(new THREE.Vector3()).y);
    a.root.traverse(o => { if (o.isMesh) { assert(o.geometry.userData.sharedAvatarArt); assert(o.material.userData.sharedAvatarArt); } });
    let tris = 0; a.root.traverse(o => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.getAttribute("position").count) / 3; });
    assert(tris < 30000, `triangle budget ${tris}`);
    const owned = batchAvatarParts(a.root);
    owned.forEach(g => g.dispose());
  }
  for (const h of heights) assert(h > 42 && h < 50, `height ${h}`);
  assert(Math.max(...heights) - Math.min(...heights) < 2.5);
});

test("hat edges and hat-visible hair stay above the brows at the face", () => {
  const headLocal = (a, group, fn) => {
    a.head.updateWorldMatrix(true, true);
    const inv = a.head.matrixWorld.clone().invert(), v = new THREE.Vector3();
    group.traverse(o => {
      if (!o.isMesh) return;
      const p = o.geometry.getAttribute("position");
      const m = inv.clone().multiply(o.matrixWorld);
      for (let i = 0; i < p.count; i++) fn(v.fromBufferAttribute(p, i).applyMatrix4(m));
    });
  };
  for (const hat of HATS) for (const hair of ["buzz", "messy", "mohawk", "long", "mullet"]) {
    const a = buildAvatar({ ...defaultLook(), hat, hair }, false);
    // Anything in the forehead/eye zone (front, near centre) must be above brow height.
    const check = (name, minY) => {
      const g = find(a.head, name); if (!g) return;
      headLocal(a, g, v => {
        if (v.z > 3.2 && v.z < 6.2 && Math.abs(v.x) < 3.4 && v.y > -1.5) assert(v.y > minY, `${hat}/${hair} ${name} at y=${v.y.toFixed(2)}`);
      });
    };
    if (hat !== "none") { check("hat", 2.95); check("hair", 3.0); }
    else if (hair !== "long" && hair !== "mullet") check("hair", 3.0);
  }
});

test("only tucked tops show a belt; untucked tops have no extra hem bands", () => {
  for (const top of ["hoodie", "jacket", "tshirt", "flannel", "tank"]) {
    const a = buildAvatar({ ...defaultLook(), top }, false);
    let belts = 0;
    a.body.children.forEach(o => { if (o.isMesh && o.material.color && o.material.color.getHexString() === "34322e") belts++; });
    assert.equal(belts, top === "hoodie" || top === "jacket" ? 0 : 1, top);
  }
});
