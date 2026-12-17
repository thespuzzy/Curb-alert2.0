import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Shared, allocation-free environment clock. One object for every renderer so
 * overlapping quality rebuilds never fight over separate copies.
 */
export const ENV_UNIFORMS = {
  uEnvTime: { value: 0 },
  uEnvDay: { value: 1 },
};

/**
 * Convert a 2D canvas grayscale heightfield (green channel) into a true
 * tangent-space RGB normal map so directional sunlight and headlights sculpt
 * micro-relief on asphalt, shingles, bark, and masonry.
 */
export function heightToNormalTexture(
  source: HTMLCanvasElement,
  strength = 2.5,
  wrap = true,
  anisotropy = 4,
): THREE.DataTexture {
  const w = source.width;
  const h = source.height;
  const ctx = source.getContext("2d")!;
  const src = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  const sample = (x: number, y: number) => {
    const sx = wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const sy = wrap ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return src[(sy * w + sx) * 4 + 1] / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      out[i] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round(((dy * inv) * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural outdoor photographic sky environment map for physically based IBL.
 * Gives car clearcoat, chrome, glass, puddles, and building windows authentic
 * sky gradients, cloud streaks, urban horizon silhouette, asphalt ground bounce,
 * and an HDR solar specular highlight at zero per-frame GPU cost.
 */
export function createOutdoorEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        // Natural photographic atmosphere (less cyan, crisp azure zenith, warm horizon haze).
        vec3 zenith = vec3(0.14, 0.36, 0.72);
        vec3 horizon = vec3(0.78, 0.84, 0.90);
        vec3 ground = vec3(0.12, 0.13, 0.14);
        vec3 bounce = vec3(0.24, 0.23, 0.21);
        vec3 col = y >= 0.0
          ? mix(horizon, zenith, pow(clamp(y, 0.0, 1.0), 0.55))
          : mix(bounce, ground, pow(clamp(-y, 0.0, 1.0), 0.42));
        // Soft sunlit cloud banks in reflections so curved car panels read metallic.
        float band = smoothstep(0.14, 0.45, y) * (1.0 - smoothstep(0.55, 0.85, y));
        float wave = 0.5 + 0.5 * sin(d.x * 5.2 + d.z * 3.8) * cos(d.z * 4.1 - d.x * 2.4);
        col = mix(col, vec3(1.18, 1.16, 1.12), band * wave * 0.42);
        // Dark urban building silhouette band right above horizon for realistic automotive reflections.
        float az = atan(d.z, d.x) * 14.0;
        float bldg = 0.03 + 0.065 * fract(sin(floor(az) * 127.1) * 43758.5);
        float city = smoothstep(-0.01, 0.015, y) * (1.0 - smoothstep(bldg, bldg + 0.025, y));
        col = mix(col, vec3(0.14, 0.16, 0.20), city * 0.65);
        // Bright warm solar specular hotspot (HDR > 1 for crisp clearcoat glint).
        vec3 sunDir = normalize(vec3(0.58, 0.54, 0.44));
        float sun = max(dot(d, sunDir), 0.0);
        col += vec3(1.0, 0.91, 0.76) * (pow(sun, 20.0) * 0.65 + pow(sun, 260.0) * 7.5);
        // Cool sky fill opposite sun.
        vec3 rimDir = normalize(vec3(-0.6, 0.35, -0.5));
        col += vec3(0.50, 0.68, 0.92) * pow(max(dot(d, rimDir), 0.0), 10.0) * 0.32;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });

  const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), skyMat);
  envScene.add(dome);
  const target = pmrem.fromScene(envScene, 0.022);
  dome.geometry.dispose();
  skyMat.dispose();
  pmrem.dispose();
  return target.texture;
}

/**
 * Procedural bark albedo + normal map for realistic tree trunks and branches.
 */
