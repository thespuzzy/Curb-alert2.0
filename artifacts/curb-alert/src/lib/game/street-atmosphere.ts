import * as THREE from "three";
import { BLOCK_PX, TILE } from "./world";

export type AtmosphereQuality = "low" | "medium" | "high";

/** Same constants the renderer uses for raised blocks; roads stay at 0. */
export const ROAD_Y = 0;
export const SIDEWALK_Y = 2;
export const LAWN_Y = 2.4;
const EDGE = TILE * 2;
const INNER = EDGE + 28;

/** The single terrain rule shared by character placement and ground decals. */
export function terrainHeight(x: number, z: number) {
  const lx = ((x % BLOCK_PX) + BLOCK_PX) % BLOCK_PX;
  const lz = ((z % BLOCK_PX) + BLOCK_PX) % BLOCK_PX;
  if (lx < EDGE || lz < EDGE) return ROAD_Y;
  if (lx < INNER || lz < INNER || lx > BLOCK_PX - 28 || lz > BLOCK_PX - 28) return SIDEWALK_Y;
  return LAWN_Y;
}

/** GLSL twin of terrainHeight, kept beside it so the two cannot drift apart. */
export const TERRAIN_GLSL = `
float terrainHeight(vec2 p) {
  vec2 l = mod(p, ${BLOCK_PX.toFixed(1)});
  if (l.x < ${EDGE.toFixed(1)} || l.y < ${EDGE.toFixed(1)}) return ${ROAD_Y.toFixed(1)};
  if (l.x < ${INNER.toFixed(1)} || l.y < ${INNER.toFixed(1)} || l.x > ${(BLOCK_PX - 28).toFixed(1)} || l.y > ${(BLOCK_PX - 28).toFixed(1)}) return ${SIDEWALK_Y.toFixed(1)};
  return ${LAWN_Y.toFixed(1)};
}`;

/** Hard resource ceilings and haze tuning per graphics tier. */
export function atmosphereBudget(quality: AtmosphereQuality) {
  return {
    // Real lights recycled between the nearest street lamps. The count is fixed
    // for the renderer's lifetime so shader programs never recompile.
    lampLights: quality === "high" ? 4 : quality === "medium" ? 2 : 0,
    // Terrain patches are tessellated: never submit the entire city per frame.
    poolInstances: quality === "high" ? 84 : quality === "medium" ? 52 : 28,
    contactInstances: quality === "high" ? 120 : quality === "medium" ? 80 : 40,
    decalTexture: quality === "low" ? 64 : 128,
    decalSegments: quality === "low" ? 10 : 18,
    // Fog starts well past the nearby streets; farther tiers keep deeper air.
    fogNear: quality === "high" ? 480 : quality === "medium" ? 420 : 340,
    fogFar: quality === "high" ? 1750 : quality === "medium" ? 1450 : 1150,
  };
}

/**
 * Time- and view-aware haze. Nights pull the far plane in so lamp pools and lit
 * windows dominate; first-person tightens slightly but never fogs the street
 * immediately around the player.
 */
export function hazeRange(quality: AtmosphereQuality, day: number, firstPerson: boolean) {
  const b = atmosphereBudget(quality);
  const d = Math.max(0, Math.min(1, day));
  const nightPull = 0.78 + 0.22 * d;
  const view = firstPerson ? 0.85 : 1;
  const near = Math.max(260, b.fogNear * view * (0.9 + 0.1 * d));
  const far = Math.max(near + 400, b.fogFar * view * nightPull);
  return { near, far };
}

