import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Sculpted replacement art for the things that were still built from stacked
 * primitives: people's limbs and hands, tents, and trash cans.
 *
 * Every mesh here is one continuous surface rather than parts glued together,
 * which is what makes a form read as solid under moving light. Geometry is
 * generated once and shared by all instances, so the detail adds no draw calls.
 */

export type Build = "skinny" | "average" | "chunky";

const BUILD_FACTOR: Record<Build, { mass: number; shoulder: number; hip: number }> = {
  skinny: { mass: 0.86, shoulder: 0.93, hip: 0.92 },
  average: { mass: 1, shoulder: 1, hip: 1 },
  chunky: { mass: 1.2, shoulder: 1.08, hip: 1.12 },
};

/**
 * Revolve a radius profile around the Y axis, bending it along a curve.
 * Unlike a capsule this produces a continuous surface whose thickness follows
 * the profile, so shoulders, elbows, wrists, thighs and calves read as one
 * form with real joints instead of stacked tubes.
 */
function limb(
  profile: [number, number][],
  bend: (t: number) => [number, number],
  around = 14,
  squash = 0.88,
): THREE.BufferGeometry {
  const rows = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const length = profile[rows - 1][0] - profile[0][0];
  for (let r = 0; r < rows; r++) {
    const [y, radius] = profile[r];
    const t = (y - profile[0][0]) / length;
    const [cx, cz] = bend(t);
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2;
      positions.push(cx + Math.cos(a) * radius, y, cz + Math.sin(a) * radius * squash);
      uvs.push(i / around, t);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let i = 0; i < around; i++) {
      const a = r * around + i;
      const b = r * around + ((i + 1) % around);
      indices.push(a, b, a + around, b, b + around, a + around);
    }
  }
  // Close each end with a single centre vertex fanned to the last ring. The
  // profiles below already taper almost to a point there, so this reads as a
  // rounded cap rather than a flat disc.
  for (const [row, dir] of [[0, -1], [rows - 1, 1]] as [number, number][]) {
    const [y, radius] = profile[row];
    const [cx, cz] = bend((y - profile[0][0]) / length);
    const centre = positions.length / 3;
    positions.push(cx, y + dir * radius * 0.7, cz);
    uvs.push(0.5, row === 0 ? 0 : 1);
    for (let i = 0; i < around; i++) {
      const a = row * around + i;
      const b = row * around + ((i + 1) % around);
      indices.push(centre, dir > 0 ? a : b, dir > 0 ? b : a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry) {
  let geometry = cache.get(key);
  if (!geometry) {
    geometry = make();
    geometry.userData.sharedAvatarArt = true;
    cache.set(key, geometry);
  }
  return geometry;
}

/**
 * A swept tube: circular cross-sections placed along a path, each oriented so
 * the tube turns smoothly. This is the same construction as a lathe, but along
 * an arbitrary curve, which is what lets a finger curl and a thumb splay.
 */
export function tube(path: [number, number, number, number][], segments = 10): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const points = path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  for (let k = 0; k < path.length; k++) {
    const centre = points[k];
    // tangent from neighbours, so the ring sits square to the path
    const prev = points[Math.max(0, k - 1)], next = points[Math.min(points.length - 1, k + 1)];
    const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
    const up = Math.abs(tangent.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(up, tangent).normalize();
    const other = new THREE.Vector3().crossVectors(tangent, side).normalize();
    const radius = path[k][3];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const r = new THREE.Vector3().addScaledVector(side, Math.cos(a) * radius).addScaledVector(other, Math.sin(a) * radius);
      pos.push(centre.x + r.x, centre.y + r.y, centre.z + r.z);
      uv.push(i / segments, k / (path.length - 1));
    }
  }
  for (let k = 0; k < path.length - 1; k++) for (let i = 0; i < segments; i++) {
    const a = k * segments + i, b = k * segments + ((i + 1) % segments);
    const c = a + segments, d = b + segments;
    idx.push(a, b, c, b, d, c);
  }
  // round off both ends with a centre vertex
  for (const [k, dir] of [[0, -1], [path.length - 1, 1]] as [number, number][]) {
    const centre = points[k], radius = path[k][3];
    const prev = points[Math.max(0, k - 1)], next = points[Math.min(points.length - 1, k + 1)];
    const tangent = new THREE.Vector3().subVectors(next, prev).normalize().multiplyScalar(dir);
    const tip = pos.length / 3;
    pos.push(centre.x + tangent.x * radius * 0.8, centre.y + tangent.y * radius * 0.8, centre.z + tangent.z * radius * 0.8);
    uv.push(0.5, dir < 0 ? 0 : 1);
    for (let i = 0; i < segments; i++) {
      const a = k * segments + i, b = k * segments + ((i + 1) % segments);
      idx.push(tip, dir > 0 ? a : b, dir > 0 ? b : a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * A hand: a flattened palm (a fat, short tube lying across the knuckles), four
 * tapered fingers that curl gently inward, and a thumb splayed off to the side.
 * The pieces overlap where they join, as they do on a real hand, so there is no
 * visible seam and nothing to tear.
 */
function buildHand(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Palm runs from the wrist (top) down to the knuckles. It is wide in X, thin in Z.
  const palm = tube([[0, 1.3, 0, 0.9], [0, 0.6, 0.02, 1.35], [0, -0.3, 0.06, 1.6], [0, -1.2, 0.1, 1.68], [0, -2.0, 0.14, 1.58], [0, -2.45, 0.18, 1.35]], 14);
  palm.scale(1, 1, 0.42);
  parts.push(palm);
  // Fingers hang from the knuckle line. Each is a tube that steps forward as it
  // goes down, which reads as a relaxed curl.
  const fingerX = [-1.14, -0.38, 0.38, 1.14];
  const fingerLen = [2.3, 2.7, 2.45, 1.9];
  const fingerR = [0.37, 0.39, 0.36, 0.32];
  for (let f = 0; f < 4; f++) {
    const x = fingerX[f], len = fingerLen[f], r = fingerR[f];
    const z = 0.14;
    parts.push(tube([
      [x, -2.1, z, r * 1.05],
      [x, -2.1 - len * 0.4, z + 0.1, r],
      [x, -2.1 - len * 0.72, z + 0.34, r * 0.88],
      [x, -2.1 - len, z + 0.72, r * 0.62],
    ], 10));
  }
  // Thumb leaves the outer edge of the palm, pointing down and forward.
  parts.push(tube([
    [-1.25, -0.55, 0.3, 0.5],
    [-1.8, -1.05, 0.5, 0.46],
    [-2.2, -1.7, 0.82, 0.4],
    [-2.42, -2.35, 1.2, 0.32],
    [-2.5, -2.8, 1.5, 0.2],
  ], 10));
  const merged = mergeGeometries(parts.map(g => g.toNonIndexed()))!;
  parts.forEach(g => g.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Limb set for one body build. Coordinates match the rig pivots the game
 * already animates: arms hang from the shoulder at the origin and reach down
 * about 13 units to the wrist; legs hang from the hip and reach the ankle.
 */
export function limbArt(build: Build, feminine = false) {
  const f = BUILD_FACTOR[build];
  const scale = (value: number) => +(value * f.mass).toFixed(3);
  const shape = (value: number, key: "shoulder" | "hip") => +(value * f[key]).toFixed(3);
  // Every arm profile starts with a small radius and swells to the deltoid, so
  // the shoulder closes in a rounded cap that tucks into the torso.
  const femTag = feminine ? "-f" : "";
  return {
    /** Bare arm (tank top): deltoid, a soft elbow, tapering forearm. */
    armSkin: cached(`arm-skin-${build}${femTag}`, () =>
      feminine
        ? limb([
            [1.35, scale(0.55)], [1.05, scale(1.18)], [0.45, scale(1.56)], [-0.3, shape(1.68, "shoulder")], [-1.4, shape(1.66, "shoulder")],
            [-2.8, scale(1.56)], [-4.3, scale(1.42)], [-5.7, scale(1.3)], [-6.5, scale(1.28)], [-7.5, scale(1.32)], [-8.9, scale(1.24)],
            [-10.5, scale(1.06)], [-11.85, scale(0.9)], [-12.8, scale(0.55)],
          ], t => [0, Math.sin(t * Math.PI * 0.5) * 0.24], 14, 0.92)
        : limb([
            [1.7, scale(0.7)], [1.35, scale(1.6)], [0.8, scale(2.14)], [0.2, shape(2.34, "shoulder")], [-1.2, shape(2.36, "shoulder")],
            [-2.6, scale(2.2)], [-4.2, scale(1.92)], [-5.6, scale(1.74)], [-6.4, scale(1.72)], [-7.4, scale(1.84)], [-8.8, scale(1.78)],
            [-10.4, scale(1.5)], [-11.8, scale(1.24)], [-12.8, scale(0.7)],
          ], t => [-Math.sin(t * Math.PI) * 0.5, Math.sin(t * Math.PI * 0.5) * 0.3])),
    /** Sleeved arm (long sleeves): cloth is slightly fuller than skin beneath. */
    armCloth: cached(`arm-cloth-${build}${femTag}`, () =>
      feminine
        ? limb([
            [1.45, scale(0.62)], [1.1, scale(1.32)], [0.5, scale(1.76)], [-0.25, shape(1.92, "shoulder")], [-1.4, shape(1.92, "shoulder")],
            [-2.9, scale(1.82)], [-4.4, scale(1.66)], [-5.8, scale(1.54)], [-6.6, scale(1.52)], [-7.6, scale(1.56)], [-9.0, scale(1.48)],
            [-10.6, scale(1.28)], [-11.75, scale(1.1)], [-12.3, scale(0.65)],
          ], t => [0, Math.sin(t * Math.PI * 0.5) * 0.24], 14, 0.92)
        : limb([
            [1.75, scale(0.75)], [1.4, scale(1.75)], [0.85, scale(2.42)], [0.2, shape(2.68, "shoulder")], [-1.2, shape(2.7, "shoulder")],
            [-2.8, scale(2.5)], [-4.4, scale(2.18)], [-5.8, scale(2.0)], [-6.6, scale(1.98)], [-7.6, scale(2.1)], [-9.0, scale(2.02)],
            [-10.6, scale(1.74)], [-11.7, scale(1.46)], [-12.3, scale(0.8)],
          ], t => [-Math.sin(t * Math.PI) * 0.5, Math.sin(t * Math.PI * 0.5) * 0.3])),
    /** Short sleeve: fitted cap sleeve for female, fuller sleeve for male. */
    sleeve: cached(`sleeve-${build}${femTag}`, () =>
      feminine
        ? limb([
            [1.48, scale(0.6)], [1.12, scale(1.34)], [0.52, scale(1.78)], [-0.25, shape(1.94, "shoulder")], [-1.35, shape(1.92, "shoulder")],
            [-2.5, scale(1.78)], [-3.3, scale(1.66)], [-3.7, scale(1.56)],
          ], () => [0, 0.08], 14, 0.92)
        : limb([
            [1.85, scale(0.75)], [1.5, scale(1.8)], [0.95, scale(2.48)], [0.2, shape(2.74, "shoulder")], [-1.2, shape(2.76, "shoulder")],
            [-2.6, scale(2.5)], [-3.6, scale(2.28)], [-4.0, scale(2.12)],
          ], t => [-Math.sin(t * 0.3 * Math.PI) * 0.22, 0])),
    /** Trouser leg: seat, thigh, knee break, calf, ankle. */
    leg: cached(`leg-${build}`, () =>
      limb([
        [5.9, scale(1.2)], [5.4, scale(2.5)], [4.6, shape(2.82, "hip")], [2.6, scale(2.72)], [0.4, scale(2.46)], [-1.4, scale(2.24)],
        [-2.2, scale(2.2)], [-3.2, scale(2.36)], [-5.2, scale(2.3)], [-7.4, scale(1.94)], [-9.6, scale(1.56)],
        [-11.4, scale(1.36)], [-12.2, scale(0.8)],
      ], t => [0, -Math.sin(t * Math.PI) * 0.35], 14, 0.94)),
    /** Neck with a trapezius flare (male) or graceful slim taper (female). */
    neck: cached(`neck-${build}${femTag}`, () =>
      feminine
        ? limb([[0, scale(1.0)], [0.35, scale(1.95)], [0.95, scale(1.58)], [1.9, scale(1.42)], [3.3, scale(1.38)], [4.25, scale(0.75)]], () => [0, 0], 12, 0.92)
        : limb([[0, scale(1.2)], [0.3, scale(2.4)], [0.8, scale(2.06)], [1.8, scale(1.82)], [3.2, scale(1.74)], [4.1, scale(0.9)]], () => [0, 0], 12, 0.9)),
    hand: cached("hand", buildHand),
  };
}

// ---------------------------------------------------------------------------
// Legs: shared anatomy and trouser cuts
// ---------------------------------------------------------------------------

export type LegStyle = "skin" | "jeans" | "sweats" | "cargo" | "leggings" | "shorts";

/**
 * One leg surface in leg-local units (hip pivot at y = 0, ankle near y = -12):
 * a radius profile from top to bottom plus a forward/back centre-line, so the
 * knee cap can sit forward and the calf can swell out behind.
 */
export interface LegShape {
  key: string;
  profile: [number, number][];
  bend: (y: number) => number;
  squash: number;
}

const LEG_MASS: Record<Build, number> = { skinny: 0.88, average: 1, chunky: 1.18 };
const bell = (y: number, centre: number, width: number) => Math.exp(-(((y - centre) / width) ** 2));
const ramp = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * Bare leg (average build). The top is a rounded ball joint that stays inside
 * the hips even mid-stride; below it: full thigh, a defined knee, a calf and a
 * slim ankle that disappears into the sneaker.
 */
const SKIN_LEG: [number, number][] = [
  [2.9, 0.9], [2.55, 2.05], [1.9, 2.62], [1.0, 2.8], [0, 2.74], [-1.2, 2.58], [-2.5, 2.33], [-3.8, 2.06],
  [-5.0, 1.84], [-5.9, 1.74], [-6.7, 1.78], [-7.6, 1.95], [-8.5, 1.98], [-9.5, 1.78], [-10.4, 1.46],
  [-11.2, 1.24], [-11.9, 1.16], [-12.3, 0.8],
];

/** Trouser cuts: cloth eases over the thigh and falls from the knee according to the cut. */
const PANTS_LEG: Record<"jeans" | "sweats" | "cargo" | "shorts", [number, number][]> = {
  jeans: [
    [2.9, 0.95], [2.55, 2.15], [1.9, 2.74], [1.0, 2.92], [0, 2.86], [-1.2, 2.7], [-2.5, 2.48], [-3.8, 2.28],
    [-5.0, 2.16], [-5.9, 2.12], [-6.7, 2.12], [-7.6, 2.14], [-8.5, 2.12], [-9.5, 2.06], [-10.4, 2.02],
    [-11.2, 2.0], [-11.75, 2.02], [-12.05, 1.3],
  ],
  // Roomy fleece gathered into an elastic ankle cuff.
  sweats: [
    [2.9, 1.0], [2.55, 2.25], [1.9, 2.86], [1.0, 3.05], [0, 3.02], [-1.2, 2.92], [-2.5, 2.78], [-3.8, 2.64],
    [-5.0, 2.56], [-5.9, 2.54], [-6.7, 2.54], [-7.6, 2.54], [-8.5, 2.5], [-9.5, 2.4], [-10.2, 2.22],
    [-10.75, 1.72], [-11.6, 1.6], [-12.0, 1.1],
  ],
  // Baggy straight leg that stacks on the shoe.
  cargo: [
    [2.9, 1.0], [2.55, 2.22], [1.9, 2.82], [1.0, 3.02], [0, 2.98], [-1.2, 2.86], [-2.5, 2.7], [-3.8, 2.54],
    [-5.0, 2.46], [-5.9, 2.42], [-6.7, 2.4], [-7.6, 2.38], [-8.5, 2.34], [-9.5, 2.3], [-10.4, 2.26],
    [-11.2, 2.24], [-11.75, 2.26], [-12.05, 1.4],
  ],
  // Ends just above the knee; the bare leg continues below.
  shorts: [
    [2.9, 1.0], [2.55, 2.22], [1.9, 2.84], [1.0, 3.04], [0, 3.0], [-1.2, 2.94], [-2.4, 2.88], [-3.4, 2.86],
    [-4.2, 2.86], [-4.5, 2.2],
  ],
};

/** Feminine proportions: fuller soft thigh, slim knee, sculpted calf and dainty ankle. */
function feminineLeg(y: number, bare: boolean) {
  return bare
    ? 1 + 0.125 * bell(y, 0.9, 2.5) - 0.095 * bell(y, -5.75, 1.2) + 0.045 * bell(y, -8.25, 1.15) - 0.15 * ramp(-9.6, -11.5, y)
    : 1 + 0.09 * bell(y, 0.9, 2.5) - 0.055 * bell(y, -5.75, 1.35) - 0.05 * ramp(-9.6, -11.5, y);
}

const shapeCache = new Map<string, LegShape>();
export function legShape(build: Build, feminine: boolean, style: LegStyle): LegShape {
  const key = `${style}|${build}|${feminine ? "f" : "m"}`;
  let shape = shapeCache.get(key);
  if (shape) return shape;
  const bare = style === "skin" || style === "leggings";
  const base = bare ? SKIN_LEG : PANTS_LEG[style as keyof typeof PANTS_LEG];
  const mass = LEG_MASS[build];
  const profile = base.map(([y, r]) => {
    let radius = r * mass * (feminine ? feminineLeg(y, bare) : 1);
    if (style === "leggings") radius = radius * 1.03 + 0.05;
    return [y, +radius.toFixed(4)] as [number, number];
  });
  // Knee cap forward, calf behind; trousers only hint at both.
  const bend = bare
    ? (y: number) => 0.14 * bell(y, 0.8, 2.2) + 0.2 * bell(y, -5.9, 0.75) - 0.34 * bell(y, -8.3, 1.3)
    : (y: number) => 0.1 * bell(y, 0.8, 2.2) + 0.06 * bell(y, -5.9, 1.0) - 0.12 * bell(y, -8.3, 1.6);
  shape = { key, profile, bend, squash: bare ? 0.92 : 0.94 };
  shapeCache.set(key, shape);
  return shape;
}

/** Radius of a leg surface at a leg-local height. */
export function legRadius(shape: LegShape, y: number): number {
  const p = shape.profile;
  if (y >= p[0][0]) return p[0][1];
  for (let k = 1; k < p.length; k++) {
    if (y >= p[k][0]) {
      const [y0, r0] = p[k - 1];
      const [y1, r1] = p[k];
      return r0 + (r1 - r0) * ((y - y0) / (y1 - y0));
    }
  }
  return p[p.length - 1][1];
}

/** Average the duplicated seam column's normals so the UV seam leaves no shading line. */
function weldSeam(geometry: THREE.BufferGeometry, rows: number, cols: number) {
  const n = geometry.getAttribute("normal");
  for (let r = 0; r < rows; r++) {
    const a = r * cols, b = r * cols + cols - 1;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const len = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / len, y / len, z / len);
    n.setXYZ(b, x / len, y / len, z / len);
  }
  n.needsUpdate = true;
}

/** The leg itself: a lathe of the profile along the bent centre-line, with rounded ends. */
export function legMesh(shape: LegShape, around = 18): THREE.BufferGeometry {
  return cached(`legmesh|${shape.key}|${around}`, () => {
    const p = shape.profile, rows = p.length, cols = around + 1;
    const yTop = p[0][0], yBottom = p[rows - 1][0];
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let r = 0; r < rows; r++) {
      const [y, radius] = p[r];
      const cz = shape.bend(y);
      for (let i = 0; i < cols; i++) {
        const a = (i / around) * Math.PI * 2;
        pos.push(Math.cos(a) * radius, y, cz + Math.sin(a) * radius * shape.squash);
        uv.push(i / around, (yTop - y) / (yTop - yBottom));
      }
    }
    for (let r = 0; r < rows - 1; r++) for (let i = 0; i < around; i++) {
      const a = r * cols + i, b = a + 1, c = a + cols, d = b + cols;
      idx.push(a, b, c, b, d, c);
    }
    for (const [row, dir] of [[0, 1], [rows - 1, -1]] as [number, number][]) {
      const [y, radius] = p[row];
      const centre = pos.length / 3;
      pos.push(0, y + dir * radius * 0.45, shape.bend(y));
      uv.push(0.5, row === 0 ? 0 : 1);
      for (let i = 0; i < around; i++) {
        const a = row * cols + i, b = a + 1;
        if (dir > 0) idx.push(centre, b, a); else idx.push(centre, a, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    weldSeam(g, rows, cols);
    return g;
  });
}

/**
 * A patch that follows a leg surface exactly, lifted `lift` units off it:
 * seams, stripes, hems, pockets, rips and socks. Angles use the leg's own
 * convention (0 = +x, π/2 = front, π = -x, 3π/2 = back); y0 is above y1 and
 * a1 is greater than a0. `puff` pillows the middle so pockets read as volume.
 */
export function legPatch(shape: LegShape, y0: number, y1: number, a0: number, a1: number, lift: number, rows = 4, cols = 6, puff = 0, ragged = 0): THREE.BufferGeometry {
  const key = `legpatch|${shape.key}|${[y0, y1, a0, a1, lift, rows, cols, puff, ragged].map((v) => +v.toFixed(3)).join(",")}`;
  return cached(key, () => {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const mid = (a0 + a1) / 2, half = (a1 - a0) / 2;
    for (let r = 0; r <= rows; r++) {
      const v = r / rows, y = y0 + (y1 - y0) * v;
      const cz = shape.bend(y);
      // Ragged patches (rips) narrow to a lens and get uneven torn edges row by row.
      const taper = ragged ? 0.35 + 0.65 * Math.sin(Math.PI * v) : 1;
      const left = ragged ? ragged * half * (0.5 + 0.5 * Math.sin(r * 2.7 + a0 * 13.1)) : 0;
      const right = ragged ? ragged * half * (0.5 + 0.5 * Math.sin(r * 3.9 + a1 * 7.7)) : 0;
      const ra0 = mid - half * taper + left, ra1 = mid + half * taper - right;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols, a = ra0 + (ra1 - ra0) * u;
        const radius = legRadius(shape, y) + lift + puff * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
        pos.push(Math.cos(a) * radius, y, cz + Math.sin(a) * radius * shape.squash);
        uv.push(u, v);
      }
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c, b = a + 1, cc = a + cols + 1, d = cc + 1;
      idx.push(a, b, cc, b, d, cc);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

/**
 * Normalise a part for merging: non-indexed, and carrying exactly the four
 * attributes every other part has (position, normal, uv, colour). Extra
 * attributes would make `mergeGeometries` reject the whole set.
 */
function colouredPart(geometry: THREE.BufferGeometry, shade: number): THREE.BufferGeometry {
  let flat = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  if (flat !== geometry) geometry.dispose();
  for (const name of Object.keys(flat.attributes)) {
    if (!["position", "normal", "uv", "color"].includes(name)) flat.deleteAttribute(name);
  }
  if (!flat.getAttribute("normal")) flat.computeVertexNormals();
  if (!flat.getAttribute("uv")) {
    flat.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(flat.getAttribute("position").count * 2), 2));
  }
  const count = flat.getAttribute("position").count;
  flat.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 3).fill(shade), 3));
  return flat;
}

/** Merge parts, or return an empty (but valid) geometry rather than crashing a scene. */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  parts.forEach(g => g.dispose());
  if (!merged) {
    console.error("Prop geometry could not be merged; it will be invisible.");
    return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([], 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

/** A quad grid from a height function over the unit square, wound to face outward. */
function surface(rows: number, cols: number, at: (u: number, v: number) => [number, number, number], flip = false) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const [x, y, z] = at(i / cols, j / rows);
    pos.push(x, y, z);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
    if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Camping tent as a closed A-frame: two roof panels meeting at a ridge, two
 * triangular end walls that share the panels' edge vertices, a groundsheet, a
 * dark doorway with the flaps pegged open, and poles, guy lines and pegs.
 * Built in a unit footprint (1 × 1 at the base) so the existing instanced
 * transform still positions it; colour comes from the instance colour.
 */
export function tentArt(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (geometry: THREE.BufferGeometry, shade: number) => { parts.push(colouredPart(geometry, shade)); };

  // An A-frame ridge tent as one closed shell. Unit footprint (about 1 wide,
  // 1 deep, 0.9 tall) so the existing instanced transform still positions it.
  const W = 0.5, D = 0.5, H = 0.9;

  /**
   * The shell is built from cross-sections along the tent's length. Each
   * section is a closed 6-point outline (in the X/Y plane): eave-left, ridge,
   * eave-right, then a flat underside back to the start. Sweeping it and
   * capping the first and last section gives a watertight solid whose gables
   * are the caps, so there is no open edge to see through.
   */
  const outline = (u: number) => {
    const draw = Math.sin(u * Math.PI);            // 0 at the ends, 1 in the middle
    const w = W * (0.9 + 0.1 * draw);              // drawn in slightly at the ends
    const sag = 0.035 * draw;                      // ridge dips between the poles
    const belly = 0.028 * draw;                    // walls bow out between guy lines
    return [
      [-w - belly, 0], [-w * 0.5 - belly * 0.5, H * 0.5 - sag * 0.5], [0, H - sag],
      [w * 0.5 + belly * 0.5, H * 0.5 - sag * 0.5], [w + belly, 0], [0, -0.008],
    ] as [number, number][];
  };
  const ROWS = 12, N = 6;
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= ROWS; j++) {
    const z = -D + (j / ROWS) * D * 2;
    for (const [x, y] of outline(j / ROWS)) pos.push(x, y, z);
  }
  // side walls of the sweep
  for (let j = 0; j < ROWS; j++) for (let k = 0; k < N; k++) {
    const a = j * N + k, b = j * N + ((k + 1) % N), c = a + N, d = b + N;
    idx.push(a, c, b, b, c, d);
  }
  // gable caps: fan each end section to its centroid (reversed winding on the back)
  for (const [row, dir] of [[0, -1], [ROWS, 1]] as [number, number][]) {
    let cx = 0, cy = 0;
    for (let k = 0; k < N; k++) { cx += pos[(row * N + k) * 3]; cy += pos[(row * N + k) * 3 + 1]; }
    const centre = pos.length / 3;
    pos.push(cx / N, cy / N, -D + (row / ROWS) * D * 2);
    for (let k = 0; k < N; k++) {
      const a = row * N + k, b = row * N + ((k + 1) % N);
      idx.push(centre, dir > 0 ? a : b, dir > 0 ? b : a);
    }
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  shell.setIndex(idx);
  shell.computeVertexNormals();
  paint(shell, 1);

  // Doorway on the front gable: a dark triangle with the two canvas flaps pegged open.
  {
    const z = D + 0.004;
    const tri = (pts: number[], shade: number, flip = false) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      g.setIndex(flip ? [0, 2, 1] : [0, 1, 2]);
      g.computeVertexNormals();
      paint(g, shade);
    };
    tri([-0.13, 0.015, z, 0.13, 0.015, z, 0, H * 0.62, z], 0.08);
    for (const leaf of [-1, 1]) {
      tri([leaf * 0.14, 0.02, z + 0.004, leaf * 0.36, 0.02, z + 0.004, leaf * 0.17, H * 0.56, z + 0.004], 0.78, leaf < 0);
    }
  }
  // Poles standing proud of the canvas at both gables.
  for (const side of [-1, 1]) {
    const pole = new THREE.CylinderGeometry(0.016, 0.016, H + 0.07, 6);
    pole.translate(0, (H + 0.07) / 2, side * D);
    paint(pole, 0.2);
  }
  // Ground skirt, guy lines and pegs.
  const skirt = new THREE.BoxGeometry(W * 2.06, 0.028, D * 2.04);
  skirt.translate(0, 0.012, 0);
  paint(skirt, 0.7);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const start = new THREE.Vector3(sx * W * 0.76, H * 0.32, sz * D * 0.55);
    const end = new THREE.Vector3(sx * (W + 0.2), 0.01, sz * D * 0.82);
    const delta = new THREE.Vector3().subVectors(end, start);
    const line = new THREE.CylinderGeometry(0.007, 0.007, delta.length(), 4);
    line.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize()));
    line.translate((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
    paint(line, 0.84);
    const peg = new THREE.CylinderGeometry(0.015, 0.01, 0.09, 5);
    peg.translate(end.x, 0.03, end.z);
    paint(peg, 0.26);
  }
  return mergeParts(parts);
}

/**
 * Steel trash can: a tapered drum whose vertical ribs are part of the wall
 * surface (not separate bars), rolled hoops top and bottom, a bag liner folded
 * over the lip, and a domed lid with a rolled edge and a bar handle. Built in
 * unit space, then scaled so the whole can is exactly the height of the can it
 * replaces, which keeps the search prompt distance unchanged.
 */
export function trashCanArt(): THREE.BufferGeometry {
  const CAN_HEIGHT = 14.6;
  const parts: THREE.BufferGeometry[] = [];
  const paint = (geometry: THREE.BufferGeometry, shade: number) => { parts.push(colouredPart(geometry, shade)); };

  const bodyTop = 0.84, rTop = 0.43, rBottom = 0.37, ribs = 16;
  const radiusAt = (v: number, a: number) => {
    const base = rBottom + (rTop - rBottom) * v;
    const phase = Math.pow(Math.max(0, Math.cos((a / (Math.PI * 2)) * ribs * Math.PI * 2)), 2.2);
    return base + phase * 0.016;
  };
  // Ribbed wall: one lofted surface.
  {
    const rows = 5, seg = ribs * 4;
    const pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const v = j / rows, y = v * bodyTop;
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2, r = radiusAt(v, a);
        pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      }
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    paint(g, 1);
    // base disc
    const base = new THREE.CircleGeometry(rBottom, seg);
    base.rotateX(Math.PI / 2);
    base.translate(0, 0.005, 0);
    paint(base, 0.6);
  }
  const hoop = (y: number, radius: number, tube: number) => {
    const t = new THREE.TorusGeometry(radius, tube, 6, 32);
    t.rotateX(Math.PI / 2);
    t.translate(0, y, 0);
    return t;
  };
  paint(hoop(0.045, rBottom + 0.012, 0.03), 0.86);
  paint(hoop(bodyTop - 0.01, rTop + 0.012, 0.034), 0.84);
  // Bag liner folded over the lip.
  const bag = new THREE.TorusGeometry(rTop + 0.004, 0.05, 6, 28);
  bag.rotateX(Math.PI / 2);
  bag.scale(1, 1.5, 1);
  bag.translate(0, bodyTop + 0.022, 0);
  paint(bag, 0.14);
  // Lid: a shallow dome lofted from the rolled edge to the centre.
  const lidR = rTop + 0.055, lidY = bodyTop + 0.075;
  {
    const rings = 4, seg = 32;
    const pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= rings; j++) {
      const t = j / rings;
      const r = Math.max(0.001, lidR * (1 - t));
      const y = lidY + Math.sqrt(1 - t * t) * 0.0 - (1 - Math.cos(t * Math.PI * 0.5)) * 0.0 + Math.sin(t * Math.PI * 0.5) * 0.07;
      for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; pos.push(Math.cos(a) * r, y, Math.sin(a) * r); }
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    paint(g, 0.9);
  }
  paint(hoop(lidY, lidR, 0.026), 0.82);
  for (const side of [-1, 1]) {
    const post = new THREE.CylinderGeometry(0.013, 0.015, 0.06, 6);
    post.translate(side * 0.1, lidY + 0.095, 0);
    paint(post, 0.64);
  }
  const handle = new THREE.CylinderGeometry(0.016, 0.016, 0.24, 6);
  handle.rotateZ(Math.PI / 2);
  handle.translate(0, lidY + 0.125, 0);
  paint(handle, 0.64);

  const merged = mergeParts(parts);
  merged.computeBoundingBox();
  const built = merged.boundingBox!.max.y || 1;
  return merged.scale(CAN_HEIGHT / built, CAN_HEIGHT / built, CAN_HEIGHT / built);
}