export function createBarkTextures(anisotropy = 4): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } {
  const w = 256, h = 256;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  const hc = document.createElement("canvas");
  hc.width = w; hc.height = h;
  const hg = hc.getContext("2d")!;

  g.fillStyle = "#4d3c2d";
  g.fillRect(0, 0, w, h);
  hg.fillStyle = "rgb(128,128,128)";
  hg.fillRect(0, 0, w, h);

  let s = 31337;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  // Vertical bark ridges and deep fissures
  for (let i = 0; i < 140; i++) {
    const x = rand() * w;
    const rw = 2 + rand() * 7;
    const dark = rand() < 0.45;
    g.fillStyle = dark ? `rgba(26,20,14,${0.32 + rand() * 0.35})` : `rgba(112,94,74,${0.22 + rand() * 0.28})`;
    hg.fillStyle = dark ? `rgba(38,38,38,${0.4 + rand() * 0.4})` : `rgba(220,220,220,${0.35 + rand() * 0.4})`;
    const y0 = rand() * h;
    const len = 40 + rand() * 160;
    g.fillRect(x, y0, rw, len);
    g.fillRect(x, y0 - h, rw, len);
    hg.fillRect(x, y0, rw, len);
    hg.fillRect(x, y0 - h, rw, len);
  }
  // Subtle lichen/moss flecks
  for (let i = 0; i < 45; i++) {
    g.fillStyle = `rgba(92,102,76,${0.12 + rand() * 0.16})`;
    g.beginPath();
    g.ellipse(rand() * w, rand() * h, 2 + rand() * 5, 1 + rand() * 3, rand() * 3, 0, Math.PI * 2);
    g.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  const normalMap = heightToNormalTexture(hc, 3.2, true, anisotropy);
  return { map, normalMap };
}

/**
 * Shared fine woven cloth/denim bump texture for realistic character clothing.
 */
export function createFabricBumpTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.sin(x * Math.PI * 0.5) * 0.5 + 0.5;
      const weft = Math.sin(y * Math.PI * 0.5) * 0.5 + 0.5;
      const twill = Math.sin((x + y) * 0.785) * 0.25;
      const v = Math.round(Math.max(0, Math.min(255, (0.45 + warp * 0.22 + weft * 0.22 + twill) * 255)));
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Sculpted branching tree trunk + organic multi-bough leaf canopy with baked
 * vertex-color interior ambient occlusion. Replaces 3 cartoon spheres on a stick
 * while staying a single pair of instanced meshes (zero extra draw calls).
 */
export function buildTreeGeometry(detailed: boolean): { trunk: THREE.BufferGeometry; foliage: THREE.BufferGeometry } {
  const prep = (g: THREE.BufferGeometry) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    if (!out.getAttribute("uv")) {
      out.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(out.getAttribute("position").count * 2), 2));
    }
    return out;
  };

  // 1. Trunk with root flare + organic spreading upper branches
  const trunkParts: THREE.BufferGeometry[] = [];
  const seg = detailed ? 10 : 7;
  // Root flare base
  const root = new THREE.CylinderGeometry(2.8, 4.4, 5.5, seg).translate(0, 2.75, 0);
  trunkParts.push(prep(root));
  // Tapered main trunk
  const main = new THREE.CylinderGeometry(1.75, 2.85, 20, seg).translate(0, 14.5, 0);
  trunkParts.push(prep(main));
  // 4 spreading limbs
  const limbs: [number, number, number, number, number][] = [
    [0.52, 0.3, 12, 1.25, 19],
    [-0.48, 1.9, 11.5, 1.2, 20],
    [0.45, 3.6, 11, 1.15, 21],
    [-0.42, 5.1, 10.5, 1.1, 18.5],
  ];
  for (const [tilt, yaw, len, rad, y0] of limbs) {
    const b = new THREE.CylinderGeometry(rad * 0.55, rad, len, detailed ? 7 : 5);
    b.translate(0, len * 0.5, 0);
    b.rotateZ(tilt);
    b.rotateY(yaw);
    b.translate(0, y0, 0);
    trunkParts.push(prep(b));
  }
  const trunk = mergeGeometries(trunkParts)!;
  trunkParts.forEach(g => g.dispose());
  trunk.computeBoundingSphere();

  // 2. Canopy built from alpha-tested leaf cards distributed over several boughs.
  //    Each card uses the canopy's outward sphere normal so the whole crown is lit
  //    as one volume, exactly like real foliage. Baked vertex AO darkens the core.
  const boughs: [number, number, number, number, number, number, number][] = detailed
    ? [
        // [x, y, z, rx, ry, rz, aoShade]
        [0, 39.5, 0, 11.5, 8.8, 11.5, 1.06],
        [-9.5, 32.5, 3.5, 9.5, 7.6, 9.2, 0.94],
        [9.8, 33.5, -2.8, 9.2, 7.4, 9.5, 0.96],
        [2.5, 32.0, 9.6, 9.0, 7.2, 8.8, 0.93],
        [-3.2, 33.0, -9.2, 9.4, 7.5, 8.8, 0.92],
        [-11.8, 26.8, -5.5, 8.2, 6.2, 7.8, 0.80],
        [11.2, 27.4, 5.8, 8.0, 6.0, 8.2, 0.82],
        [-5.8, 37.5, -5.2, 8.2, 6.8, 8.0, 1.02],
        [6.2, 37.8, 4.8, 8.0, 6.8, 7.8, 1.04],
        [0.4, 27.2, -10.5, 7.5, 5.8, 7.5, 0.78],
        [-0.8, 27.5, 10.2, 7.6, 5.8, 7.4, 0.80],
        [0, 29.5, 0, 9.0, 6.5, 9.0, 0.62], // shaded inner heart
      ]
    : [
        [0, 37.5, 0, 12.2, 9.5, 12.2, 1.04],
        [-9.5, 30.0, 3.0, 9.8, 7.6, 9.6, 0.90],
        [9.5, 31.0, -3.0, 9.6, 7.5, 9.6, 0.92],
        [2.0, 29.5, 9.0, 9.2, 7.2, 9.0, 0.88],
        [-2.5, 30.5, -9.0, 9.4, 7.2, 9.0, 0.86],
      ];

  let seed = 9173;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vertex = 0;
  const cardsPerBough = detailed ? 6 : 4;
  const cardSize = detailed ? 9.2 : 11.5;
  const uvArray: number[] = [];
  const foliage = new THREE.BufferGeometry();
  // (fill arrays in a second pass to keep the loop above simple)
  for (const [bx, by, bz, rx, ry, rz, baseAo] of boughs) {
    for (let c = 0; c < cardsPerBough; c++) {
      const z = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      const dx = r * Math.cos(a), dy = z, dz = r * Math.sin(a);
      const shell = 0.7 + rand() * 0.4;
      const cx = bx + dx * rx * shell, cy = by + dy * ry * shell, cz = bz + dz * rz * shell;
      const ux = Math.abs(dy) < 0.9 ? 0 : 1, uy = Math.abs(dy) < 0.9 ? 1 : 0;
      let t1x = uy * dz, t1y = -ux * dz, t1z = ux * dy - uy * dx;
      const tl = Math.hypot(t1x, t1y, t1z) || 1;
      t1x /= tl; t1y /= tl; t1z /= tl;
      const t2x = dy * t1z - dz * t1y, t2y = dz * t1x - dx * t1z, t2z = dx * t1y - dy * t1x;
      const roll = rand() * Math.PI * 2;
      const cr = Math.cos(roll), sr = Math.sin(roll);
      const ax = t1x * cr + t2x * sr, ay = t1y * cr + t2y * sr, az = t1z * cr + t2z * sr;
      const bxv = -t1x * sr + t2x * cr, byv = -t1y * sr + t2y * cr, bzv = -t1z * sr + t2z * cr;
      const size = cardSize * (0.8 + rand() * 0.45);
      const shade = Math.max(0.42, Math.min(1.12, baseAo * (0.68 + 0.36 * (dy * 0.5 + 0.5)) * (0.92 + rand() * 0.16)));
      const flipU = rand() < 0.5, flipV = rand() < 0.5;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        positions.push(cx + ax * sx * size + bxv * sy * size, cy + ay * sx * size + byv * sy * size, cz + az * sx * size + bzv * sy * size);
        normals.push(dx, dy, dz);
        colors.push(shade, shade, shade);
        const u = sx * 0.5 + 0.5, v = sy * 0.5 + 0.5;
        uvArray.push(flipU ? 1 - u : u, flipV ? 1 - v : v);
      }
      indices.push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
      vertex += 4;
    }
  }
  foliage.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  foliage.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  foliage.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  foliage.setAttribute("uv", new THREE.Float32BufferAttribute(uvArray, 2));
  foliage.setIndex(indices);
  foliage.computeBoundingSphere();
  return { trunk, foliage };
}

