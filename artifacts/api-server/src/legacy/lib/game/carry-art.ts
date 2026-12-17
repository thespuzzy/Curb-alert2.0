import * as THREE from "three";

export interface CarryArt {
  backpack: THREE.Group;
  duffel: THREE.Group;
  cart: THREE.Group;
  wheels: THREE.Object3D[];
  load: THREE.Group;
  basket: THREE.Group;
}

/** Lightweight carried-gear art, authored in the avatar's local coordinates. */
export function buildCarryArt(): CarryArt {
  const backpack = new THREE.Group();
  const packMat = new THREE.MeshStandardMaterial({ color: "#bd5938", roughness: 0.88 });
  const trimMat = new THREE.MeshStandardMaterial({ color: "#edb85f", roughness: 0.7 });
  const darkMat = new THREE.MeshStandardMaterial({ color: "#493a34", roughness: 0.9 });
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    backpack.add(mesh);
    return mesh;
  };
  box(10, 11, 5.5, packMat, 0, 23, -7.2);
  box(7, 4, 1.2, darkMat, 0, 19.5, -10.1);
  box(7.2, 1.2, 1, trimMat, 0, 22.2, -10.2);
  for (const x of [-4.5, 4.5]) {
    const strap = box(1.2, 12, 1, trimMat, x, 25, -5.4);
    strap.rotation.z = x < 0 ? -0.12 : 0.12;
  }
  for (const x of [-5.3, 5.3]) box(1.2, 8, 2.4, darkMat, x, 19.4, -7.2);
  backpack.traverse((o) => { o.userData.carryArt = true; });

  const duffel = new THREE.Group();
  const duffelBody = new THREE.Mesh(new THREE.CapsuleGeometry(4.7, 4.5, 5, 12).rotateZ(Math.PI / 2), packMat);
  duffelBody.scale.set(1, 0.72, 0.72);
  duffelBody.position.set(0, 23, -7.3);
  duffelBody.castShadow = true;
  duffel.add(duffelBody);
  const duffelEnd = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.7, 12), trimMat);
  duffelEnd.rotation.z = Math.PI / 2;
  duffelEnd.position.set(5.3, 23, -7.3);
  duffel.add(duffelEnd);
  const strap = new THREE.Mesh(new THREE.TorusGeometry(4, 0.45, 6, 16), darkMat);
  strap.rotation.y = Math.PI / 2;
  strap.position.set(0, 23, -7.3);
  duffel.add(strap);
  duffel.traverse((o) => { o.userData.carryArt = true; });

  const cart = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: "#9ca8a5", metalness: 0.68, roughness: 0.34 });
  const basketMat = new THREE.MeshStandardMaterial({ color: "#d8e2dc", metalness: 0.38, roughness: 0.4, side: THREE.DoubleSide });
  const rubber = new THREE.MeshStandardMaterial({ color: "#343a39", roughness: 0.86 });
  const basket = new THREE.Group();
  cart.add(basket);
  const bar = (a: THREE.Vector3, b: THREE.Vector3, radius = 0.28, material: THREE.Material = frame) => {
    const delta = new THREE.Vector3().subVectors(b, a);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, delta.length(), 6), material);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    mesh.castShadow = true;
    basket.add(mesh);
    return mesh;
  };
  // Four wire walls and an open rim, tapered toward the basket floor.
  for (const y of [8, 12, 16]) {
    const half = 6 + (y - 8) / 4;
    for (const z of [-9, 7]) bar(new THREE.Vector3(-half, y, z), new THREE.Vector3(half, y, z), 0.22, basketMat);
    for (const x of [-half, half]) bar(new THREE.Vector3(x, y, -9), new THREE.Vector3(x, y, 7), 0.22, basketMat);
  }
  for (const z of [-9, -5, -1, 3, 7]) {
    for (const sign of [-1, 1]) bar(new THREE.Vector3(sign * 6, 8, z), new THREE.Vector3(sign * 8, 16, z), 0.2, basketMat);
    bar(new THREE.Vector3(-6, 8, z), new THREE.Vector3(6, 8, z), 0.18, basketMat);
  }
  for (const x of [-3, 0, 3]) {
    for (const z of [-9, 7]) bar(new THREE.Vector3(x, 8, z), new THREE.Vector3(x * 1.33, 16, z), 0.2, basketMat);
  }
  for (const x of [-6, 6]) {
    bar(new THREE.Vector3(x, 4, -9), new THREE.Vector3(x, 4, 7), 0.45);
    for (const z of [-8, 6]) bar(new THREE.Vector3(x, 4, z), new THREE.Vector3(x, 8, z), 0.4);
  }
  // Handle sweeps back toward the player's hands.
  for (const x of [-6, 6]) {
    bar(new THREE.Vector3(x, 8, -9), new THREE.Vector3(x * 1.15, 16, -18), 0.38);
  }
  bar(new THREE.Vector3(-7, 16, -18), new THREE.Vector3(7, 16, -18), 0.65, darkMat);
  // A tiny wire-basket badge gives the frame a recognizable, toy-like finish.
  const badge = new THREE.Mesh(new THREE.BoxGeometry(5, 2.4, 0.7), trimMat);
  badge.position.set(0, 14.2, 7.35);
  basket.add(badge);

  const load = new THREE.Group();
  const goods = [
    { x: -2.5, y: 8.5, z: -1, sx: 4, sy: 3.5, sz: 4, color: "#e5a83b" },
    { x: 2.1, y: 9.2, z: 2, sx: 3.2, sy: 4, sz: 3, color: "#d56c55" },
    { x: 0, y: 11, z: -4, sx: 3.6, sy: 3, sz: 3.4, color: "#78a69b" },
    { x: -3.5, y: 12, z: 3.5, sx: 2.8, sy: 2.6, sz: 2.4, color: "#e3d6ae" },
    { x: 3.5, y: 12.4, z: -2, sx: 2.8, sy: 2.5, sz: 2.6, color: "#797d9d" },
  ];
  for (const item of goods) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(item.sx, item.sy, item.sz), new THREE.MeshStandardMaterial({ color: item.color, roughness: 0.9 }));
    mesh.position.set(item.x, item.y, item.z);
    mesh.rotation.y = item.x * 0.08;
    mesh.castShadow = true;
    load.add(mesh);
  }
  basket.add(load);

  const wheels: THREE.Object3D[] = [];
  for (const x of [-7.4, 7.4]) for (const z of [-8, 6]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.68, 7, 16), rubber);
    wheel.rotation.y = Math.PI / 2;
    wheel.position.set(x, 3, z);
    wheel.castShadow = true;
    cart.add(wheel);
    wheels.push(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.6, 10), frame);
    hub.rotation.z = Math.PI / 2;
    hub.position.copy(wheel.position);
    cart.add(hub);
  }
  cart.traverse((o) => { o.userData.carryArt = true; });
  duffel.visible = false;
  return { backpack, duffel, cart, wheels, load, basket };
}

