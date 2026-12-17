import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Only environment materials use this cutaway; people, vehicles, loot and
 * navigation remain depth-correct and never disappear with an obstructing wall.
 * Shared vectors are updated once per frame, with no raycasts or material clones.
 */
export class StreetCutaway {
  camera = { value: new THREE.Vector3() };
  target = { value: new THREE.Vector3() };
  apply(material: THREE.MeshStandardMaterial) {
    if (material.userData.streetCutaway) return;
    material.userData.streetCutaway = true;
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      shader.uniforms.uStreetCamera = this.camera;
      shader.uniforms.uStreetTarget = this.target;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vStreetPosition;")
        .replace("#include <project_vertex>", `#include <project_vertex>
vec4 streetWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
streetWorld = instanceMatrix * streetWorld;
#endif
vStreetPosition = (modelMatrix * streetWorld).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
varying vec3 vStreetPosition;
uniform vec3 uStreetCamera;
uniform vec3 uStreetTarget;`)
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
vec3 streetRay = uStreetCamera - uStreetTarget;
float streetT = dot(vStreetPosition - uStreetTarget, streetRay) / max(dot(streetRay, streetRay), 1.0);
vec3 streetClosest = uStreetTarget + streetRay * clamp(streetT, 0.0, 1.0);
float streetDistance = distance(vStreetPosition, streetClosest);
// A small opening around the actual player, not the camera's look-ahead point.
if (streetT > 0.015 && streetT < 1.04 && vStreetPosition.y > 7.0) {
  float radius = mix(32.0, 22.0, clamp(streetT, 0.0, 1.0));
  float stipple = fract(dot(floor(gl_FragCoord.xy), vec2(0.754877, 0.569841)));
  if (streetDistance < radius + stipple * 3.0) discard;
}`);
    };
    material.customProgramCacheKey = () => key + "|street-cutaway-v1";
    material.needsUpdate = true;
  }
}

/** Spatial batches allow Three to cull distant instances instead of submitting
 * the entire city whenever one member of a city-wide batch is in view. */
export function spatializeInstances(scene: THREE.Scene) {
  const originals = scene.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.count > 100);
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), color = new THREE.Color();
  for (const original of originals) {
    // Mutable trash instances retain their interaction indexes.
    if (original.userData.mutable) continue;
    const instanceAttributes = Object.entries(original.geometry.attributes)
      .filter(([, attribute]) => attribute instanceof THREE.InstancedBufferAttribute);
    const cells = new Map<string, number[]>();
    for (let i = 0; i < original.count; i++) {
      original.getMatrixAt(i, matrix); position.setFromMatrixPosition(matrix);
      const key = `${Math.floor(position.x / 768)},${Math.floor(position.z / 768)}`;
      const entries = cells.get(key) ?? []; entries.push(i); cells.set(key, entries);
    }
    for (const ids of cells.values()) {
      const geometry = instanceAttributes.length ? original.geometry.clone() : original.geometry;
      for (const [name, attribute] of instanceAttributes) {
        const values = new Float32Array(ids.length * attribute.itemSize);
        ids.forEach((id, i) => {
          for (let c = 0; c < attribute.itemSize; c++) values[i * attribute.itemSize + c] = attribute.array[id * attribute.itemSize + c];
        });
        geometry.setAttribute(name, new THREE.InstancedBufferAttribute(values, attribute.itemSize));
      }
      const mesh = new THREE.InstancedMesh(geometry, original.material, ids.length);
      ids.forEach((id, i) => {
        original.getMatrixAt(id, matrix); mesh.setMatrixAt(i, matrix);
        if (original.instanceColor) { original.getColorAt(id, color); mesh.setColorAt(i, color); }
      });
      mesh.castShadow = original.castShadow; mesh.receiveShadow = original.receiveShadow;
      mesh.computeBoundingSphere(); scene.add(mesh);
    }
    scene.remove(original);
    original.dispose(); // releases instance buffers, not shared geometry/material
    if (instanceAttributes.length) original.geometry.dispose();
  }
}

/** Collapse static pieces sharing a material inside each articulated part.
 * Animation pivots remain intact; this is especially valuable for facial detail.
 */
export function batchAvatarParts(root: THREE.Object3D): THREE.BufferGeometry[] {
  const owned: THREE.BufferGeometry[] = [];
  root.traverse(parent => {
    const groups = new Map<THREE.Material, THREE.Mesh[]>();
    for (const child of parent.children) {
      if (!(child instanceof THREE.Mesh) || Array.isArray(child.material) || child.children.length || child.userData.articulated) continue;
      const list = groups.get(child.material) ?? []; list.push(child); groups.set(child.material, list);
    }
    for (const [material, meshes] of groups) {
      if (meshes.length < 2) continue;
      const geometries = meshes.map(mesh => {
        mesh.updateMatrix();
        const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        if (!geo.getAttribute("uv")) geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geo.getAttribute("position").count * 2), 2));
        return geo.applyMatrix4(mesh.matrix);
      });
      const geo = mergeGeometries(geometries);
      geometries.forEach(g => g.dispose());
      if (!geo) continue;
      const merged = new THREE.Mesh(geo, material);
      merged.castShadow = meshes[0].castShadow; merged.receiveShadow = true;
      meshes.forEach(mesh => parent.remove(mesh));
      parent.add(merged); owned.push(geo);
    }
  });
  return owned;
}