/**
 * Procedural leaf-cluster alpha texture: dozens of individually shaded leaves
 * with midribs, used on the canopy's alpha-tested cards. Tinted per tree by the
 * instance colour, so one texture serves every tree in the city.
 */
export function createLeafClusterTexture(anisotropy = 4, opaque = false): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, S, S);
  // Opaque variant (solid bushes): a dark leafy under-layer shows between leaves
  // instead of transparency, and every leaf is repeated across the tile edges.
  if (opaque) { g.fillStyle = "hsl(96, 26%, 27%)"; g.fillRect(0, 0, S, S); }
  let seed = 4242;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
  const count = opaque ? 380 : 260;
  for (let i = 0; i < count; i++) {
    const x = opaque ? rand() * S : 128 + gauss() * 58;
    const y = opaque ? rand() * S : 128 + gauss() * 58;
    if (x < 4 || x > S - 4 || y < 4 || y > S - 4) continue;
    const rx = 9 + rand() * 8, ry = 3.6 + rand() * 3.2;
    const rot = rand() * Math.PI * 2;
    const l = 44 + Math.floor(rand() * 34);
    for (const [ox, oy] of opaque ? [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]] : [[0, 0]]) {
    g.save();
    g.translate(x + ox, y + oy);
    g.rotate(rot);
    const grad = g.createLinearGradient(-rx, 0, rx, 0);
    grad.addColorStop(0, `hsl(92, 16%, ${l - 14}%)`);
    grad.addColorStop(0.55, `hsl(90, 18%, ${l + 6}%)`);
    grad.addColorStop(1, `hsl(86, 20%, ${l + 16}%)`);
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(-rx, 0);
    g.quadraticCurveTo(0, -ry * 1.6, rx, 0);
    g.quadraticCurveTo(0, ry * 1.6, -rx, 0);
    g.fill();
    g.strokeStyle = `hsla(95, 18%, ${l - 22}%, 0.85)`;
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(-rx * 0.85, 0);
    g.lineTo(rx * 0.85, 0);
    g.stroke();
    g.restore();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Architectural doorway geometry (normalized 1x1x1 unit footprint with origin at
 * floor center, matching the existing instanced doors transform). Includes
 * concrete threshold step, recessed casing frame, paneled door slab, upper
 * glass transom pane, stone lintel, and brass doorknob.
 */
export function buildDoorGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, r: number, gr: number, b: number, x: number, y: number, z: number) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    out.translate(x, y, z);
    const count = out.getAttribute("position").count;
    const color = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      color[i * 3] = r;
      color[i * 3 + 1] = gr;
      color[i * 3 + 2] = b;
    }
    out.setAttribute("color", new THREE.BufferAttribute(color, 3));
    if (!out.getAttribute("uv")) out.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    parts.push(out);
  };
  // Concrete doorstep / threshold
  add(new THREE.BoxGeometry(1.18, 0.06, 1.75), 0.72, 0.71, 0.68, 0, 0.03, 0);
  // Outer stone/wood door jamb casing (left, right, top lintel)
  add(new THREE.BoxGeometry(0.11, 0.96, 1.12), 0.82, 0.80, 0.76, -0.46, 0.51, 0);
  add(new THREE.BoxGeometry(0.11, 0.96, 1.12), 0.82, 0.80, 0.76, 0.46, 0.51, 0);
  add(new THREE.BoxGeometry(1.12, 0.09, 1.24), 0.78, 0.76, 0.72, 0, 0.985, 0);
  // Recessed main door leaf (rich weathered dark timber)
  add(new THREE.BoxGeometry(0.84, 0.90, 0.52), 0.34, 0.22, 0.14, 0, 0.50, 0);
  // Raised lower & mid architectural wood door panels (both faces)
  for (const sz of [-0.28, 0.28]) {
    add(new THREE.BoxGeometry(0.58, 0.26, 0.08), 0.27, 0.17, 0.10, 0, 0.27, sz);
    add(new THREE.BoxGeometry(0.58, 0.24, 0.08), 0.27, 0.17, 0.10, 0, 0.57, sz);
    // Upper recessed glass transom window pane
    add(new THREE.BoxGeometry(0.58, 0.14, 0.08), 0.16, 0.24, 0.30, 0, 0.81, sz);
    // Brass doorknob + backplate
    add(new THREE.BoxGeometry(0.06, 0.09, 0.14), 0.86, 0.72, 0.34, 0.28, 0.46, sz * 1.18);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach(g => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Slow drifting cloud shade on sunlit surfaces: visible daytime atmosphere and
 * movement with no extra draw or texture. Chains any existing hook and keeps
 * its cache identity (ground lawn vs sidewalk, facades, foliage).
 */
export function cloudShadeFinish(material: THREE.MeshStandardMaterial, strength = 0.32) {
  if (material.userData.cloudShade) return material;
  material.userData.cloudShade = true;
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const amount = strength.toFixed(2);
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.uEnvTime = ENV_UNIFORMS.uEnvTime;
    shader.uniforms.uEnvDay = ENV_UNIFORMS.uEnvDay;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCloudXZ;")
      .replace("#include <project_vertex>", `#include <project_vertex>
vec4 cloudWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
cloudWorld = instanceMatrix * cloudWorld;
#endif
vCloudXZ = (modelMatrix * cloudWorld).xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec2 vCloudXZ;
uniform float uEnvTime;
uniform float uEnvDay;
float cloudHash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float cloudNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(cloudHash(i), cloudHash(i+vec2(1,0)), f.x), mix(cloudHash(i+vec2(0,1)), cloudHash(i+vec2(1,1)), f.x), f.y); }`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
vec2 cloudP = (vCloudXZ + vec2(uEnvTime * 9.0, uEnvTime * 4.0)) / 620.0;
float cloudCover = cloudNoise(cloudP) * 0.65 + cloudNoise(cloudP * 2.3 + 7.1) * 0.35;
float cloudShade = 1.0 - smoothstep(0.5, 0.72, cloudCover) * ${amount} * uEnvDay;
reflectedLight.directDiffuse *= cloudShade;
reflectedLight.directSpecular *= cloudShade;`);
  };
  material.customProgramCacheKey = () => key + "|cloud-shade-" + amount;
  material.needsUpdate = true;
  return material;
}

/** Realistic organic leaf clusters with normal-perturbed micro-relief & sunlit translucency. */
export function foliageFinish(material: THREE.MeshStandardMaterial) {
  material.customProgramCacheKey = () => "foliage-clusters-sway-v3";
  material.onBeforeCompile = shader => {
    shader.uniforms.uEnvTime = ENV_UNIFORMS.uEnvTime;
    shader.uniforms.uEnvDay = ENV_UNIFORMS.uEnvDay;
    shader.vertexShader = shader.vertexShader.replace("#include <common>",
      "#include <common>\nvarying vec3 vLeafPosition;\nvarying float vLeafHeight;\nuniform float uEnvTime;")
      .replace("#include <project_vertex>", `
        // Breeze: a sub-unit sway of canopy tops only, phase-shifted by world
        // position. Visual only; collision and hiding volumes are untouched.
        {
          vec4 swayBase = vec4(transformed,1.0);
          #ifdef USE_INSTANCING
          swayBase = instanceMatrix * swayBase;
          #endif
          vec3 swayW = (modelMatrix * swayBase).xyz;
          float swayH = clamp((swayW.y - 8.0) / 40.0, 0.0, 1.0);
          float swayPhase = uEnvTime * 1.3 + swayW.x * 0.021 + swayW.z * 0.017;
          transformed.x += sin(swayPhase) * 0.55 * swayH;
          transformed.z += sin(swayPhase * 0.77 + 1.7) * 0.4 * swayH;
          vLeafHeight = swayH;
        }
        #include <project_vertex>
        vec4 leafWorld = vec4(transformed,1.0);
        #ifdef USE_INSTANCING
        leafWorld = instanceMatrix * leafWorld;
        #endif
        vLeafPosition = (modelMatrix * leafWorld).xyz;`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>",
      `#include <common>
varying vec3 vLeafPosition;
varying float vLeafHeight;
uniform float uEnvDay;
float leafHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float leafNoise(vec3 x){
  vec3 i = floor(x), f = fract(x);
  f = f*f*(3.0-2.0*f);
  return mix(
    mix(mix(leafHash(i+vec3(0,0,0)), leafHash(i+vec3(1,0,0)), f.x),
        mix(leafHash(i+vec3(0,1,0)), leafHash(i+vec3(1,1,0)), f.x), f.y),
    mix(mix(leafHash(i+vec3(0,0,1)), leafHash(i+vec3(1,0,1)), f.x),
        mix(leafHash(i+vec3(0,1,1)), leafHash(i+vec3(1,1,1)), f.x), f.y), f.z);
}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float leafFade = 1.0 - smoothstep(0.55, 2.4, length(fwidth(vLeafPosition)));
        float l1 = leafNoise(vLeafPosition * 0.42);
        float l2 = leafNoise(vLeafPosition * 1.35);
        float leafPattern = l1 * 0.6 + l2 * 0.4;
        // Deep organic shadow crevices between leaf bunches + sunlit outer tips.
        diffuseColor.rgb *= mix(1.0, 0.80 + leafPattern * 0.38, leafFade);
        float crown = clamp(vLeafHeight, 0.0, 1.0);
        diffuseColor.rgb *= mix(0.76, 1.12, crown);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.14, 0.78),
          crown * l2 * uEnvDay * 0.34);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        {
          float lf = 1.0 - smoothstep(0.45, 2.1, length(fwidth(vLeafPosition)));
          if (lf > 0.01) {
            float bh = leafNoise(vLeafPosition * 1.15);
            vec3 dpdx = dFdx(vViewPosition);
            vec3 dpdy = dFdy(vViewPosition);
            vec3 r1 = cross(dpdy, normal);
            vec3 r2 = cross(normal, dpdx);
            float det = dot(dpdx, r1);
            if (abs(det) > 1e-6) {
              vec3 surfGrad = sign(det) * (dFdx(bh) * r1 + dFdy(bh) * r2);
              normal = normalize(abs(det) * normal - surfGrad * 0.35 * lf);
            }
          }
        }`);
  };
  return material;
}

/** One background draw, no textures or additional lights. Owned by the renderer. */
export class NeighborhoodSky {
  readonly material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      horizon: { value: new THREE.Color() }, zenith: { value: new THREE.Color() },
      sunDirection: { value: new THREE.Vector3(0, 1, 0) }, daylight: { value: 1 },
      time: { value: 0 }, sunset: { value: 0 }, haze: { value: new THREE.Color() },
    },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 horizon, zenith, sunDirection;
      uniform float daylight, time, sunset;
      uniform vec3 haze;
      varying vec3 vDirection;
      float h11(float x){ return fract(sin(x*91.17)*43758.5453); }
      // Stepped rooftop silhouette for a distant ring of neighborhoods.
      float skyline(float a, float scale, float seed, float base, float amp) {
        float c = floor(a*scale);
        float f = fract(a*scale);
        float tall = h11(c+seed);
        float h = base + amp*tall*tall;
        // occasional pitched roof / water tower notch
        h += step(0.75,h11(c+seed*3.1)) * amp*0.25 * (1.0-abs(f-0.5)*2.0);
        return h;
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        vec2 k = vec2(127.1,311.7);
        float a = fract(sin(dot(i,k))*43758.5453);
        float b = fract(sin(dot(i+vec2(1,0),k))*43758.5453);
        float c = fract(sin(dot(i+vec2(0,1),k))*43758.5453);
        float d = fract(sin(dot(i+vec2(1,1),k))*43758.5453);
        return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
      }
      void main() {
        vec3 dir = normalize(vDirection);
        vec3 sDir = normalize(sunDirection);
        float h = max(dir.y,0.0);
        vec3 color = mix(horizon,zenith,pow(h,0.52));
        // Atmospheric Mie forward scatter glow around the sun near golden hour.
        float sunDot = max(dot(dir,sDir),0.0);
        color += vec3(1.0,0.68,0.36) * pow(sunDot, 5.0) * (0.14 * daylight + 0.34 * sunset) * (1.0 - smoothstep(0.15, 0.7, h));
        // Multi-octave layered cumulus clouds with sunlit warm edges.
        vec2 p = dir.xz / max(0.20, h) * 2.4 + vec2(time*0.011, time*0.0045);
        float c1 = noise(p);
        float c2 = noise(p*2.15 + vec2(4.2, -2.7));
        float c3 = noise(p*4.5 + vec2(-1.8, 6.1));
        float cloud = c1*0.56 + c2*0.30 + c3*0.14;
        float cloudMask = smoothstep(0.54,0.79,cloud)
          * smoothstep(0.03,0.18,h) * (1.0-smoothstep(0.68,0.96,h));
        float cloudLit = smoothstep(0.45, 0.82, c1*0.6 + c2*0.4) * 0.6 + pow(sunDot, 4.0) * 0.5;
        vec3 cloudShadow = mix(vec3(0.14,0.18,0.28), mix(horizon,vec3(0.66,0.75,0.88),0.55), daylight);
        vec3 cloudBright = mix(vec3(0.28,0.33,0.45), vec3(1.0,0.99,0.96), daylight);
        cloudBright = mix(cloudBright, vec3(1.0,0.76,0.52), sunset*0.65);
        vec3 cloudCol = mix(cloudShadow, cloudBright, clamp(cloudLit, 0.0, 1.0));
        color = mix(color, cloudCol, cloudMask*mix(0.26,0.62,daylight));
        // Crisp twinkling stars and soft-halo moon at night.
        float night = 1.0-daylight;
        vec2 sp = floor(dir.xz/max(0.24,h)*155.0);
        float sRand = fract(sin(dot(sp,vec2(12.99,78.23)))*43758.55);
        float twinkle = 0.72 + 0.28 * sin(time * 2.2 + sRand * 62.8);
        float star = step(0.9955, sRand) * twinkle;
        color += mix(vec3(0.82,0.90,1.0), vec3(1.0,0.92,0.78), fract(sRand*37.0))
          * star * night * smoothstep(0.10,0.38,h) * (1.0-cloudMask) * 0.95;
        vec3 moonDir = normalize(vec3(-0.45,0.55,0.4));
        float moon = max(dot(dir,moonDir),0.0);
        color += vec3(0.82,0.88,1.0) * (smoothstep(0.9992,0.9996,moon)*1.05 + pow(moon,48.0)*0.12) * night;
        // Warm city-light dome at night and sun-bleached haze by day near the horizon.
        float lowBand = 1.0-smoothstep(0.0,0.22,h);
        color = mix(color, haze, lowBand*0.52);
        color += vec3(0.62,0.34,0.16) * lowBand * night * 0.28;
        // Two distant skyline layers fade into the haze for depth beyond the map.
        float a = atan(dir.z, dir.x) / 6.2831853 + 0.5;
        float far1 = skyline(a, 90.0, 3.0, 0.025, 0.055);
        float far2 = skyline(a, 55.0, 11.0, 0.012, 0.082);
        vec3 layer1 = mix(haze, zenith, 0.22) * mix(0.50,0.90,daylight);
        vec3 layer2 = mix(haze, zenith*0.65, 0.36) * mix(0.38,0.76,daylight);
        float ey = dir.y;
        if (ey < far1 && ey > -0.02) color = mix(color, layer1, 0.78);
        if (ey < far2 && ey > -0.02) {
          color = mix(color, layer2, 0.88);
          // distant lit windows at night
          vec2 wc = floor(vec2(a*1400.0, ey*420.0));
          float wHash = fract(sin(dot(wc,vec2(7.13,157.1)))*4375.85);
          float lit = step(0.84, wHash);
          vec3 winTone = mix(vec3(1.0,0.76,0.42), vec3(0.75,0.90,1.0), step(0.96, wHash));
          color += winTone * lit * night * 0.45;
        }
        // Crisp sun disc + corona.
        color += vec3(1.0,0.84,0.52) * (pow(sunDot,72.0)*0.18 + pow(sunDot,1400.0)*0.85) * daylight;
        gl_FragColor = vec4(color,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  private white = new THREE.Color(1, 1, 1);
  private nightZenith = new THREE.Color("#081022");
  private dayZenith = new THREE.Color("#225d9e");
  private duskZenith = new THREE.Color("#52548f");
  readonly mesh = new THREE.Mesh(new THREE.SphereGeometry(2300, 28, 18), this.material);

  constructor() {
    this.mesh.renderOrder = -1000;
    this.mesh.frustumCulled = false;
  }

  update(x: number, z: number, day: number, sunset: number, horizon: THREE.Color, sun: THREE.Vector3, time = 0) {
    this.material.uniforms.time.value = time;
    this.material.uniforms.sunset.value = sunset;
    this.material.uniforms.haze.value.copy(horizon).lerp(this.white, 0.14 * day);
    this.mesh.position.set(x, 0, z);
    this.material.uniforms.horizon.value.copy(horizon);
    this.material.uniforms.zenith.value.copy(this.nightZenith).lerp(this.dayZenith, day).lerp(this.duskZenith, sunset * 0.42);
    this.material.uniforms.sunDirection.value.copy(sun);
    this.material.uniforms.daylight.value = day;
  }
}

/** Detailed bins remain a single mutable instance per interactable, including lids. */
export function binGeometry(kind: "can" | "dumpster", detailed: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, shade: number, x: number, y: number, z: number) => {
    if (g.index) {
      const original = g;
      g = g.toNonIndexed();
      original.dispose();
    }
    g.translate(x, y, z);
    const color = new Float32Array(g.getAttribute("position").count * 3);
    for (let i = 0; i < color.length; i++) color[i] = shade;
    g.setAttribute("color", new THREE.BufferAttribute(color, 3));
    parts.push(g);
  };
  const box = (w: number, h: number, d: number, s: number, x: number, y: number, z: number) =>
    add(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.45, h * 0.2)), s, x, y, z);
  if (kind === "can") {
    add(new THREE.CylinderGeometry(6.5, 5.5, 14, detailed ? 24 : 12), 1, 0, 7, 0);
    add(new THREE.CylinderGeometry(6.75, 6.75, 1.2, detailed ? 24 : 12), 0.48, 0, 14.4, 0);
    box(3.8, 0.8, 1.1, 0.28, 0, 15.2, 0);
    if (detailed) for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      add(new THREE.CylinderGeometry(0.22, 0.22, 10, 5), 0.72, Math.cos(a)*5.95, 7, Math.sin(a)*5.95);
    }
  } else {
    box(28, 16, 17, 1, 0, 8, 0);
    box(28.5, 1.2, 17.5, 0.38, 0, 16.5, 0);
    box(0.5, 0.3, 16.5, 0.18, 0, 17.2, 0);
    for (const x of [-7, 7]) box(3.5, 0.8, 1.1, 0.16, x, 17.5, 5.5);
    if (detailed) {
      for (const x of [-10, 0, 10]) for (const z of [-8.5, 8.5])
        box(0.65, 11, 0.6, 0.72, x, 8, z);
      for (const x of [-11, 11]) for (const z of [-6, 6])
        add(new THREE.CylinderGeometry(1.5, 1.5, 1.4, 10).rotateZ(Math.PI/2), 0.12, x, 1, z);
    }
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach(g => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}