/** Radial falloff texture built from data so it works without a DOM canvas. */
export function falloffTexture(size: number, kind: "pool" | "contact") {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1;
    let a: number;
    if (kind === "pool") {
      const d = Math.min(1, Math.hypot(u, v));
      a = Math.pow(1 - d, 2.2) * 0.85 + Math.pow(1 - d, 6) * 0.15;
    } else {
      const q = Math.max(0, Math.hypot(Math.max(Math.abs(u) - 0.55, 0), Math.max(Math.abs(v) - 0.55, 0)) / 0.45);
      a = Math.pow(Math.max(0, 1 - q), 1.6);
    }
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255;
    data[i + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Decal draped on the stepped terrain. Each grid vertex is lifted to the
 * terrain height in the vertex shader; fragments on the interpolated slope
 * across a curb step are discarded, so the decal clips cleanly at each level.
 */
export function terrainDecalMaterial(params: THREE.MeshBasicMaterialParameters, lift: number) {
  const material = new THREE.MeshBasicMaterial({ ...params, transparent: true, depthWrite: false });
  const uLift = { value: lift };
  material.userData.terrainLift = uLift;
  material.onBeforeCompile = shader => {
    shader.uniforms.uDecalLift = uLift;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
uniform float uDecalLift;
varying vec3 vDecalW;
${TERRAIN_GLSL}`)
      .replace("#include <project_vertex>", `
vec4 decalW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
decalW = instanceMatrix * decalW;
#endif
decalW = modelMatrix * decalW;
decalW.y = terrainHeight(decalW.xz) + uDecalLift;
vDecalW = decalW.xyz;
vec4 mvPosition = viewMatrix * decalW;
gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float uDecalLift;
varying vec3 vDecalW;
${TERRAIN_GLSL}`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
if (abs(vDecalW.y - uDecalLift - terrainHeight(vDecalW.xz)) > 0.12) discard;`);
  };
  material.customProgramCacheKey = () => "terrain-decal-v1";
  return material;
}

export interface LampSpot { x: number; z: number; rot: number }
export interface Footprint { x: number; z: number; w: number; d: number; h: number }

/** Reuse bounded selection buffers rather than sorting/allocating a whole city. */
function nearestIndices(points: readonly { x: number; z: number }[], px: number, pz: number,
  limit: number, best: number[], distances: number[]) {
  best.length = 0;
  distances.length = 0;
  for (let i = 0; i < points.length; i++) {
    const distance = (points[i].x - px) ** 2 + (points[i].z - pz) ** 2;
    let k = best.length;
    while (k > 0 && distances[k - 1] > distance) k--;
    if (k >= limit) continue;
    best.splice(k, 0, i);
    distances.splice(k, 0, distance);
    if (best.length > limit) { best.pop(); distances.pop(); }
  }
}

/**
 * Ground-level world atmosphere: warm lamp pools that land on the street at
 * night, a few real lights recycled around the player, and soft contact
 * shading that seats buildings in the ground by day and night.
 */
export class StreetAtmosphere {
  readonly group = new THREE.Group();
  readonly lights: THREE.PointLight[] = [];
  readonly pools: THREE.InstancedMesh;
  readonly contact: THREE.InstancedMesh | null = null;
  private poolMat: THREE.MeshBasicMaterial;
  private contactMat: THREE.MeshBasicMaterial | null = null;
  private textures: THREE.Texture[] = [];
  private geometry: THREE.PlaneGeometry;
  private poolCenters: THREE.Vector3[];
  private assigned: number[] = [];
  private retarget = 0;
  private best: number[] = [];
  private dist: number[] = [];
  private contactBest: number[] = [];
  private contactDistances: number[] = [];
  private poolMatrices: THREE.Matrix4[] = [];
  private contactMatrices: THREE.Matrix4[] = [];
  private poolLimit: number;
  private contactLimit: number;

  constructor(lamps: LampSpot[], private footprints: Footprint[], quality: AtmosphereQuality) {
    const budget = atmosphereBudget(quality);
    this.poolLimit = budget.poolInstances;
    this.contactLimit = budget.contactInstances;
    this.group.name = "street-atmosphere";
    this.geometry = new THREE.PlaneGeometry(1, 1, budget.decalSegments, budget.decalSegments).rotateX(-Math.PI / 2);
    this.poolCenters = lamps.map(l => new THREE.Vector3(l.x + Math.cos(l.rot) * 10, 0, l.z - Math.sin(l.rot) * 10));

    const poolTex = falloffTexture(budget.decalTexture, "pool");
    this.textures.push(poolTex);
    this.poolMat = terrainDecalMaterial({
      map: poolTex, color: "#ffbd6b", opacity: 0, blending: THREE.AdditiveBlending, fog: true,
      polygonOffset: true, polygonOffsetFactor: -4,
    }, 0.06);
    this.pools = new THREE.InstancedMesh(this.geometry, this.poolMat, Math.max(1, Math.min(lamps.length, this.poolLimit)));
    this.pools.count = 0;
    this.pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
    this.poolCenters.forEach((c, i) => {
      const r = 96 + ((i * 37) % 11);
      m.compose(v.set(c.x, 0, c.z), q, s.set(r, 1, r));
      this.poolMatrices.push(m.clone());
    });
    this.pools.renderOrder = 2;
    this.pools.visible = false;
    this.pools.frustumCulled = false;
    this.group.add(this.pools);

    if (footprints.length) {
      const tex = falloffTexture(budget.decalTexture, "contact");
      this.textures.push(tex);
      this.contactMat = terrainDecalMaterial({
        map: tex, color: "#141b28", opacity: 0.4, polygonOffset: true, polygonOffsetFactor: -3,
      }, 0.04);
      this.contact = new THREE.InstancedMesh(this.geometry, this.contactMat, Math.min(footprints.length, this.contactLimit));
      this.contact.count = 0;
      this.contact.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      footprints.forEach(f => {
        const spread = 14 + Math.min(26, f.h * 0.08);
        m.compose(v.set(f.x, 0, f.z), q, s.set(f.w + spread * 2, 1, f.d + spread * 2));
        this.contactMatrices.push(m.clone());
      });
      this.contact.renderOrder = 1;
      this.contact.frustumCulled = false;
      this.group.add(this.contact);
    }

    for (let i = 0; i < budget.lampLights; i++) {
      const light = new THREE.PointLight(0xffc67c, 0, 225, 1.55);
      light.castShadow = false;
      this.lights.push(light);
      this.assigned.push(-1);
      this.group.add(light);
    }
  }

  /** night: 0 day .. 1 full night. dt in seconds. Allocation-free per frame. */
  update(dt: number, px: number, pz: number, night: number) {
    const lit = Math.max(0, Math.min(1, (night - 0.15) / 0.6));
    this.poolMat.opacity = 0.36 * lit;
    if (this.contactMat) this.contactMat.opacity = 0.4 - 0.14 * lit;
    this.retarget -= dt;
    if (this.retarget <= 0) {
      this.retarget = 0.35;
      const best = this.best, n = this.lights.length;
      nearestIndices(this.poolCenters, px, pz, this.poolLimit, best, this.dist);
      this.pools.count = best.length;
      best.forEach((id, i) => this.pools.setMatrixAt(i, this.poolMatrices[id]));
      this.pools.instanceMatrix.needsUpdate = true;
      if (this.contact) {
        nearestIndices(this.footprints, px, pz, this.contactLimit, this.contactBest, this.contactDistances);
        this.contact.count = this.contactBest.length;
        this.contactBest.forEach((id, i) => this.contact!.setMatrixAt(i, this.contactMatrices[id]));
        this.contact.instanceMatrix.needsUpdate = true;
      }
      for (let i = 0; i < n; i++) {
        const idx = best[i] ?? -1;
        this.assigned[i] = idx;
        if (idx >= 0) {
          const c = this.poolCenters[idx];
          this.lights[i].position.set(c.x, 40, c.z);
        }
      }
    }
    this.pools.visible = lit > 0.01 && this.pools.count > 0;
    for (let i = 0; i < this.lights.length; i++) this.lights[i].intensity = this.assigned[i] >= 0 ? 3200 * lit : 0;
  }

  dispose() {
    this.pools.dispose();
    this.contact?.dispose();
    this.geometry.dispose();
    this.poolMat.dispose();
    this.contactMat?.dispose();
    this.textures.forEach(t => t.dispose());
    this.group.removeFromParent();
  }
}
