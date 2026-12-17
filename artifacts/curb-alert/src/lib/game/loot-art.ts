import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/** Reusable object vocabulary for curb piles and property furniture. */
export class LootArt {
  private box = new RoundedBoxGeometry(1, 1, 1, 2, .1);
  private cylinder = new THREE.CylinderGeometry(.5, .5, 1, 12);
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  create(kind: string, size: [number, number, number], color: string) {
    const root = new THREE.Group();
    const [w, h, d] = size;
    const part = (c: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, round = false) => {
      let material = this.materials.get(c);
      if (!material) {
        material = new THREE.MeshStandardMaterial({ color: c, roughness: .65 });
        this.materials.set(c, material);
      }
      const mesh = new THREE.Mesh(round ? this.cylinder : this.box, material);
      mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz);
      mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh);
      return mesh;
    };
    if (kind === "couch" || kind === "chair") {
      part("#493c35", 0, 1.5, 0, w*.88, 3, d*.8);
      part(color, 0, h*.42, 0, w, h*.32, d);
      part(color, 0, h*.76, -d*.36, w, h*.55, d*.23);
      for (const side of [-1, 1]) part(color, side*w*.44, h*.57, 0, w*.12, h*.45, d);
      const n = kind === "couch" ? 3 : 1;
      for (let i = 0; i < n; i++) part(color, (i-(n-1)/2)*w*.26, h*.62, d*.05, w*.24, h*.12, d*.65);
    } else if (["fridge", "tv", "speaker", "toaster", "xbox"].includes(kind)) {
      part(color, 0, h/2, 0, w, h, d);
      if (kind === "tv") {
        part("#183d53", 0, h*.56, d*.51, w*.88, h*.78, .6);
        part("#354854", -w*.18, h*.65, d*.55, w*.4, h*.4, .12).rotation.z = -.2;
        part("#28313c", 0, .8, 0, w*.55, 1.6, d*1.2);
      } else if (kind === "fridge") {
        part("#a4b9ba", 0, h*.68, d*.51, w*.93, .5, .35);
        part("#50606b", w*.32, h*.5, d*.55, .8, h*.2, .7);
        part("#50606b", w*.32, h*.82, d*.55, .8, h*.12, .7);
      } else {
        part("#24323e", 0, h*.6, d*.52, w*.65, h*.45, .4);
        part("#6ee7b7", w*.3, h*.16, d*.55, .7, .7, .3);
      }
    } else if (kind === "lamp") {
      part("#d5b976", 0, 1, 0, 7, 2, 7, true);
      part("#78644d", 0, h*.44, 0, 1.2, h*.8, 1.2, true);
      part("#ffe4a3", 0, h*.85, 0, 9, h*.3, 9, true);
    } else {
      part(color, 0, h*.5, 0, w, h, d);
      part("#e8d4a6", 0, h*.88, d*.51, w*.6, h*.08, .4);
    }
    return root;
  }
  dispose() {
    this.box.dispose(); this.cylinder.dispose();
    this.materials.forEach(m => m.dispose());
  }
}