export function setCarryLoad(art: CarryArt, ratio: number, useDuffel = false) {
  const fullness = Math.max(0, Math.min(1, ratio));
  // The pack grows as objects accumulate, independent of the chosen outfit cosmetic.
  const scale = 0.78 + fullness * 0.44;
  art.backpack.scale.set(0.88 + fullness * 0.12, scale, 0.9 + fullness * 0.18);
  art.backpack.position.y = fullness * 1.4;
  art.duffel.scale.set(0.82 + fullness * 0.14, 0.76 + fullness * 0.34, 0.82 + fullness * 0.14);
  art.duffel.position.y = fullness * 1.2;
  art.backpack.visible = !useDuffel;
  art.duffel.visible = useDuffel;
  art.load.scale.set(0.18 + fullness * 0.82, 0.18 + fullness * 0.82, 0.18 + fullness * 0.82);
  art.load.visible = fullness > 0;
}

/**
 * Grow the actual wardrobe accessory, not a second, unrelated collection bag.
 * Its origin lies on the body's attachment plane; straps stay on the body.
 * Capacity upgrades continue to affect capacity through the gameplay engine.
 */
export function setWornCarryLoad(art: CarryArt, backItem: THREE.Group | undefined, ratio: number) {
  const fullness = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  setCarryLoad(art, fullness);
  art.backpack.visible = art.duffel.visible = false;
  if (backItem) backItem.scale.set(1 + fullness * 0.12, 1 + fullness * 0.3, 1 + fullness * 0.4);
}

export function disposeCarryArt(art: CarryArt) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  for (const root of [art.backpack, art.duffel, art.cart]) {
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    });
  }
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}
