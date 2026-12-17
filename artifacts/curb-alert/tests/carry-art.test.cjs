const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./game-fixtures.cjs");
const THREE = require("three");
const { buildCarryArt, setCarryLoad, setWornCarryLoad, disposeCarryArt } = require("../src/lib/game/carry-art.ts");
test("backpack, duffel and cart load grow and shrink with inventory fullness", () => {
  const art = buildCarryArt();
  setCarryLoad(art, 0);
  const emptyPack = art.backpack.scale.clone(), emptyDuffel = art.duffel.scale.clone();
  assert.equal(art.load.visible, false); assert.equal(art.wheels.length, 4);
  setCarryLoad(art, 1);
  assert(art.backpack.scale.y > emptyPack.y); assert(art.duffel.scale.y > emptyDuffel.y);
  assert.equal(art.load.visible, true);
  const fullLoad = art.load.scale.y;
  setCarryLoad(art, 0.5, true);
  assert(art.load.scale.y < fullLoad); assert.equal(art.duffel.visible, true);
  assert.equal(art.backpack.visible, false);
  setCarryLoad(art, 0);
  assert.deepEqual(art.backpack.scale, emptyPack); assert.deepEqual(art.duffel.scale, emptyDuffel);
  assert.equal(art.load.visible, false);
  disposeCarryArt(art);
});

test("inventory growth respects the selected accessory without moving its straps or creating a phantom bag", () => {
  const art = buildCarryArt();
  const body = new THREE.Group(), bag = new THREE.Group(), straps = new THREE.Group();
  bag.position.set(0, 23, -3.5);
  straps.position.set(0, 25, 0);
  body.add(bag, straps);
  const anchor = bag.position.clone(), strapScale = straps.scale.clone();
  setWornCarryLoad(art, bag, 1);
  assert.equal(art.backpack.visible, false);
  assert.equal(art.duffel.visible, false);
  assert(bag.scale.y > 1 && bag.scale.z > 1);
  assert.deepEqual(bag.position, anchor);
  assert.deepEqual(straps.scale, strapScale);
  assert.equal(art.load.visible, true);
  setWornCarryLoad(art, bag, -10);
  assert.deepEqual(bag.scale.toArray(), [1, 1, 1]);
  setWornCarryLoad(art, undefined, 1);
  assert.equal(art.backpack.visible, false);
  assert.equal(art.duffel.visible, false);
  assert.equal(body.children.length, 2);
  setWornCarryLoad(art, bag, NaN);
  assert(bag.scale.toArray().every(Number.isFinite));
  disposeCarryArt(art);
});

test("actual wardrobe bags retain their growth pivot after the game batches their meshes", () => {
  const { buildAvatar } = require("../src/lib/game/avatar3d.ts");
  const { batchAvatarParts } = require("../src/lib/game/city-art.ts");
  const { defaultLook } = require("../src/lib/game/look.ts");
  for (const back of ["none", "sack", "backpack"]) {
    const avatar = buildAvatar({ ...defaultLook(), top: "hoodie", back }, false);
    const bag = avatar.backItem;
    const owned = batchAvatarParts(avatar.root);
    const art = buildCarryArt();
    setWornCarryLoad(art, bag, 0);
    const empty = bag?.scale.clone(), anchor = bag?.position.clone();
    setWornCarryLoad(art, bag, 1);
    assert.equal(art.backpack.visible, false);
    assert.equal(art.duffel.visible, false);
    if (back === "none") assert.equal(bag, undefined);
    else {
      assert.equal(bag.parent, avatar.body);
      assert(bag.scale.z > empty.z);
      assert.deepEqual(bag.position, anchor);
      assert(bag.children.length > 0);
    }
    owned.forEach(geometry => geometry.dispose());
    disposeCarryArt(art);
  }
});

test("tucked shirts meet trousers at one waist instead of crossing through the trouser seat", () => {
  const { buildAvatar } = require("../src/lib/game/avatar3d.ts");
  const { defaultLook } = require("../src/lib/game/look.ts");
  for (const gender of ["male", "female"]) for (const build of ["skinny", "average", "chunky"]) {
    const avatar = buildAvatar({ ...defaultLook(), top: "tshirt", gender, build }, false);
    avatar.root.updateMatrixWorld(true);
    const torso = new THREE.Box3().setFromObject(avatar.torso);
    const seat = avatar.body.getObjectByName("trouserSeat");
    const belt = avatar.body.getObjectByName("belt");
    const trousers = new THREE.Box3().setFromObject(seat);
    assert(Math.abs(torso.min.y - 18) < 0.01);
    // The fitted seat tucks a short waistband under the hem (hidden by the belt)…
    assert(trousers.max.y >= torso.min.y && trousers.max.y <= torso.min.y + 0.7);
    assert(Math.abs(belt.position.y - torso.min.y) < 0.2);
    // …and that band stays inside the shirt instead of poking through it.
    const above = new THREE.Box3(), shirt = new THREE.Box3(), v = new THREE.Vector3();
    for (const [part, box] of [[seat, above], [avatar.torso, shirt]]) part.traverse(m => {
      if (!m.isMesh) return;
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
        if (v.y >= torso.min.y && v.y <= torso.min.y + 1) box.expandByPoint(v);
      }
    });
    assert(above.max.x <= shirt.max.x + 1e-6 && above.max.z <= shirt.max.z + 1e-6);
  }
});
