import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { MAKEUP_LIPS, type Look } from "./look";
import { createFabricBumpTexture } from "./scene-finish";
import { legMesh, legPatch, legRadius, legShape, limbArt, tube, type Build, type LegShape, type LegStyle } from "./character-art";

/** Shared geometry and material caches for player avatars (used in-game and in the character creator). */
const G: Record<string, THREE.BufferGeometry> = {};
/** Lazily built shared geometry: cached for the page and never disposed per avatar. */
function shared(key: string, make: () => THREE.BufferGeometry) {
  let geometry = G[key];
  if (!geometry) {
    geometry = make();
    geometry.userData.sharedAvatarArt = true;
    G[key] = geometry;
  }
  return geometry;
}
function profileUV(geometry: THREE.BufferGeometry, around: number, ringCount: number) {
  const count = geometry.getAttribute("position").count;
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    uv[i * 2] = i < around * ringCount ? (i % around) / around : .5;
    uv[i * 2 + 1] = i < around * ringCount ? Math.floor(i / around) / (ringCount - 1) : i === count - 1 ? 1 : 0;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}
/** Average the duplicated UV-seam column's normals so the seam leaves no shading line. */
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

/**
 * Torso profile (torso-local y, before build scale) shared by clothes and accessories.
 * Untucked tops end at the hip (body y ≈ 13.3), so the legs below read as legs.
 */
const TORSO_RINGS: [number, number, number][] = [
  [-7.75, 5.0, 3.5], [-7.6, 5.96, 4.13], [-6.6, 6.02, 4.16], [-5.5, 5.92, 4.11],
  [-4.5, 5.85, 4.08], [0, 6.15, 4.25], [3.6, 6.65, 4.5],
  [6.3, 7.45, 4.65], [8.1, 7.15, 4.4], [9.3, 5.8, 3.8], [10, 3.9, 3.05],
];
const HEAD_RINGS: [number, number, number][] = [
  [-5.4, 2.8, 3.35], [-5, 3.7, 3.85], [-4, 4.45, 4.3],
  [-2.5, 5.0, 4.7], [-0.5, 5.34, 5.0], [1.7, 5.25, 4.98],
  [3.6, 4.7, 4.55], [4.8, 3.65, 3.7], [5.4, 2.25, 2.55],
];
/** Softer heart/oval feminine head contour: tapered chin & jaw, identical upper crown so hats/hair stay flush. */
const HEAD_RINGS_FEMALE: [number, number, number][] = [
  [-5.45, 1.9, 2.75], [-4.95, 2.8, 3.4], [-3.9, 3.68, 4.0],
  [-2.4, 4.46, 4.52], [-0.5, 5.04, 4.92], [1.7, 5.2, 4.96],
  [3.6, 4.68, 4.55], [4.8, 3.65, 3.7], [5.4, 2.25, 2.55],
];
function ringAt(rings: [number, number, number][], y: number): [number, number] {
  if (y <= rings[0][0]) return [rings[0][1], rings[0][2]];
  for (let k = 1; k < rings.length; k++) {
    const [y1, x1, z1] = rings[k];
    if (y <= y1) {
      const [y0, x0, z0] = rings[k - 1];
      const t = (y - y0) / (y1 - y0);
      return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
    }
  }
  const last = rings[rings.length - 1];
  return [last[1], last[2]];
}

/** Smooth feminine hourglass tailoring (x, z factors): slim sloped shoulders, cinched waist, flared hips. */
function femTorsoScale(y: number): [number, number] {
  const waist = Math.exp(-(((y + 0.35) / 2.55) ** 2));
  const ribs = Math.exp(-(((y - 4.4) / 1.9) ** 2));
  const hips = 1 / (1 + Math.exp((y + 4.2) * 1.15));
  const shoulders = 1 / (1 + Math.exp(-(y - 6.0) * 1.25));
  return [
    0.94 - 0.19 * waist + 0.03 * ribs + 0.17 * hips - 0.15 * shoulders,
    0.94 - 0.09 * waist + 0.02 * ribs + 0.13 * hips - 0.09 * shoulders,
  ];
}
/** Forward lift of the feminine bust at a torso-local point (before build scale): smooth upper slope, soft rounded fullness. */
function bustLift(x: number, y: number) {
  const d = y - 4.35;
  const vertical = Math.exp(-((d / (d >= 0 ? 2.25 : 1.35)) ** 2));
  const lobes = Math.exp(-(((x - 2.15) / 1.75) ** 2)) + Math.exp(-(((x + 2.15) / 1.75) ** 2));
  const bridge = 0.24 * Math.exp(-((x / 1.35) ** 2));
  return 2.15 * vertical * Math.min(1.06, lobes + bridge);
}
function torsoRadii(feminine: boolean, y: number): [number, number] {
  const [rx, rz] = ringAt(TORSO_RINGS, y);
  const [fx, fz] = feminine ? femTorsoScale(y) : [1, 1];
  return [rx * fx, rz * fz];
}

/**
 * Torso shell. Tucked tops stop at the trouser waist. A `band` [low, high]
 * (torso-local) splits the surface into skin (material 0) and cloth
 * (material 1) for crop and tube tops, with no seam to z-fight.
 */
