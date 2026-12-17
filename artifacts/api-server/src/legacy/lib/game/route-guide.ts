import * as THREE from "three";
import type { Engine } from "./engine";

/** Lightweight street-level ribbon; no postprocessing or per-frame geometry allocation. */
export class RouteGuide {
  private group = new THREE.Group();
  private revision = -1;
  private ribbon = new THREE.MeshBasicMaterial({
    color: 0x38d9ed, transparent: true, opacity: 0.26, depthWrite: false,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1,
  });
  private arrows = new THREE.MeshBasicMaterial({
    color: 0xc8fcff, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide,
  });
  constructor(private scene: THREE.Scene) { scene.add(this.group); }
  update(engine: Engine) {
    if (this.revision === engine.navigation.revision) return;
    this.revision = engine.navigation.revision;
    this.clear();
    const route = engine.navigation.route;
    if (!engine.navigation.active || !route) return;
    const vertices: number[] = [], arrows: number[] = [];
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1], b = route.points[i];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 0.01) continue;
      const dx = (b.x - a.x) / length, dz = (b.y - a.y) / length;
      const nx = -dz * 6, nz = dx * 6, h = 3.2;
      vertices.push(a.x + nx,h,a.y + nz, a.x - nx,h,a.y - nz, b.x + nx,h,b.y + nz,
        b.x + nx,h,b.y + nz, a.x - nx,h,a.y - nz, b.x - nx,h,b.y - nz);
      for (let d = 35; d < length - 12; d += 65) {
        const x = a.x + dx * d, z = a.y + dz * d;
        arrows.push(x + dx*10,3.4,z + dz*10, x - dx*5 - dz*5,3.4,z - dz*5 + dx*5,
          x - dx*5 + dz*5,3.4,z - dz*5 - dx*5);
      }
    }
    for (const [values, mat] of [[vertices, this.ribbon], [arrows, this.arrows]] as const) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(values, 3));
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.renderOrder = 2;
      this.group.add(mesh);
    }
  }
  private clear() {
    for (const child of this.group.children) (child as THREE.Mesh).geometry.dispose();
    this.group.clear();
  }
  dispose() {
    this.clear();
    this.scene.remove(this.group);
    this.ribbon.dispose();
    this.arrows.dispose();
  }
}