function tailoredTorso(feminine = false, tucked = false, band?: [number, number]) {
  const bottom = tucked ? -3 : TORSO_RINGS[0][0];
  const top = TORSO_RINGS[TORSO_RINGS.length - 1][0];
  const heights = new Set<number>([bottom, top]);
  for (const [y] of TORSO_RINGS) if (y > bottom && y < top) heights.add(y);
  // The feminine chest, waist and hips need fine rings; otherwise the profile's own rings are enough.
  if (feminine) {
    for (let y = 1; y <= 8.6; y += 0.4) if (y > bottom && y < top) heights.add(+y.toFixed(3));
    for (let y = -6; y < 1; y += 1) if (y > bottom && y < top) heights.add(y);
  }
  if (band) for (const y of band) if (y > bottom && y < top) heights.add(y);
  const profile = [...heights].sort((a, b) => a - b);
  const around = 32;
  const positions: number[] = [];
  for (const y of profile) {
    const [rx, rz] = torsoRadii(feminine, y);
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2;
      const s = Math.sin(a);
      const x = Math.cos(a) * rx;
      positions.push(x, y, s * rz + (feminine && s > 0 ? bustLift(x, y) * Math.pow(s, 1.4) : 0));
    }
  }
  const skin: number[] = [], cloth: number[] = [];
  const inBand = (y: number) => !band || (y >= band[0] && y <= band[1]);
  for (let r = 0; r < profile.length - 1; r++) {
    const target = inBand((profile[r] + profile[r + 1]) / 2) ? cloth : skin;
    for (let i = 0; i < around; i++) {
      const a = r * around + i;
      const b = r * around + (i + 1) % around;
      const c = (r + 1) * around + (i + 1) % around;
      const d = (r + 1) * around + i;
      target.push(a, d, b, b, d, c);
    }
  }
  const bottomCentre = positions.length / 3;
  positions.push(0, profile[0], 0);
  const topCentre = positions.length / 3;
  positions.push(0, profile[profile.length - 1], 0);
  const last = (profile.length - 1) * around;
  for (let i = 0; i < around; i++) {
    const next = (i + 1) % around;
    (inBand(profile[0]) ? cloth : skin).push(bottomCentre, i, next);
    (inBand(profile[profile.length - 1]) ? cloth : skin).push(topCentre, last + next, last + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  if (band) {
    geometry.setIndex([...skin, ...cloth]);
    geometry.addGroup(0, skin.length, 0);
    geometry.addGroup(skin.length, cloth.length, 1);
  } else {
    geometry.setIndex(cloth);
  }
  geometry.computeVertexNormals();
  profileUV(geometry, around, profile.length);
  return geometry;
}

/** A band that follows the torso surface exactly (chest included), lifted off it: hems and crop edges. */
function torsoStrip(feminine: boolean, y0: number, y1: number, lift: number) {
  return shared(`torsoStrip|${feminine ? "f" : "m"}|${y0}|${y1}|${lift}`, () => {
    const around = 32, rows = 2, cols = around + 1;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const y = y1 + (y0 - y1) * (r / rows);
      const [rx, rz] = torsoRadii(feminine, y);
      for (let i = 0; i < cols; i++) {
        const a = (i / around) * Math.PI * 2;
        const s = Math.sin(a);
        const chest = feminine && s > 0 ? bustLift(Math.cos(a) * rx, y) * Math.pow(s, 1.4) : 0;
        pos.push(Math.cos(a) * (rx + lift), y, s * (rz + lift) + chest);
        uv.push(i / around, r / rows);
      }
    }
    for (let r = 0; r < rows; r++) for (let i = 0; i < around; i++) {
      const a = r * cols + i, b = a + 1, c = a + cols, d = b + cols;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    weldSeam(g, rows + 1, cols);
    return g;
  });
}

/**
 * Trouser seat rings, ascending: [body y, x scale, z scale] relative to the
 * waist radii. Full through the hips, then drawn in to a crotch so the thighs
 * emerge from the hips instead of hanging from a bowl.
 */
const SEAT_RINGS: [number, number, number][] = [
  [11.65, 0.26, 0.32], [11.95, 0.6, 0.66], [12.5, 0.85, 0.88], [13.2, 0.975, 0.99],
  [14.1, 1.035, 1.04], [15.3, 1.045, 1.04], [16.6, 1.03, 1.025], [17.8, 1.0, 1.0], [18.6, 0.975, 0.975],
];
/**
 * Under an untucked top the seat stays inside the torso, so the hoodie or
 * jacket hem drapes over the trousers instead of intersecting them.
 */
const SEAT_RINGS_UNDER: [number, number, number][] = [
  [11.65, 0.26, 0.32], [11.95, 0.6, 0.66], [12.5, 0.85, 0.88], [13.2, 0.955, 0.97], [13.45, 0.96, 0.97],
  [13.75, 0.945, 0.95], [14.2, 0.93, 0.935], [18.6, 0.92, 0.925],
];
const SEAT_TOP = 18.6, SEAT_BOTTOM = 11.65;
/** Body shape the seat is fitted to: waist radii, gender, and whether an untucked top covers it. */
interface SeatFit { waist: [number, number]; feminine: boolean; under: boolean }
function seatRadii(y: number, fit: SeatFit): [number, number] {
  const [sx, sz] = ringAt(fit.under ? SEAT_RINGS_UNDER : SEAT_RINGS, y);
  const hip = fit.feminine ? Math.exp(-(((y - 14.55) / 2.15) ** 2)) : 0;
  const fx = fit.under ? 0.12 : 0.175;
  const fz = fit.under ? 0.07 : 0.125;
  return [sx * (1 + fx * hip) * fit.waist[0], sz * (1 + fz * hip) * fit.waist[1]];
}
/** Point on the trouser seat (limb angle convention: 0 = +x, π/2 = front, 3π/2 = back). */
function seatPoint(a: number, y: number, fit: SeatFit, lift = 0): [number, number, number] {
  const [rx, rz] = seatRadii(y, fit);
  const back = Math.max(0, -Math.sin(a));
  const covered = fit.under ? Math.min(1, Math.max(0, (13.35 - y) / 0.6)) : 1;
  const glute = Math.pow(back, 1.45) * (fit.feminine ? 0.22 : 0.075) * Math.exp(-(((y - 14.35) / 1.55) ** 2)) * fit.waist[1] * covered;
  return [Math.cos(a) * (rx + lift), y, Math.sin(a) * (rz + lift) - glute];
}
function seatGeometry(key: string, fit: SeatFit) {
  return shared(key, () => {
    const around = 28, cols = around + 1;
    const ys: number[] = [];
    for (let y = SEAT_TOP; y > SEAT_BOTTOM + 0.2; y -= 0.45) ys.push(y);
    ys.push(SEAT_BOTTOM);
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const y of ys) {
      for (let i = 0; i < cols; i++) {
        pos.push(...seatPoint((i / around) * Math.PI * 2, y, fit));
        uv.push(i / around, (SEAT_TOP - y) / (SEAT_TOP - SEAT_BOTTOM));
      }
    }
    const rows = ys.length;
    for (let r = 0; r < rows - 1; r++) for (let i = 0; i < around; i++) {
      const a = r * cols + i, b = a + 1, c = a + cols, d = b + cols;
      idx.push(a, b, c, b, d, c);
    }
    const top = pos.length / 3;
    pos.push(0, SEAT_TOP + 0.05, 0);
    uv.push(0.5, 0);
    const bottom = pos.length / 3;
    pos.push(0, SEAT_BOTTOM - 0.1, 0);
    uv.push(0.5, 1);
    const last = (rows - 1) * cols;
    for (let i = 0; i < around; i++) {
      idx.push(top, i + 1, i);
      idx.push(bottom, last + i, last + i + 1);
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
/** Surface patch on the seat (back pockets): hugs the hips and glutes exactly. */
function seatPatch(key: string, fit: SeatFit, a0: number, a1: number, y0: number, y1: number, lift: number, puff = 0) {
  return shared(key, () => {
    const rows = 5, cols = 6;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const v = r / rows, y = y0 + (y1 - y0) * v;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        pos.push(...seatPoint(a0 + (a1 - a0) * u, y, fit, lift + puff * Math.sin(Math.PI * u) * Math.sin(Math.PI * v)));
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

/** Skirt flare (ascending [y, scale, scale]): from the waist, or from under an untucked top's hem. */
const SKIRT_FLARE: [number, number, number][] = [[9.7, 1.43, 1.43], [10.9, 1.37, 1.37], [12.6, 1.27, 1.27], [14.6, 1.15, 1.15], [16.4, 1.06, 1.06], [17.8, 1.0, 1.0], [18.6, 0.985, 0.985]];
const SKIRT_UNDER: [number, number, number][] = [[9.7, 1.39, 1.39], [10.4, 1.34, 1.34], [11.6, 1.22, 1.22], [12.8, 1.08, 1.08], [13.35, 1.0, 1.0], [14.4, 0.96, 0.96], [18.6, 0.95, 0.95]];
function skirtGeometry(key: string, waist: [number, number], rings: [number, number, number][]) {
  return shared(key, () => {
    const around = 40, cols = around + 1;
    const hem = rings[0][0], top = rings[rings.length - 1][0];
    const ys: number[] = [];
    for (let y = top; y > hem + 0.2; y -= 0.5) ys.push(y);
    ys.push(hem);
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const y of ys) {
      const [s] = ringAt(rings, y);
      const t = Math.min(1, Math.max(0, (17.6 - y) / (17.6 - hem)));
      for (let i = 0; i < cols; i++) {
        const a = (i / around) * Math.PI * 2;
        const fold = 1 + 0.04 * Math.cos(a * 12) * t * t; // soft folds that open toward the hem
        pos.push(Math.cos(a) * s * waist[0] * fold, y, Math.sin(a) * s * waist[1] * fold);
        uv.push(i / around, (top - y) / (top - hem));
      }
    }
    const rows = ys.length;
    for (let r = 0; r < rows - 1; r++) for (let i = 0; i < around; i++) {
      const a = r * cols + i, b = a + 1, c = a + cols, d = b + cols;
      idx.push(a, b, c, b, d, c);
    }
    const centre = pos.length / 3;
    pos.push(0, top + 0.05, 0);
    uv.push(0.5, 0);
    for (let i = 0; i < around; i++) idx.push(centre, i + 1, i);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    weldSeam(g, rows, cols);
    return g;
  });
}

function shapedHead(feminine = false) {
  const rings = feminine ? HEAD_RINGS_FEMALE : HEAD_RINGS;
  const around = 32;
  const positions: number[] = [];
  const indices: number[] = [];
  for (const [y, rx, rz] of rings) {
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2;
      positions.push(Math.cos(a) * rx, y, Math.sin(a) * rz);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < around; i++) {
      const a = r * around + i, b = r * around + (i + 1) % around;
      const c = (r + 1) * around + (i + 1) % around, d = (r + 1) * around + i;
      indices.push(a, d, b, b, d, c);
    }
  }
  const bottom = positions.length / 3;
  positions.push(0, rings[0][0], 0);
  const top = positions.length / 3;
  positions.push(0, rings[rings.length - 1][0], 0);
  for (let i = 0; i < around; i++) {
    const next = (i + 1) % around, last = (rings.length - 1) * around;
    indices.push(bottom, i, next, top, last + next, last + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  profileUV(geometry, around, rings.length);
  return geometry;
}

/** Hair tails & flowing waves in head-local space: [x, y, z, radius]. Side paths are mirrored for left/right. */
const PONYTAIL: [number, number, number, number][] = [
  [0, 2.65, -4.65, 0.95], [0, 2.1, -5.85, 1.38], [0, 0.5, -6.55, 1.52], [0, -1.7, -6.6, 1.4],
  [0, -4.1, -6.15, 1.18], [0, -6.3, -5.55, 0.9], [0, -8.1, -5.2, 0.52], [0, -9.0, -5.0, 0.24],
];
const PIGTAIL: [number, number, number, number][] = [
  [4.55, 2.4, -1.9, 0.86], [5.55, 1.7, -2.25, 1.12], [6.3, 0.15, -2.55, 1.18], [6.55, -1.75, -2.55, 1.06],
  [6.45, -3.55, -2.35, 0.84], [6.15, -5.1, -2.1, 0.58], [5.9, -6.0, -1.95, 0.26],
];
/** Soft face-framing front strand draping forward past the cheek onto the collarbone (long hair). */
const LONG_WAVE: [number, number, number, number][] = [
  [3.95, 3.0, 1.55, 0.82], [4.75, 1.3, 1.25, 1.02], [4.92, -0.8, 0.92, 1.06], [4.72, -3.1, 0.85, 1.04],
  [4.45, -5.5, 1.05, 0.98], [4.15, -7.8, 1.28, 0.82], [3.9, -9.5, 1.32, 0.42],
];
/** Delicate temple wisp flowing seamlessly from the hairline down in front of the ear. */
const FACE_WISP: [number, number, number, number][] = [
  [3.95, 3.65, 1.55, 0.48], [4.82, 2.35, 1.52, 0.46], [5.12, 0.85, 1.48, 0.4], [4.95, -0.75, 1.42, 0.3], [4.62, -2.0, 1.38, 0.15],
];
const BRAID_PATH: [number, number, number][] = [[3.55, 0.6, -3.85], [3.95, -1.9, -4.35], [3.85, -4.6, -4.55], [3.5, -7.1, -4.4]];
/** Overlapping lush curls forming a soft round afro halo, kept clear of the face and brows. */
const AFRO_PUFFS: [number, number, number, number][] = (() => {
  const puffs: [number, number, number, number][] = [];
  const rings: [number, number, number, number][] = [
    [0.9, Math.PI * 0.45, 7, 1.85],
    [2.7, Math.PI * 0.34, 10, 1.95],
    [4.4, Math.PI * 0.16, 10, 2.0],
    [5.85, 0, 7, 1.95],
  ];
  for (const [y, start, count, r] of rings) {
    const [rx, rz] = ringAt(HEAD_RINGS, y);
    for (let k = 0; k < count; k++) {
      const th = start + ((Math.PI * 2 - start * 2) * (start ? k : k + 0.5)) / (start ? count - 1 : count);
      puffs.push([Math.sin(th) * (rx + 1.05), y + 0.45, Math.cos(th) * (rz + 1.05), r]);
    }
  }
  puffs.push([0, 6.85, -0.35, 2.45]);
  return puffs;
})();

function geo(): Record<string, THREE.BufferGeometry> {
  if (G.box) return G;
  G.box = new THREE.BoxGeometry(1, 1, 1);
  G.leg = new THREE.CapsuleGeometry(2.05, 7.8, 5, 12).translate(0, -6, 0);
  G.arm = new THREE.CapsuleGeometry(1.82, 8.8, 6, 14).translate(0, -6, 0);
  G.upperArm = new THREE.CapsuleGeometry(1.8, 2, 5, 12).translate(0, -2.75, 0);
  G.shoe = new RoundedBoxGeometry(1, 1, 1, 2, 0.08);
  G.softBox = new RoundedBoxGeometry(1, 1, 1, 3, 0.14);
  G.head = shapedHead(false);
  G.headFemale = shapedHead(true);
  G.faceDetail = new THREE.SphereGeometry(1, 16, 12);
  G.puff = new THREE.SphereGeometry(1, 10, 8);
  G.finger = new THREE.CapsuleGeometry(0.72, 1.5, 4, 8);
  G.cap = new THREE.SphereGeometry(5.75, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.55);
  G.hood = new THREE.SphereGeometry(6.4, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);
  G.hat = new THREE.CylinderGeometry(5.6, 5.8, 3.5, 24);
  G.brim = new THREE.CylinderGeometry(9.5, 9.5, 0.6, 24);
  G.cone = new THREE.ConeGeometry(5.8, 11, 6);
  G.chain = new THREE.TorusGeometry(4.6, 0.7, 6, 18);
  G.ball = new THREE.IcosahedronGeometry(1, 1);
  G.ring = new THREE.TorusGeometry(1.4, 0.35, 6, 14);
  G.beanieRib = new THREE.TorusGeometry(5.6, 0.11, 5, 28).rotateX(Math.PI / 2);
  // lower-jaw shell (bottom cap that stops below the eyes), front half only
  G.jaw = new THREE.SphereGeometry(5.6, 18, 8, -Math.PI * 0.05, Math.PI * 1.1, Math.PI * 0.6, Math.PI * 0.4);
  // Sculpted detail pieces (all shared; positioned per avatar from the body/head profiles).
  G.shoeShell = shoeShell();
  G.lid = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
  G.smile = new THREE.TorusGeometry(1, 0.2, 6, 14, Math.PI * 0.8).rotateZ(Math.PI * 1.1);
  G.visor = new THREE.CylinderGeometry(4.4, 4.4, 0.36, 22, 1, false, -Math.PI / 2, Math.PI).scale(1.02, 1, 1);
  G.bucketBrim = new THREE.CylinderGeometry(6.1, 8.4, 1.6, 26, 1, false);
  G.bucketCrown = new THREE.CylinderGeometry(4.9, 5.75, 4, 26);
  G.band = new THREE.CylinderGeometry(1, 1, 1, 28);
  // Head-hugging shells derived from HEAD_RINGS. Lower edges are [front, back] head-local
  // heights, so hairlines and hat bands sit above the brows at the face and drop at the nape.
  G.hairShell = headShell(0.3, [3.35, -3.0]);
  G.buzzShell = headShell(0.14, [3.4, -2.6]);
  G.shavedShell = headShell(0.07, [3.5, -2.6]);
  // Hair visible under a hat: back/sides only (theta centred on -Z), never the forehead.
  G.hatHair = headShell(0.32, [1.2, -2.8], [3.6, 1.6], Math.PI * 0.32, Math.PI * 1.36);
  // Chin-length bob around the sides and back (thick enough to cover the ears), thinning into the crown.
  G.bobShell = headShell(0.74, [-3.45, -3.3], [4.0, 3.0], Math.PI * 0.3, Math.PI * 1.4, (v) => 0.74 - 0.4 * Math.max(0, (v - 0.55) / 0.45));
  // Fringe across the forehead that stops above the brows.
  G.bangs = headShell(0.42, [2.98, 2.98], [4.7, 4.5], -Math.PI * 0.36, Math.PI * 0.72);
  G.afroShell = headShell(1.75, [2.85, -2.6]);
  G.capCrown = headShell(0.5, [3.15, 0.7]);
  G.beanieCrown = headShell(0.55, [3.25, -0.1]);
  G.beanieCuff = headShell(0.82, [3.1, -0.3], [4.55, 1.5]);
  G.foilCrown = headShell(0.5, [3.2, 0.6]);
  G.hoodRoll = new THREE.TorusGeometry(3.9, 1.35, 8, 20, Math.PI * 1.25).rotateZ(Math.PI * 0.875).rotateX(Math.PI / 2);
  G.lensDisc = new THREE.CylinderGeometry(1.3, 1.3, 0.22, 18).rotateX(Math.PI / 2);
  for (const geometry of Object.values(G)) geometry.userData.sharedAvatarArt = true;
  return G;
}

let fabricBump: THREE.DataTexture | null = null;
function fabricMap() {
  if (!fabricBump) fabricBump = createFabricBumpTexture();
  return fabricBump;
}

const M = new Map<string, THREE.Material>();
function mat(color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}, fabric = false) {
  const k = color + JSON.stringify(o) + (fabric ? "|fab" : "");
  let m = M.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.75,
      ...(fabric ? { bumpMap: fabricMap(), bumpScale: 0.14 } : {}),
      ...o,
    });
    m.userData.sharedAvatarArt = true;
    M.set(k, m);
  }
  return m;
}

/** Denim twill: diagonal weave with slubby yarn, generated (no download, no DOM). */
let denimTex: THREE.DataTexture | null = null;
function denimTexture() {
  if (denimTex) return denimTex;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const twill = Math.sin(((x + y * 2) / size) * Math.PI * 2 * 8) * 0.5 + 0.5;
      const slub = Math.sin((y / size) * Math.PI * 2 * 3 + Math.sin(x * 0.7) * 0.6) * 0.5 + 0.5;
      const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const v = 0.8 + twill * 0.12 + slub * 0.04 + (h - Math.floor(h)) * 0.04;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.round(Math.min(1, v) * 255);
      data[i + 3] = 255;
    }
  }
  denimTex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  denimTex.wrapS = denimTex.wrapT = THREE.RepeatWrapping;
  denimTex.repeat.set(5, 9);
  denimTex.magFilter = THREE.LinearFilter;
  denimTex.minFilter = THREE.LinearMipmapLinearFilter;
  denimTex.generateMipmaps = true;
  denimTex.needsUpdate = true;
  return denimTex;
}
const denimCache = new Map<string, THREE.Material>();
function denim(color: string) {
  let m = denimCache.get(color);
  if (!m) {
    const t = denimTexture();
    m = new THREE.MeshStandardMaterial({ color, map: t, bumpMap: t, bumpScale: 0.18, roughness: 0.93 });
    m.userData.sharedAvatarArt = true;
    denimCache.set(color, m);
  }
  return m;
}

const plaidCache = new Map<string, THREE.Material>();
function plaid(color: string) {
  let m = plaidCache.get(color);
  if (m) return m;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = "rgba(0,0,0,0.35)";
  for (let i = 0; i < 64; i += 16) {
    g.fillRect(i, 0, 6, 64);
    g.fillRect(0, i, 64, 6);
  }
  g.fillStyle = "rgba(255,255,255,0.18)";
  for (let i = 8; i < 64; i += 16) {
    g.fillRect(i, 0, 1.5, 64);
    g.fillRect(0, i, 64, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
  m.userData.sharedAvatarArt = true;
  plaidCache.set(color, m);
  return m;
}

function shade(hex: string, k: number) {
  return "#" + new THREE.Color(hex).multiplyScalar(k).getHexString();
}

/**
 * Shell that follows the head profile, offset outward. `low`/`high` are [front, back]
 * heights blended by angle (theta 0 = +Z face, PI = back); `high` omitted closes over the crown.
 * `offsetAt(v, theta)` optionally varies the offset from the low edge (v = 0) to the high edge (v = 1).
 */
function headShell(offset: number, low: [number, number], high?: [number, number], thetaStart = 0, thetaLength = Math.PI * 2, offsetAt?: (v: number, theta: number) => number) {
  const around = 30, rows = 9;
  const full = thetaLength >= Math.PI * 2 - 1e-6;
  const cols = full ? around : around + 1;
  const top = HEAD_RINGS[HEAD_RINGS.length - 1][0];
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const blend = ([f, b]: [number, number], th: number) => { const w = Math.pow((1 - Math.cos(th)) / 2, 1.5); return f + (b - f) * w; };
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let i = 0; i < cols; i++) {
      const th = thetaStart + (i / around) * thetaLength;
      const lo = blend(low, th);
      const off = offsetAt ? offsetAt(v, th) : offset;
      if (!high && r === rows) { pos.push(0, top + off * 0.9, 0); uv.push(i / around, 1); continue; }
      const hi = high ? blend(high, th) : top;
      // Ease rows toward the crown so the dome stays round.
      const y = lo + (hi - lo) * (high ? v : Math.sin(v * Math.PI / 2));
      const [rx, rz] = ringAt(HEAD_RINGS, y);
      const lift = high ? 0 : Math.max(0, (y - 4.4)) * 0.35 * off;
      pos.push(Math.sin(th) * (rx + off), y + lift, Math.cos(th) * (rz + off));
      uv.push(i / around, v);
    }
  }
  for (let r = 0; r < rows; r++) for (let i = 0; i < around; i++) {
    const a = r * cols + i, b = r * cols + (full ? (i + 1) % around : i + 1);
    const c = a + cols, d = b + cols;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Unit sneaker shell: rounded heel, longer toe box, flat tread. Shared by every avatar. */
function shoeShell() {
  const g = new THREE.SphereGeometry(1, 18, 12);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (z > 0) { z *= 1.22; y -= z * 0.08; } // toe runs long and slightly low
    if (y < -0.5) y = -0.5 - (y + 0.5) * 0.12; // flatten the tread
    if (z > 0.6) x *= 0.94;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Swept-tube geometry along a smooth curve; cached so straps/chains are shared per body shape. */
const curveCache = new Map<string, THREE.BufferGeometry>();
function curveTube(key: string, pts: THREE.Vector3[], radius: number, closed = false, flat = 1, segments = closed ? 40 : 22) {
  let gm = curveCache.get(key);
  if (!gm) {
    const curve = new THREE.CatmullRomCurve3(pts, closed, "centripetal");
    gm = new THREE.TubeGeometry(curve, segments, radius, 5, closed);
    if (flat !== 1) {
      // Flatten the strap cross-section against the body (radial from torso axis).
      const p = gm.getAttribute("position");
      const c = new THREE.Vector3(), v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        curve.getPointAt(Math.min(1, Math.floor(i / 6) / segments), c);
        const out = new THREE.Vector3(c.x, 0, c.z).normalize();
        const d = v.clone().sub(c);
        const along = d.dot(out);
        v.addScaledVector(out, along * (flat - 1));
        p.setXYZ(i, v.x, v.y, v.z);
      }
      gm.computeVertexNormals();
    }
    gm.userData.sharedAvatarArt = true;
    curveCache.set(key, gm);
  }
  return gm;
}

export interface AvatarParts {
  root: THREE.Group;
  body: THREE.Group;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  /**
   * Bag volume only (sack/backpack) when requested. Origin sits on the upper-back
   * attachment plane: local z=0 touches the body and the bag extends toward -z,
   * so scaling it grows the bag away from the back. Straps are not inside it.
   */
  backItem?: THREE.Group;
}

const TORSO_Y = 21;
const HEAD_Y = 36;
const HEAD_Z = 0.5;
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * Build a character. `detail: "crowd"` (pedestrians, cops, dealers) keeps every
 * silhouette and colour but skips stitch-level clothing detail, so a street full
 * of NPCs costs no more draw calls than before.
 */
export function buildAvatar(look: Look, cast = true, includeCosmeticBackItem = true, detail: "full" | "crowd" = "full"): AvatarParts {
  const fine = detail === "full";
  const g = geo();
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.order = "YXZ";
  root.add(body);
  const add = (parent: THREE.Object3D, gm: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(gm, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    parent.add(mesh);
    return mesh;
  };
  const part = (parent: THREE.Object3D, name: string) => {
    const grp = new THREE.Group();
    grp.name = name;
    grp.userData.avatarPart = name;
    parent.add(grp);
    return grp;
  };
  const build = look.build;
  const feminine = look.gender === "female";
  const bw = build === "skinny" ? 0.88 : build === "chunky" ? 1.24 : 1;
  const bd = build === "skinny" ? 0.7 : build === "chunky" ? 0.98 : 0.8;
  const armWidth = (build === "skinny" ? 0.95 : build === "chunky" ? 1.24 : 1.08) * (feminine ? 0.96 : 1);
  const shoulderScale = feminine ? 0.81 : 1;
  const armX = 8.05 * (build === "skinny" ? 0.91 : build === "chunky" ? 1.22 : 1) * shoulderScale;
  const shapeKey = `${build}|${look.gender}`;
  const FRONT = Math.PI / 2, BACK = Math.PI * 1.5;

  /** Torso surface in body space: half-width and front/back depth at a body height. */
  const torsoAt = (bodyY: number): [number, number] => {
    const [rx, rz] = torsoRadii(feminine, bodyY - TORSO_Y);
    return [rx * bw, rz * bd];
  };
  /** Front surface depth (body space) at a height and sideways offset, chest included. */
  const frontZ = (bodyY: number, x = 0) => {
    const [rx, rz] = torsoAt(bodyY);
    const s = Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
    return rz * s + (feminine ? bustLift(x / bw, bodyY - TORSO_Y) * Math.pow(s, 1.4) * bd : 0);
  };
  const backZ = (bodyY: number, x = 0) => {
    const [rx, rz] = torsoAt(bodyY);
    return -rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
  };
  /** Yaw that turns a flat detail's +z to face out of the torso front at (x, bodyY). */
  const frontYaw = (bodyY: number, x: number) => {
    const [rx, rz] = torsoAt(bodyY);
    return Math.atan2(x / (rx * rx), Math.max(1e-3, frontZ(bodyY, x)) / (rz * rz));
  };
  /** Head surface (head-local): matches the active male or softer feminine head contour. */
  const headRings = feminine ? HEAD_RINGS_FEMALE : HEAD_RINGS;
  const faceZ = (y: number) => ringAt(headRings, y)[1];
  const headX = (y: number) => ringAt(headRings, y)[0];

  const skinM = mat(look.skin, { roughness: 0.62, metalness: 0.02 });
  const topM = look.top === "flannel" ? plaid(look.topColor) : mat(look.topColor, { roughness: 0.9 }, true);
  const shoeM = mat(look.shoesColor, { roughness: 0.42, metalness: 0.06 });
  const hairM = mat(look.hairColor, { roughness: 0.88 }, true);
  const seamM = mat(shade(look.topColor, 0.66), { roughness: 0.9 });
  const trimM = mat(shade(look.topColor, 0.78), { roughness: 0.9 });
  const metalM = mat("#d6b77c", { metalness: 0.55, roughness: 0.36 });

  // ---- Pants materials: denim cuts get twill and copper stitching; others plain seams.
  const bottom = look.bottom;
  const denimCut = bottom === "jeans" || bottom === "ripped" || bottom === "shorts";
  const pantsM = denimCut ? denim(look.pantsColor)
    : bottom === "leggings" ? mat(look.pantsColor, { roughness: 0.62 })
      : bottom === "skirt" ? mat(look.pantsColor, { roughness: 0.9, side: THREE.DoubleSide }, true)
        : mat(look.pantsColor, { roughness: bottom === "sweats" ? 0.97 : 0.93 }, true);
  const pantsTrimM = denimCut ? denim(shade(look.pantsColor, 0.82)) : mat(shade(look.pantsColor, 0.82), { roughness: 0.95 }, true);
  // Seams are a darker shade of the cloth; copper thread only where jeans really show it (hems, fly, pockets).
  const seamLineM = mat(shade(look.pantsColor, 0.58), { roughness: 0.95 });
  const lineM = denimCut ? mat("#c88f3a", { roughness: 0.72 }) : seamLineM;
  const pantsHsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(look.pantsColor).getHSL(pantsHsl, THREE.SRGBColorSpace);
  const stripeM = mat(pantsHsl.l > 0.62 ? "#27272a" : "#f4f4f2", { roughness: 0.9 });

  // ---- Legs and shoes (pivots unchanged: hips at y=12, so walking and height are unaffected)
  const limbs = limbArt(build as Build, feminine);
  const legX = 3 * (build === "chunky" ? 1.15 : build === "skinny" ? 0.92 : 1) * (feminine ? 1.05 : 1);
  const legL = new THREE.Object3D();
  legL.position.set(-legX, 12, 0);
  const legR = new THREE.Object3D();
  legR.position.set(legX, 12, 0);
  const soleM = mat("#ebe4d6", { roughness: 0.9 });
  const laceM = mat("#e8dfca", { roughness: 0.84 });
  const sockM = mat("#f1eee6", { roughness: 0.92 }, true);
  const threadM = mat("#ece8de", { roughness: 0.9 });
  const pantsStyle: LegStyle | null = bottom === "skirt" ? null : bottom === "ripped" ? "jeans" : bottom;
  const pantsShape = pantsStyle ? legShape(build as Build, feminine, pantsStyle) : null;
  const bareShape = bottom === "shorts" || bottom === "skirt" ? legShape(build as Build, feminine, "skin") : null;
  for (const leg of [legL, legR]) {
    const outer = leg === legR ? 0 : Math.PI;
    const strip = (shape: LegShape, y0: number, y1: number, a0: number, a1: number, lift: number, m: THREE.Material, rows = 4, cols = 6, puff = 0, ragged = 0) =>
      add(leg, legPatch(shape, y0, y1, a0, a1, lift, rows, cols, puff, ragged), m, 0, 0, 0);
    if (bareShape) {
      add(leg, legMesh(bareShape), skinM, 0, 0, 0);
      // Crew socks above the sneaker, striped in the outfit colour.
      strip(bareShape, -10.35, -11.35, 0, Math.PI * 2, 0.09, sockM, 3, 24);
      if (fine) strip(bareShape, -10.55, -10.72, 0, Math.PI * 2, 0.13, mat(look.topColor, { roughness: 0.9 }), 1, 24);
    }
    if (pantsShape) {
      const s = pantsShape;
      add(leg, legMesh(s), pantsM, 0, 0, 0);
      if (bottom === "shorts") {
        strip(s, -3.72, -4.22, 0, Math.PI * 2, 0.06, pantsTrimM, 2, 24); // rolled hem
        if (fine) {
          strip(s, -3.78, -3.86, 0, Math.PI * 2, 0.085, lineM, 1, 24);
          strip(s, 1.6, -3.72, outer - 0.035, outer + 0.035, 0.03, seamLineM, 8, 1); // outseam
        }
      } else if (bottom === "leggings") {
        strip(s, -10.7, -11.05, 0, Math.PI * 2, 0.035, pantsTrimM, 1, 24);
        if (fine) strip(s, 1.6, -10.7, outer - 0.03, outer + 0.03, 0.02, seamLineM, 14, 1);
      } else if (bottom === "sweats") {
        strip(s, -10.75, -11.55, 0, Math.PI * 2, 0.06, pantsTrimM, 2, 24); // elastic ankle cuff
        if (fine) {
          strip(s, 1.5, -10.2, outer - 0.13, outer + 0.13, 0.035, stripeM, 14, 2); // track stripe
          for (const y of [-10.98, -11.3]) strip(s, y, y - 0.07, 0, Math.PI * 2, 0.085, lineM, 1, 24);
        }
      } else {
        // Jeans, ripped jeans and cargos: the hem is the same cloth turned up.
        strip(s, -10.85, -11.35, 0, Math.PI * 2, 0.055, pantsM, 2, 24);
        if (fine) {
          strip(s, 1.6, -10.85, outer - 0.035, outer + 0.035, 0.03, seamLineM, 14, 1); // outseam
          strip(s, -10.92, -11.0, 0, Math.PI * 2, 0.075, lineM, 1, 24); // hem stitch
          for (const y of [-5.45, -5.95]) strip(s, y, y - 0.08, BACK - 0.62, BACK + 0.62, 0.03, seamLineM, 1, 8); // knee creases
        }
        if (bottom === "cargo") {
          strip(s, -0.7, -3.6, outer - 0.5, outer + 0.5, 0.1, pantsTrimM, 5, 6, 0.24); // bellows pocket
          strip(s, -0.45, -1.35, outer - 0.56, outer + 0.56, 0.4, pantsTrimM, 2, 6, 0.08); // flap
          if (fine) {
            const r = legRadius(s, -1.25) + 0.62;
            add(leg, g.faceDetail, lineM, Math.cos(outer) * r, -1.25, s.bend(-1.25) + Math.sin(outer) * r * s.squash).scale.setScalar(0.24);
            for (const y of [-4.75, -6.75]) strip(s, y, y - 0.08, FRONT - 0.75, FRONT + 0.75, 0.03, seamLineM, 1, 8); // articulated knee
          }
        }
        if (bottom === "ripped") {
          // Torn hole: a ragged lens of skin crossed by frayed white weft threads.
          const rip = (y0: number, y1: number, centre: number, half: number) => {
            strip(s, y0, y1, centre - half, centre + half, 0.04, skinM, 7, 6, 0, 0.35);
            for (let k = 1; k <= 3; k++) {
              const y = y0 + ((y1 - y0) * k) / 4;
              const w = half * (0.35 + 0.65 * Math.sin((Math.PI * k) / 4)) * 0.95;
              strip(s, y + 0.04, y - 0.04, centre - w, centre + w, 0.075, threadM, 1, 6);
            }
          };
          rip(-5.05, -6.65, FRONT + (leg === legR ? 0.08 : -0.08), 0.46);
          if (leg === legR) rip(-0.55, -1.45, FRONT + 0.22, 0.3);
        }
      }
    }
    // Low-profile sneaker (slightly sleeker for female); tread height is unchanged.
    const sw = feminine ? 2.16 : 2.42;
    const sl = feminine ? 3.25 : 3.5;
    add(leg, g.shoeShell, shoeM, 0, -12.9, 1.0).scale.set(sw, feminine ? 1.9 : 2.05, sl);
    add(leg, g.shoeShell, soleM, 0, -13.75, 1.0).scale.set(sw + 0.16, 1.12, sl + 0.18);
    for (const [k, laceY] of [-11.0, -11.24].entries()) {
      const lace = add(leg, g.softBox, laceM, 0, laceY, 2.45 + k * 0.7);
      lace.scale.set(1.7, 0.26, 0.48);
      lace.rotation.x = 0.25;
    }
  }

  // ---- Hips: trouser seat (or skirt) and everything visible at the waist
  const tucked = look.top === "tshirt" || look.top === "flannel" || look.top === "tank";
  const cropped = look.top === "crop" || look.top === "tube";
  const waistShows = tucked || cropped;
  const waist = torsoAt(18);
  const [beltRx, beltRz] = waist;
  const fit: SeatFit = { waist, feminine, under: !waistShows };
  const seatKey = `seat|${shapeKey}|${fit.under ? "under" : "out"}`;
  /** Seat surface point at a sideways offset on the front (or back) of the hips. */
  const onSeat = (x: number, y: number, lift: number, back = false) => {
    const d = Math.asin(Math.max(-0.97, Math.min(0.97, x / (seatRadii(y, fit)[0] + lift))));
    return new THREE.Vector3(...seatPoint(back ? BACK + d : FRONT - d, y, fit, lift));
  };
  if (bottom === "skirt") {
    const skirtWaist: [number, number] = feminine ? [waist[0] * 1.08, waist[1] * 1.06] : waist;
    const skirt = add(body, skirtGeometry(`skirt|${shapeKey}|${waistShows ? "waist" : "under"}`, skirtWaist, waistShows ? SKIRT_FLARE : SKIRT_UNDER), pantsM, 0, 0, 0);
    skirt.name = "skirt";
    const under = add(body, seatGeometry(seatKey, fit), mat(shade(look.pantsColor, 0.4), { roughness: 0.95 }), 0, 0, 0);
    under.scale.set(0.86, 1, 0.78);
    if (waistShows) add(body, g.band, pantsTrimM, 0, 18.0, 0).scale.set(beltRx * 1.03, 1.05, beltRz * 1.04);
  } else {
    add(body, seatGeometry(seatKey, fit), pantsM, 0, 0, 0).name = "trouserSeat";
  }
  const belted = waistShows && (bottom === "jeans" || bottom === "ripped" || bottom === "cargo" || bottom === "shorts");
  if (belted) {
    const belt = add(body, g.band, mat("#34322e", { roughness: 0.45 }), 0, 18.1, 0);
    belt.name = "belt";
    belt.scale.set(beltRx * 1.025, 1.0, beltRz * 1.035);
    add(body, g.softBox, metalM, 0, 18.1, beltRz * 1.035 + 0.12).scale.set(1.6, 1.15, 0.36);
    if (fine) {
    // Belt loops stand proud of the belt; the back loop sits on the centre seam.
    for (const a of [FRONT - 0.62, FRONT + 0.62, FRONT - 1.5, FRONT + 1.5, BACK]) {
      const loop = add(body, g.box, pantsM, Math.cos(a) * (beltRx * 1.025 + 0.1), 18.1, Math.sin(a) * (beltRz * 1.035 + 0.1));
      loop.scale.set(0.46, 1.3, 0.22);
      loop.rotation.y = Math.atan2(Math.cos(a) / beltRx, Math.sin(a) / beltRz);
    }
    const kx = seatRadii(16.5, fit)[0] / 6.2;
    // Fly: J-stitch plus the centre seam running down to the crotch.
    const fly = [[0.95, 17.3], [1.0, 15.9], [0.92, 14.8], [0.55, 14.1], [0, 13.8]].map(([x, y]) => onSeat(x * kx, y, 0.06));
    add(body, curveTube(`fly|${shapeKey}`, fly, 0.09, false, 1, 12), lineM, 0, 0, 0);
    const centreSeam = [[0, 17.3], [0, 15.4], [0, 13.6], [0, 12.6]].map(([x, y]) => onSeat(x, y, 0.05));
    add(body, curveTube(`flyseam|${shapeKey}`, centreSeam, 0.07, false, 1, 12), lineM, 0, 0, 0);
    for (const sx of [-1, 1]) {
      // Scooped front pocket opening, riveted at the waistband on denim.
      const pocket = [[2.75, 17.35], [3.05, 16.6], [3.65, 15.95], [4.45, 15.55], [5.2, 15.4]].map(([x, y]) => onSeat(sx * x * kx, y, 0.06));
      add(body, curveTube(`pocket|${shapeKey}|${sx}`, pocket, 0.1, false, 1, 12), lineM, 0, 0, 0);
      if (denimCut) {
        const rivet = onSeat(sx * 2.8 * kx, 17.2, 0.1);
        add(body, g.faceDetail, metalM, rivet.x, rivet.y, rivet.z).scale.setScalar(0.17);
      }
      // Back patch pocket hugging the seat, with a stitched top edge.
      const centre = BACK + sx * Math.asin(Math.min(0.9, (2.4 * kx) / seatRadii(15.4, fit)[0]));
      const half = 0.2;
      add(body, seatPatch(`backPocket|${shapeKey}|${sx}`, fit, centre - half, centre + half, 16.5, 14.05, 0.06, 0.12), pantsTrimM, 0, 0, 0);
      add(body, seatPatch(`backStitch|${shapeKey}|${sx}`, fit, centre - half * 0.9, centre + half * 0.9, 16.3, 16.18, 0.2), lineM, 0, 0, 0);
      if (denimCut) {
        // The classic gull-wing stitch on the back pocket.
        for (const side of [-1, 1]) {
          const a = centre + side * half * 0.45;
          const p = seatPoint(a, 15.45, fit, 0.24);
          const stitch = add(body, g.box, lineM, p[0], p[1], p[2]);
          stitch.scale.set(0.95 * kx, 0.09, 0.06);
          stitch.rotation.y = Math.atan2(Math.cos(a) / beltRx, Math.sin(a) / beltRz);
          stitch.rotateZ(side * 0.3);
        }
      }
    }
    }
  } else if (waistShows && (bottom === "sweats" || bottom === "leggings")) {
    // Elastic waistband; sweats get a drawstring.
    add(body, g.band, pantsTrimM, 0, 18.0, 0).scale.set(beltRx * 1.02, bottom === "leggings" ? 1.35 : 1.1, beltRz * 1.03);
    if (bottom === "sweats" && fine) {
      const cord = mat("#e7ddc8", { roughness: 0.85 });
      for (const sx of [-1, 1]) {
        const p = onSeat(sx * 0.55, 17.4, 0.32);
        add(body, g.finger, cord, p.x, p.y - 0.6, p.z).scale.set(0.3, 0.85, 0.3);
        add(body, g.faceDetail, cord, p.x, p.y - 1.85, p.z + 0.05).scale.setScalar(0.3);
      }
    }
  }

  // ---- Torso
  const band: [number, number] | undefined = look.top === "crop" ? [0.6, 10] : look.top === "tube" ? [0.9, 7.0] : undefined;
  const torsoGeometry = shared(`torso|${feminine ? "f" : "m"}|${waistShows ? "tucked" : "untucked"}|${band ? band.join(",") : ""}`, () => tailoredTorso(feminine, waistShows, band));
  const torso = add(body, torsoGeometry, band ? [skinM, topM] : topM, 0, TORSO_Y, 0);
  torso.scale.set(bw, 1, bd);
  torso.userData.articulated = true;
  // Hems and crop edges are children of the torso so they follow its breathing exactly.
  const torsoBand = (y0: number, y1: number, lift: number, m: THREE.Material) => add(torso, torsoStrip(feminine, y0, y1, lift), m, 0, 0, 0);
  if (look.top === "hoodie") torsoBand(-7.6, -6.8, 0.12, trimM); // ribbed hem
  if (look.top === "jacket") torsoBand(-7.6, -6.95, 0.1, trimM);
  if (look.top === "crop") torsoBand(0.45, 1.0, 0.1, trimM);
  if (look.top === "tube") {
    torsoBand(0.75, 1.25, 0.1, trimM);
    torsoBand(6.7, 7.15, 0.1, trimM);
  }
  if (cropped) add(body, g.faceDetail, mat(shade(look.skin, 0.62), { roughness: 0.8 }), 0, 19.7, frontZ(19.7) - 0.1).scale.set(0.26, 0.38, 0.14); // navel
  add(body, limbs.neck, skinM, 0, 29.6, 0.5).scale.set(feminine ? 1.0 : 1.14, feminine ? 1.12 : 1.08, feminine ? 0.95 : 1.02);
  // Deltoid caps blend the torso into the arms: sloped & sleek for female, broader for male.
  for (const sx of [-1, 1]) {
    const capMat = look.top === "tube" || (feminine && look.top === "tank") ? skinM : topM;
    const shoulder = add(body, g.faceDetail, capMat, sx * (armX - (feminine ? 1.5 : 2.3)), feminine ? 27.35 : 27.2, 0);
    if (feminine) {
      shoulder.scale.set(2.15 * armWidth, 1.72, torsoAt(27.4)[1] * 0.8);
      shoulder.rotation.z = sx * -0.32;
    } else {
      shoulder.scale.set(3.0 * armWidth, 2.6, torsoAt(27.2)[1] * 0.86);
    }
  }
  // Collar ring hugging the neck (softer, narrower scoop on female tees/crops).
  if (look.top !== "tank" && look.top !== "tube") {
    const cw = feminine ? 2.15 * Math.max(0.92, bw * 0.9) : 2.6 * Math.max(1, bw * 0.95);
    add(body, g.band, seamM, 0, 30.4, 0.25).scale.set(cw, feminine ? 0.65 : 0.9, feminine ? 2.0 : 2.35);
    if (feminine && (look.top === "tshirt" || look.top === "crop")) {
      // Flattering curved scoop neckline showing collarbone skin.
      add(body, g.faceDetail, skinM, 0, 29.4, frontZ(29.4) - 0.85).scale.set(2.35 * bw, 1.35, 1.3);
    }
  }

  if (look.top === "jacket") {
    // Placket, zipper, lapels and pockets lie on the measured front surface.
    for (const y of [14.6, 16.5, 19.5, 22.5, 25.5]) {
      add(body, g.softBox, seamM, 0, y, frontZ(y) + 0.05).scale.set(0.9, 3.2, 0.4);
    }
    add(body, g.faceDetail, mat("#d6b77c", { metalness: 0.48, roughness: 0.38 }), 0, 27, frontZ(27) + 0.3).scale.set(0.45, 0.75, 0.3);
    for (const sx of [-1, 1]) {
      const lapel = add(body, g.softBox, trimM, sx * 1.9, 27.4, frontZ(27.4, sx * 1.9) + 0.05);
      lapel.scale.set(2.1, 5, 0.45);
      lapel.rotation.z = sx * -0.32;
      lapel.rotation.y = sx * 0.18;
      const px = sx * 3.9 * bw, py = 18.3;
      const pocket = add(body, g.softBox, trimM, px, py, frontZ(py, px) + 0.05);
      pocket.scale.set(2.6, 0.45, 0.6);
      pocket.rotation.y = frontYaw(py, px);
    }
  }
  if (look.top === "hoodie") {
    // Kangaroo pocket wrapped onto the belly; drawstrings drop from the collar over the chest.
    const py = 17.6;
    add(body, g.faceDetail, trimM, 0, py, frontZ(py) - 0.35).scale.set(4.2 * bw, 2.5, 0.9);
    const cord = mat("#e7ddc8", { roughness: 0.85 });
    for (const sx of [-1.2, 1.2]) {
      const zTop = frontZ(28.2, sx) + 0.28, zEnd = frontZ(25.2, sx) + (feminine ? 0.55 : 0.3);
      const string = add(body, g.finger, cord, sx, 26.7, (zTop + zEnd) / 2);
      string.scale.set(0.42, 1.25, 0.42);
      string.rotation.x = -Math.atan2(zEnd - zTop, 3.0);
      add(body, g.faceDetail, cord, sx, 25, zEnd + 0.05).scale.setScalar(0.38);
    }
    // Hood is always down: a soft roll around the back of the neck draping onto the shoulder blades.
    const hood = part(body, "hood");
    hood.userData.hoodDown = true;
    add(hood, g.hoodRoll, topM, 0, 30.3, 0.2).scale.set(Math.max(1, bw * 0.95), 1, 0.95);
    add(hood, g.faceDetail, topM, 0, 27.4, backZ(27.4) - 0.2).scale.set(3.9 * bw, 3.2, 1.1);
  }
  if (look.top === "tank") {
    // Scooped neckline reveals skin on the upper chest (deeper, delicate scoop on female).
    if (feminine) {
      add(body, g.faceDetail, skinM, 0, 28.65, frontZ(28.65) - 0.85).scale.set(2.55 * bw, 1.95, 1.45);
      add(body, g.band, seamM, 0, 30.05, 0.2).scale.set(2.05 * bw, 0.32, 1.95);
    } else {
      add(body, g.faceDetail, skinM, 0, 28.6, frontZ(28.6) - 1.1).scale.set(2.8, 1.8, 1.3);
      add(body, g.band, seamM, 0, 30, 0.2).scale.set(2.5, 0.4, 2.3);
    }
  }
  if ((look.top === "tshirt" || look.top === "flannel") && !feminine) {
    // Chest pocket sewn flat onto the shirt surface.
    const px = -3.1 * bw, py = 24.3;
    const pocket = add(body, g.softBox, seamM, px, py, frontZ(py, px) + 0.06);
    pocket.scale.set(2.3, 2.4, 0.3);
    pocket.rotation.y = frontYaw(py, px);
  }
  if (look.top === "flannel") {
    const buttonM = mat("#e8d6af", { metalness: 0.12, roughness: 0.58 });
    for (const y of [17.5, 20.5, 23.5, 26.5]) add(body, g.faceDetail, buttonM, 0, y, frontZ(y) + 0.1).scale.set(0.38, 0.38, 0.22);
    for (const sx of [-1, 1]) {
      const collar = add(body, g.softBox, trimM, sx * 1.6, 29.6, frontZ(29.6, sx * 1.6) + 0.1);
      collar.scale.set(2.2, 1.4, 0.4);
      collar.rotation.z = sx * 0.5;
    }
  }

  // ---- Arms
  const armL = new THREE.Object3D();
  armL.position.set(-armX, 28, 0);
  const armR = new THREE.Object3D();
  armR.position.set(armX, 28, 0);
  const cuffM = mat(shade(look.top === "flannel" ? "#555555" : look.topColor, 0.8), {}, true);
  for (const arm of [armL, armR]) {
    const armScale = 1.08 * armWidth;
    if (look.top === "tank" || look.top === "tube") {
      add(arm, limbs.armSkin, skinM, 0, 0, 0).scale.set(armScale, 1, armScale);
    } else if (look.top === "tshirt" || look.top === "crop") {
      add(arm, limbs.armSkin, skinM, 0, 0, 0).scale.set(armScale, 1, armScale);
      add(arm, limbs.sleeve, topM, 0, 0.1, 0).scale.set(armScale * 1.03, 1, armScale * 1.05);
    } else {
      add(arm, limbs.armCloth, topM, 0, 0, 0).scale.set(armScale, 1, armScale);
      const cw = feminine ? 1.18 * armWidth : 1.55 * armWidth;
      add(arm, g.band, cuffM, feminine ? 0 : -0.05, -11.9, 0.2).scale.set(cw, feminine ? 0.78 : 0.9, cw * 0.92);
    }
    add(arm, limbs.hand, skinM, 0, -12.7, 0.25).scale.setScalar((feminine ? 0.66 : 0.8) * armWidth);
  }

  // ---- Head
  const head = new THREE.Group();
  head.name = "head";
  head.position.set(0, HEAD_Y, HEAD_Z);
  head.scale.set(1.07 * (feminine ? 0.975 : 1), 1.07, 1.07);
  body.add(head);
  add(head, feminine ? g.headFemale : g.head, skinM, 0, 0, 0);
  // Nose, ears (delicate button nose & smaller ears on female).
  if (feminine) {
    add(head, g.faceDetail, skinM, 0, -0.58, faceZ(-0.58) - 0.2).scale.set(0.56, 0.85, 0.62);
    add(head, g.faceDetail, mat(shade(look.skin, 0.93), { roughness: 0.68 }), 0, -1.05, faceZ(-1.05) + 0.14).scale.set(0.5, 0.3, 0.34);
  } else {
    add(head, g.faceDetail, skinM, 0, -0.5, faceZ(-0.5) - 0.15).scale.set(1.0, 1.3, 0.95);
    add(head, g.faceDetail, mat(shade(look.skin, 0.9), { roughness: 0.7 }), 0, -1.4, faceZ(-1.4) + 0.42).scale.set(0.9, 0.42, 0.4);
  }
  const earX = headX(0);
  const innerEar = mat(shade(look.skin, 0.82), { roughness: 0.8 });
  for (const sx of [-1, 1]) {
    const es = feminine ? 0.84 : 1;
    add(head, g.faceDetail, skinM, sx * (earX - 0.12), -0.05, -0.2).scale.set(0.72 * es, 1.42 * es, 0.95 * es);
    add(head, g.faceDetail, innerEar, sx * (earX + 0.4 * es), -0.05, 0.04).scale.set(0.2 * es, 0.9 * es, 0.56 * es);
  }
  // Earrings hang from the lobes.
  if (look.earrings !== "none") {
    const earM = look.earrings === "hoops" ? mat("#f2b632", { metalness: 1, roughness: 0.2 }) : mat("#eef3f8", { metalness: 0.9, roughness: 0.15 });
    for (const sx of [-1, 1]) {
      if (look.earrings === "studs") {
        add(head, g.ball, earM, sx * (earX + (feminine ? 0.32 : 0.42)), -0.95, -0.05).scale.setScalar(0.32);
      } else {
        const hoop = add(head, g.ring, earM, sx * (earX + 0.16), -2.0, -0.15);
        hoop.scale.setScalar(feminine ? 0.68 : 0.6);
        hoop.rotation.y = Math.PI / 2;
      }
    }
  }
  // Eyes seated in the face surface: larger expressive eyes, tinted eyeshadow, winged liner & arched brows for female.
  const white = mat("#fff6e8", { roughness: 0.22 });
  const iris = mat("#35271f", { roughness: 0.16 });
  const glint = mat("#fffdf4", { roughness: 0.14 });
  const shadowColor =
    look.makeup === "goth" ? "#261b2e"
    : look.makeup === "pink" ? "#" + new THREE.Color(look.skin).lerp(new THREE.Color("#d96b98"), 0.42).getHexString()
    : look.makeup === "berry" ? "#" + new THREE.Color(look.skin).lerp(new THREE.Color("#7e305a"), 0.48).getHexString()
    : look.makeup === "red" ? "#" + new THREE.Color(look.skin).lerp(new THREE.Color("#9e5d52"), 0.42).getHexString()
    : look.makeup === "nude" ? "#" + new THREE.Color(look.skin).lerp(new THREE.Color("#8b5e4c"), 0.34).getHexString()
    : "#" + new THREE.Color(look.skin).lerp(new THREE.Color("#6b4c47"), 0.28).getHexString();
  const lidM = feminine
    ? mat(shadowColor, { roughness: 0.56 })
    : mat(shade(look.skin, 0.96), { roughness: 0.66 });
  const linerM = mat("#161114", { roughness: 0.42 });
  const brow = mat(shade(look.hairColor, 0.62), { roughness: 0.95 });
  const eyeY = feminine ? 0.68 : 0.75;
  const eyeZ = faceZ(eyeY) - (feminine ? 0.72 : 0.5);
  const eyes = part(head, "eyes");
  for (const sx of [-1, 1]) {
    const ex = sx * (feminine ? 1.94 : 2.05);
    const ew = feminine ? 1.32 : 1.3;
    const eh = feminine ? 1.48 : 1.4;
    add(eyes, g.faceDetail, white, ex, eyeY, eyeZ).scale.set(ew, eh, feminine ? 0.86 : 0.95);
    const pupil = add(eyes, g.faceDetail, iris, ex + sx * -0.06, eyeY - 0.08, eyeZ + (feminine ? 0.72 : 0.8));
    pupil.scale.set(feminine ? 0.76 : 0.72, feminine ? 0.88 : 0.82, 0.28);
    pupil.name = "pupil";
    add(eyes, g.faceDetail, glint, ex - 0.2, eyeY + 0.24, eyeZ + (feminine ? 0.96 : 1.05)).scale.set(feminine ? 0.24 : 0.22, feminine ? 0.26 : 0.24, 0.1);
    if (feminine) {
      add(eyes, g.faceDetail, glint, ex + 0.25, eyeY - 0.2, eyeZ + 0.94).scale.set(0.1, 0.1, 0.06);
    }
    const lid = add(eyes, g.lid, lidM, ex, eyeY + (feminine ? 0.08 : 0.05), eyeZ);
    lid.scale.set(ew * 1.07, feminine ? 1.15 : 1.0, feminine ? 0.96 : 1.04);
    lid.rotation.x = feminine ? 0.48 : 0.55;
    lid.rotation.z = sx * -0.06;
    if (feminine) {
      // Soft high-arched feminine eyebrow (rises gently from nose toward peak, tapers softly down outside).
      const browInner = add(eyes, g.finger, brow, ex - sx * 0.42, 2.74, faceZ(2.74) - 0.1);
      browInner.scale.set(0.22, 0.62, 0.2);
      browInner.rotation.z = Math.PI / 2 + sx * 0.22;
      const browOuter = add(eyes, g.finger, brow, ex + sx * 0.52, 2.66, faceZ(2.66) - 0.38);
      browOuter.scale.set(0.17, 0.58, 0.17);
      browOuter.rotation.z = Math.PI / 2 - sx * 0.28;
      // Sleek dark cat-eye wing & fanned lashes seated along the upper lid rim.
      const wing = add(eyes, g.finger, linerM, ex + sx * 1.42, eyeY + 0.44, eyeZ + 0.24);
      wing.scale.set(0.14, 0.36, 0.13);
      wing.rotation.z = -sx * 1.12;
      for (const [deg, tilt, len] of [[32, 0.42, 0.25], [50, 0.68, 0.33], [66, 0.94, 0.38], [82, 1.2, 0.33]]) {
        const phi = (deg * Math.PI) / 180;
        const bx = ex + sx * (ew * 1.04) * Math.sin(phi);
        const by = eyeY + 0.16 - 0.44 * Math.cos(phi);
        const bz = eyeZ + 0.82 * Math.cos(phi);
        const lash = add(eyes, g.finger, linerM, bx + sx * Math.sin(tilt) * 0.34, by + Math.cos(tilt) * 0.34, bz + 0.06);
        lash.scale.set(0.13, len, 0.12);
        lash.rotation.z = -sx * tilt;
      }
    } else {
      const browMesh = add(eyes, g.finger, brow, ex, 2.65, faceZ(2.7) + 0.05);
      browMesh.scale.set(0.5, 1.05, 0.35);
      browMesh.rotation.z = Math.PI / 2 + sx * 0.12;
    }
  }
  // Mouth: fuller cupid's-bow lips with subtle gloss highlight on female; soft smile on male.
  const mouthY = feminine ? -2.42 : -2.55;
  const lipColor = MAKEUP_LIPS[look.makeup] ?? (feminine ? "#bf5c66" : "#7d3934");
  const lipM = mat(lipColor, { roughness: feminine ? (look.makeup === "none" ? 0.42 : 0.24) : 0.65, metalness: feminine && look.makeup !== "none" ? 0.08 : 0 });
  if (feminine) {
    const mz = faceZ(mouthY) - 0.06;
    const smile = add(head, g.smile, lipM, 0, mouthY + 0.62, mz + 0.08);
    smile.scale.set(1.08, 0.92, 0.68);
    smile.rotation.x = -0.18;
    // Upper cupid's bow lobes
    for (const sx of [-1, 1]) {
      const bow = add(head, g.faceDetail, lipM, sx * 0.42, mouthY + 0.06, mz - 0.05);
      bow.scale.set(0.56, 0.32, 0.42);
      bow.rotation.z = sx * -0.18;
    }
    // Plump lower lip cushion + glossy catchlight
    add(head, g.faceDetail, lipM, 0, mouthY - 0.32, faceZ(mouthY - 0.32) - 0.08).scale.set(0.92, 0.42, 0.48);
    if (look.makeup !== "goth") {
      const gloss = mat("#" + new THREE.Color(lipColor).lerp(new THREE.Color("#ffffff"), 0.55).getHexString(), { roughness: 0.14 });
      add(head, g.faceDetail, gloss, -0.16, mouthY - 0.3, faceZ(mouthY - 0.3) + 0.34).scale.set(0.32, 0.12, 0.1);
    }
    // Soft rosy cheek blush seated flush against the cheekbones (never bulky bumps!).
    const blushTarget = look.makeup === "goth" ? "#8c546e" : look.makeup === "berry" ? "#b84574" : "#e8788c";
    const blushAmount = look.makeup === "none" ? 0.2 : 0.34;
    const blushM = mat("#" + new THREE.Color(look.skin).lerp(new THREE.Color(blushTarget), blushAmount).getHexString(), { roughness: 0.78 });
    for (const sx of [-1, 1]) {
      const by = -1.1;
      const bx = sx * 2.95;
      const [rx, rz] = ringAt(headRings, by);
      const bz = Math.sqrt(Math.max(0.1, 1 - (bx / rx) ** 2)) * rz - 0.12;
      const blush = add(head, g.faceDetail, blushM, bx, by, bz);
      blush.scale.set(1.18, 0.62, 0.24);
      blush.rotation.y = sx * 0.58;
    }
  } else {
    const mouth = add(head, g.smile, lipM, 0, mouthY + 0.75, faceZ(mouthY) + 0.05);
    mouth.scale.set(1.15, 0.95, 0.6);
    mouth.rotation.x = -0.2;
    const cheek = mat(shade(look.skin, 1.06), { roughness: 0.72 });
    for (const sx of [-1, 1]) add(head, g.faceDetail, cheek, sx * 3.4, -1.2, faceZ(-1.2) - 0.55).scale.set(1.15, 0.75, 0.5);
  }

  // ---- Facial hair (shapes hug the jaw)
  const fh = mat(look.hairColor, { roughness: 1 });
  if (look.facial === "stubble") {
    add(head, g.jaw, mat(shade(look.skin, 0.72), { roughness: 1 }), 0, 0, 0.05);
  } else if (look.facial === "mustache" || look.facial === "goatee" || look.facial === "beard") {
    for (const sx of [-1, 1]) {
      const m = add(head, g.finger, fh, sx * 0.95, -1.75, faceZ(-1.75) + 0.2);
      m.scale.set(0.62, 0.85, 0.5);
      m.rotation.z = sx * (Math.PI / 2 - 0.3);
    }
    if (look.facial === "goatee") {
      add(head, g.faceDetail, fh, 0, -4.1, faceZ(-4.1) - 0.2).scale.set(1.3, 1.3, 0.8);
    }
    if (look.facial === "beard") {
      const beard = add(head, g.jaw, fh, 0, -0.35, 0.15);
      beard.scale.set(1.04, 1.3, 1.08);
    }
  }

  // ---- Hair (only what is visible; a hat replaces the crown so nothing pokes through)
  const hasHat = look.hat !== "none";
  const hair = part(head, "hair");
  const style = look.hair;
  const tieM = mat(shade(look.topColor, 1.1), { roughness: 0.6 });
  /** Hair tie wrapped around a tail, its ring square to the tail's direction. */
  const tie = (x: number, y: number, z: number, dir: THREE.Vector3, size: number) => {
    const t = add(hair, g.ring, tieM, x, y, z);
    t.scale.setScalar(size);
    t.quaternion.setFromUnitVectors(Z_AXIS, dir.normalize());
  };
  if (style !== "bald") {
    if (hasHat) {
      // Only the back/sides peek out below the hat; the forehead stays clear.
      if (style !== "mohawk" && style !== "bob") add(hair, g.hatHair, hairM, 0, 0, 0);
    } else if (style === "buzz") {
      add(hair, g.buzzShell, hairM, 0, 0, 0);
    } else if (style === "messy") {
      add(hair, g.hairShell, hairM, 0, 0, 0);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        const lock = add(hair, g.faceDetail, hairM, Math.cos(a) * 2.5, 5.0 + (i % 3) * 0.3, Math.sin(a) * 2.5 - 0.5);
        lock.scale.set(1.9, 1.4, 1.9);
      }
      for (const sx of [-1, 1]) add(hair, g.faceDetail, hairM, sx * 1.5, 4.0, faceZ(4.0) - 0.3).scale.set(1.9, 0.9, 1.0);
    } else if (style === "mohawk") {
      // Shaved scalp hugging the skull, tinted between skin and hair.
      const shaved = "#" + new THREE.Color(look.skin).lerp(new THREE.Color(look.hairColor), 0.28).getHexString();
      add(hair, g.shavedShell, mat(shaved, { roughness: 0.92 }), 0, 0, 0);
      for (let i = 0; i < 5; i++) {
        const t = i / 4, a = -0.4 + t * 2.2;
        const spike = add(hair, g.faceDetail, hairM, 0, 4.2 + Math.cos(a) * 2.6, Math.sin(-a + 0.2) * 4 + 0.4);
        spike.scale.set(0.9, 2.2 - Math.abs(t - 0.4), 1.3);
        spike.rotation.x = a - 0.3;
      }
    } else if (style === "afro") {
      // Rounded cloud of curls framing the face.
      add(hair, g.afroShell, hairM, 0, 0, 0);
      for (const [x, y, z, r] of AFRO_PUFFS) add(hair, g.puff, hairM, x, y, z).scale.setScalar(r);
    } else {
      add(hair, g.hairShell, hairM, 0, 0, 0);
      if (style === "bob" || style === "pigtails") add(hair, g.bangs, hairM, 0, 0, 0);
      if (style === "long" && feminine) {
        // Smooth curtain bangs blended flush into the crown hairline.
        add(hair, g.bangs, hairM, 0, 0, 0);
        for (const sx of [-1, 1]) {
          const sweep = add(hair, g.faceDetail, hairM, sx * 2.55, 3.65, 2.55);
          sweep.scale.set(2.15, 0.95, 1.55);
          sweep.rotation.set(0.14, sx * -0.45, sx * -0.38);
        }
      }
      if (style === "bun") {
        add(hair, g.faceDetail, hairM, 0, 5.85, -2.15).scale.set(2.75, 2.35, 2.65);
        tie(0, 4.45, -1.9, new THREE.Vector3(0, 0.9, -0.42), 1.15);
      }
    }
    // Lengths and tails fall below any hat.
    if (style === "long") {
      add(hair, g.faceDetail, hairM, 0, feminine ? -3.4 : -2.8, -2.75).scale.set(feminine ? 5.75 : 5.6, feminine ? 7.8 : 6.6, feminine ? 3.25 : 3.2);
      for (const sx of [-1, 1]) {
        add(hair, g.faceDetail, hairM, sx * 4.55, -2.6, -0.8).scale.set(1.38, feminine ? 6.2 : 5.2, 2.65);
        if (feminine) {
          add(hair, shared(`longWave|${sx}`, () => tube(LONG_WAVE.map(([x, y, z, r]) => [x * sx, y, z, r] as [number, number, number, number]), 10)), hairM, 0, 0, 0);
        }
      }
    } else if (style === "mullet") {
      add(hair, g.faceDetail, hairM, 0, -3.6, -3.1).scale.set(4.3, 4.8, 2.4);
    } else if (style === "bob") {
      add(hair, g.bobShell, hairM, 0, 0, 0);
      if (feminine && !hasHat) {
        for (const sx of [-1, 1]) {
          const side = add(hair, g.faceDetail, hairM, sx * 2.0, 3.85, 2.75);
          side.scale.set(2.2, 1.05, 1.65);
          side.rotation.z = sx * -0.28;
        }
      }
    } else if (style === "ponytail") {
      add(hair, shared("ponytail", () => tube(PONYTAIL, 12)), hairM, 0, 0, 0);
      tie(0, 2.15, -5.65, new THREE.Vector3(0, -0.75, -0.85), 0.92);
      if (feminine) {
        for (const sx of [-1, 1]) {
          add(hair, shared(`wisp|${sx}`, () => tube(FACE_WISP.map(([x, y, z, r]) => [x * sx, y, z, r] as [number, number, number, number]), 8)), hairM, 0, 0, 0);
        }
      }
    } else if (style === "bun" && feminine && !hasHat) {
      for (const sx of [-1, 1]) {
        add(hair, shared(`wisp|${sx}`, () => tube(FACE_WISP.map(([x, y, z, r]) => [x * sx, y, z, r] as [number, number, number, number]), 8)), hairM, 0, 0, 0);
      }
    } else if (style === "pigtails") {
      for (const sx of [-1, 1]) {
        add(hair, shared(`pigtail|${sx}`, () => tube(PIGTAIL.map(([x, y, z, r]) => [x * sx, y, z, r] as [number, number, number, number]), 12)), hairM, 0, 0, 0);
        tie(sx * 5.45, 1.55, -2.3, new THREE.Vector3(sx * 0.9, -0.8, -0.3), 0.72);
      }
    } else if (style === "braids") {
      // Two plaited braids falling behind the shoulders, tied off at the ends.
      for (const sx of [-1, 1]) {
        const curve = new THREE.CatmullRomCurve3(BRAID_PATH.map(([x, y, z]) => new THREE.Vector3(x * sx, y, z)));
        const plaits = 9;
        for (let k = 0; k < plaits; k++) {
          const t = (k + 0.5) / plaits;
          const p = curve.getPointAt(t);
          const side = k % 2 ? 1 : -1;
          const size = 1 - t * 0.28;
          const plait = add(hair, g.faceDetail, hairM, p.x + side * 0.2, p.y, p.z);
          plait.scale.set(0.82 * size, 1.02, 0.74 * size);
          plait.rotation.z = side * 0.42;
        }
        const end = curve.getPointAt(1);
        tie(end.x, end.y + 0.1, end.z, new THREE.Vector3(0, 1, 0), 0.4);
        add(hair, g.faceDetail, hairM, end.x, end.y - 0.55, end.z).scale.set(0.5, 0.75, 0.45);
      }
    }
  }

  // ---- Hats (fit derived from the head profile)
  const hatM = mat(look.hatColor, { roughness: 0.9 });
  if (hasHat) {
    const hat = part(head, "hat");
    hat.userData.hatStyle = look.hat;
    hat.userData.facing = look.hat === "backwards" ? -1 : 1;
    if (look.hat === "beanie") {
      // Knit crown and folded cuff both follow the head profile; fabric bump reads as knit.
      add(hat, g.beanieCrown, mat(look.hatColor, { roughness: 0.95 }, true), 0, 0, 0);
      add(hat, g.beanieCuff, mat(shade(look.hatColor, 0.82), { roughness: 0.96 }, true), 0, 0, 0).name = "hatBand";
      add(hat, g.faceDetail, mat(look.hatColor, { roughness: 0.95 }, true), 0, 6.3, -0.3).scale.setScalar(1.05);
    } else if (look.hat === "cap" || look.hat === "backwards") {
      add(hat, g.capCrown, hatM, 0, 0, 0).name = "hatBand";
      // Brim sits at the crown's front edge (y~3.3), above the brows.
      // Crown stays fitted to the face; only the brim swaps to the nape for a backwards cap.
      const back = look.hat === "backwards";
      const visorY = back ? 1.3 : 3.35;
      const visor = add(hat, g.visor, mat(shade(look.hatColor, 0.86), { roughness: 0.85 }), 0, visorY, back ? -(faceZ(visorY) - 1.0) : faceZ(visorY) - 1.0);
      visor.name = "hatBrim";
      visor.rotation.set(back ? -0.1 : 0.1, back ? Math.PI : 0, 0);
      add(hat, g.faceDetail, mat(shade(look.hatColor, 0.7)), 0, 6.0, -0.1).scale.set(0.6, 0.3, 0.6);
    } else if (look.hat === "bucket") {
      add(hat, g.bucketCrown, hatM, 0, 5.0, 0).scale.set(1, 1, 0.97);
      const brim = add(hat, g.bucketBrim, mat(shade(look.hatColor, 0.9), { roughness: 0.92 }), 0, 3.0, 0);
      brim.name = "hatBrim";
      brim.scale.set(1, 1, 0.97);
      add(hat, g.band, mat(shade(look.hatColor, 0.6)), 0, 3.8, 0).scale.set(5.82, 0.6, 5.66);
    } else if (look.hat === "tinfoil") {
      const foil = mat("#d4d4d8", { metalness: 1, roughness: 0.25, flatShading: true });
      add(hat, g.foilCrown, foil, 0, 0, 0);
      const cone = add(hat, g.cone, foil, 0, 9.6, -0.2);
      cone.scale.set(0.8, 0.85, 0.8);
      cone.rotation.y = 0.3;
    }
  }

  // ---- Glasses: lenses ahead of the eyes, bridge on the nose, temples to the ears
  if (look.glasses !== "none") {
    const glasses = part(head, "glasses");
    glasses.userData.style = look.glasses;
    const gy = eyeY;
    const lensZ = eyeZ + 1.55;
    glasses.userData.lensZ = lensZ;
    const frame = mat(look.glasses === "shades" ? "#1b1a19" : "#2a211b", { roughness: 0.3, metalness: 0.2 });
    const lensM = look.glasses === "shades"
      ? mat("#141618", { metalness: 0.7, roughness: 0.12 })
      : mat("#cfe3ea", { roughness: 0.05, transparent: true, opacity: 0.28 });
    for (const sx of [-1, 1]) {
      const lens = add(glasses, g.lensDisc, lensM, sx * 2.1, gy, lensZ);
      lens.name = "lens";
      lens.scale.set(look.glasses === "shades" ? 1.22 : 1.1, look.glasses === "shades" ? 0.95 : 1.05, 1);
      lens.rotation.y = sx * 0.12;
      const rim = add(glasses, g.ring, frame, sx * 2.1, gy, lensZ + 0.05);
      rim.scale.set(look.glasses === "shades" ? 1.12 : 1.0, look.glasses === "shades" ? 0.88 : 0.98, 0.8);
      rim.rotation.y = sx * 0.12;
      // Temple arm: from the outer hinge back along the side of the head to the ear.
      const hingeX = sx * 3.85, earZ = 0;
      const tx = sx * (headX(gy) + 0.2);
      const len = Math.hypot(lensZ - earZ, hingeX - tx);
      const arm = add(glasses, g.box, frame, (hingeX + tx) / 2, gy + 0.1, (lensZ + earZ) / 2);
      arm.name = "templeArm";
      arm.scale.set(0.24, 0.3, len);
      arm.rotation.y = Math.atan2(hingeX - tx, lensZ - earZ);
    }
    add(glasses, g.box, frame, 0, gy + 0.35, lensZ + 0.05).scale.set(1.6, 0.3, 0.3);
  }

  // ---- Chain drapes on the shirt surface around the neck
  if (look.chain) {
    const chain = part(body, "chain");
    const gold = mat("#f2b632", { metalness: 1, roughness: 0.2 });
    const pts = [
      new THREE.Vector3(0, 30.1, -2.3), new THREE.Vector3(2.6, 29.9, -1.3), new THREE.Vector3(3.2, 29.2, 1.2),
      new THREE.Vector3(2.5, 27.6, frontZ(27.6, 2.5) + 0.35), new THREE.Vector3(0, 26.2, frontZ(26.2) + 0.4),
      new THREE.Vector3(-2.5, 27.6, frontZ(27.6, -2.5) + 0.35), new THREE.Vector3(-3.2, 29.2, 1.2), new THREE.Vector3(-2.6, 29.9, -1.3),
    ];
    add(chain, curveTube(`chain|${shapeKey}`, pts, 0.32, true), gold, 0, 0, 0);
    add(chain, g.ball, gold, 0, 25.3, frontZ(25.3) + 0.7).scale.set(0.9, 1.1, 0.6);
  }

  // ---- Back item: shaped bag volume (scalable group) + fixed straps outside it
  let backItem: THREE.Group | undefined;
  if (includeCosmeticBackItem && (look.back === "sack" || look.back === "backpack")) {
    const anchorY = 23.5;
    backItem = new THREE.Group();
    backItem.name = "backItem";
    backItem.userData.avatarPart = "bag";
    backItem.userData.bagType = look.back;
    backItem.position.set(0, anchorY, backZ(anchorY) + 0.3);
    body.add(backItem);
    const straps = part(body, "backStraps");
    const strapM = mat(look.back === "sack" ? "#3b3933" : shade(look.topColor === "#27272a" ? "#7c2d12" : "#27272a", 0.72), { roughness: 0.9 });
    if (look.back === "backpack") {
      const bpColor = look.topColor === "#27272a" ? "#7c2d12" : "#27272a";
      const bp = mat(bpColor, { roughness: 0.85 }, true);
      add(backItem, g.softBox, bp, 0, 0, -2.1).scale.set(8.4 * bw, 10.5, 4.2);
      add(backItem, g.faceDetail, bp, 0, 4.6, -2.1).scale.set(4.1 * bw, 1.6, 2.05);
      add(backItem, g.softBox, mat(shade(bpColor, 1.35), { roughness: 0.85 }), 0, -2, -4.3).scale.set(5.6 * bw, 4, 1.4);
      add(backItem, g.softBox, mat("#b89a62", { metalness: 0.34, roughness: 0.5 }), 0, -0.1, -5).scale.set(1.4, 0.4, 0.3);
      for (const sx of [-1, 1]) {
        const x = sx * 3.3 * bw;
        const pts = [
          new THREE.Vector3(x * 0.95, 27.5, backZ(27.5, x * 0.95) - 0.4),
          new THREE.Vector3(x, 30.3, -1.6),
          new THREE.Vector3(x * 1.05, 30.1, 1.6),
          new THREE.Vector3(x * 1.12, 27, frontZ(27, x * 1.12) + 0.3),
          new THREE.Vector3(x * 1.22, 22, frontZ(22, x * 1.22) + 0.3),
          new THREE.Vector3(x * 1.45, 18.6, frontZ(18.6) * 0.55),
          new THREE.Vector3(x * 1.4, 18.3, backZ(18.3) - 0.3),
        ];
        const strap = add(straps, curveTube(`pack-strap|${shapeKey}|${sx}`, pts, 0.62, false, 0.45), strapM, 0, 0, 0);
        strap.name = "backStrap";
      }
    } else {
      const sackM = mat("#242421", { roughness: 0.6, metalness: 0.05 });
      add(backItem, g.faceDetail, sackM, 0, -0.5, -3.3).scale.set(4.8 * bw, 6.2, 3.4);
      add(backItem, g.faceDetail, sackM, 0.4, 6.0, -2.3).scale.set(1.0, 1.5, 0.9);
      add(backItem, g.faceDetail, sackM, -0.6, 7.3, -2.2).scale.set(1.4, 0.7, 0.7);
      add(backItem, g.ring, strapM, 0.2, 5.0, -2.4).rotation.x = Math.PI / 2;
      // One tied cord slung over the right shoulder, across the chest, back around the left hip.
      const x = 3.2 * bw;
      const pts = [
        new THREE.Vector3(0.3, 28.6, backZ(28.6, 0.3) - 0.6),
        new THREE.Vector3(x, 30.3, -1.4),
        new THREE.Vector3(x * 1.05, 30, 1.6),
        new THREE.Vector3(x * 0.4, 26, frontZ(26, x * 0.4) + 0.3),
        new THREE.Vector3(-x * 0.8, 20, frontZ(20, -x * 0.8) + 0.3),
        new THREE.Vector3(-torsoAt(18)[0] - 0.2, 18, 0),
        new THREE.Vector3(-x * 0.6, 19, backZ(19, -x * 0.6) - 0.3),
      ];
      const strap = add(straps, curveTube(`sack-strap|${shapeKey}`, pts, 0.38, false), strapM, 0, 0, 0);
      strap.name = "backStrap";
    }
  }

  body.add(legL, legR, armL, armR);
  return { root, body, torso, head, legL, legR, armL, armR, backItem };
}
