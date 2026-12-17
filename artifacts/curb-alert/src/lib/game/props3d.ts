import { SMALL_CAN_SCALE } from "./balance";
import { hidingSpots } from "./hiding";
import { createLeafClusterTexture, foliageFinish } from "./scene-finish";
import { tentArt } from "./character-art";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { BLOCK_PX, DISTRICTS, NB, TILE, blockRing, districtOfBlock, rng, type Building, type World } from "./world";

export const GROUND = 2.4;
export const SIDEWALK = 2;

interface Group {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  ms: THREE.Matrix4[];
  cs: (THREE.Color | null)[];
  cast: boolean;
}

class Instancer {
  groups = new Map<string, Group>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  add(key: string, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0, color?: string, cast = true, rx = 0) {
    key += `:${Math.floor(x / 768)},${Math.floor(z / 768)}`;
    let g = this.groups.get(key);
    if (!g) {
      g = { geo, mat, ms: [], cs: [], cast };
      this.groups.set(key, g);
    }
    this.e.set(rx, ry, 0);
    this.q.setFromEuler(this.e);
    g.ms.push(this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz)).clone());
    g.cs.push(color ? new THREE.Color(color) : null);
  }

  build(parent: THREE.Object3D, shadows: boolean) {
    for (const g of this.groups.values()) {
      const im = new THREE.InstancedMesh(g.geo, g.mat, g.ms.length);
      g.ms.forEach((m, i) => im.setMatrixAt(i, m));
      if (g.cs.some((c) => c)) g.cs.forEach((c, i) => im.setColorAt(i, c ?? new THREE.Color(1, 1, 1)));
      im.castShadow = shadows && g.cast;
      im.receiveShadow = shadows;
      im.computeBoundingSphere();
      parent.add(im);
    }
  }
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const ADS: { bg: string; fg: string; l1: string; l2: string }[] = [
  { bg: "#1d4ed8", fg: "#fde047", l1: "INJURED?", l2: "1-800-SUE-THEM" },
  { bg: "#b91c1c", fg: "#ffffff", l1: "PAWN IT!", l2: "NO QUESTIONS ASKED" },
  { bg: "#065f46", fg: "#ecfccb", l1: "NEED HELP?", l2: "SAMHSA 1-800-662-4357" },
  { bg: "#7e22ce", fg: "#fbcfe8", l1: "HOT SINGLES", l2: "IN YOUR DUMPSTER" },
  { bg: "#f59e0b", fg: "#1c1917", l1: "VAPE HAVEN", l2: "CLOUDS 4 DAYZ" },
  { bg: "#0f172a", fg: "#38bdf8", l1: "CRYPTO PLAZA", l2: "TRUST US" },
];

const TAGS = ["TWEAK", "CURB4LYFE", "FREE COUCH", "NO COPS", "SKIDZ", "GHOST", "LOL", "RIP BIG T"];

export interface CityDetails {
  traffic: { nsR: THREE.MeshStandardMaterial; nsY: THREE.MeshStandardMaterial; nsG: THREE.MeshStandardMaterial; ewR: THREE.MeshStandardMaterial; ewY: THREE.MeshStandardMaterial; ewG: THREE.MeshStandardMaterial };
  neon: THREE.MeshStandardMaterial[];
  blink: THREE.MeshStandardMaterial;
  ads: THREE.MeshStandardMaterial[];
  emitters: { fire: THREE.Vector3[]; smoke: THREE.Vector3[]; steam: THREE.Vector3[]; chimney: THREE.Vector3[]; flies: THREE.Vector3[] };
  dispose: () => void;
}

export function buildCityDetails(root: THREE.Object3D, world: World, heights: number[], quality: "low" | "medium" | "high"): CityDetails {
  const I = new Instancer();
  const r = rng(9001);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const disposables: { dispose: () => void }[] = [];

  // geometries
  const box = new RoundedBoxGeometry(1, 1, 1, 1, .055).translate(0, .5, 0);
  const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12).translate(0, 0.5, 0);
  const cyl6 = new THREE.CylinderGeometry(0.5, 0.5, 1, 6).translate(0, 0.5, 0);
  const sphere = new THREE.SphereGeometry(0.5, 12, 8);
  // A real ridge tent with sagging canvas, poles and guy lines (was a 4-sided cone).
  const tent = tentArt();
  const disc = new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2);
  const plane = new THREE.PlaneGeometry(1, 1);
  disposables.push(box, cyl, cyl6, sphere, tent, disc, plane);

  // materials
  const std = (o: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial(o);
    disposables.push(m);
    return m;
  };
  const M = {
    base: std({ color: "#ffffff", roughness: 0.8 }),
    metal: std({ color: "#ffffff", roughness: 0.4, metalness: 0.7 }),
    concrete: std({ color: "#d6d8cf", roughness: 0.8 }),
    curb: std({ color: "#e9e6d8", roughness: 0.75 }),
    dark: std({ color: "#1f2328", roughness: 0.6, metalness: 0.4 }),
    hedge: std({ color: "#ffffff", roughness: 0.95 }),
    water: std({ color: "#1976b5", roughness: 0.04, metalness: 0.18, envMapIntensity: 1.6, emissive: "#0a3d5c", emissiveIntensity: 0.35 }),
    puddle: std({ color: "#121720", roughness: 0.02, metalness: 0.72, envMapIntensity: 1.85, transparent: true, opacity: 0.78 }),
    glass: std({ color: "#9cc8e8", roughness: 0.04, metalness: 0.28, envMapIntensity: 1.5, transparent: true, opacity: 0.38 }),
    bag: std({ color: "#2d403b", roughness: 0.52, metalness: 0.05 }),
    // Canvas cloth: rough and soft, tinted per instance; vertex colour shades poles and openings.
    tent: std({ color: "#ffffff", roughness: 0.96, vertexColors: true }),
    awning: std({ color: "#ffffff", roughness: 0.84 }),
    fireTop: std({ color: "#ff8c24", emissive: "#ff6200", emissiveIntensity: 4.5 }),
    solar: std({ color: "#17327a", roughness: 0.08, metalness: 0.86, envMapIntensity: 1.5 }),
  };
  // Tents share the old hedge material; only actual vegetation gets leaf detail.
  // Trimmed bushes and hedges reuse the leaf-cluster art as a dense surface
  // pattern (no alpha cut-out), so they read as leaves rather than green balls.
  const bushLeaves = createLeafClusterTexture(4, true);
  bushLeaves.wrapS = bushLeaves.wrapT = THREE.RepeatWrapping;
  bushLeaves.repeat.set(2.5, 2.5);
  bushLeaves.needsUpdate = true;
  disposables.push(bushLeaves);
  const vegetation = std({ color: new THREE.Color(1.75, 1.78, 1.62), map: bushLeaves, roughness: 0.95 });
  if (quality !== "low") foliageFinish(vegetation);
  const blink = std({ color: "#7f1d1d", emissive: "#ff0000", emissiveIntensity: 3 });
  const neonColors = ["#ff2bd6", "#22d3ee", "#a3e635", "#f97316", "#facc15", "#f43f5e"];
  const neon = neonColors.map((c) => std({ color: c, emissive: c, emissiveIntensity: 2.4 }));
  const tl = (c: string) => std({ color: "#111", emissive: c, emissiveIntensity: 0.1 });
  const traffic = { nsR: tl("#ff2020"), nsY: tl("#ffb020"), nsG: tl("#20ff60"), ewR: tl("#ff2020"), ewY: tl("#ffb020"), ewG: tl("#20ff60") };

  const adTex = ADS.map((a) =>
    canvasTex(256, 96, (g) => {
      g.fillStyle = a.bg;
      g.fillRect(0, 0, 256, 96);
      g.strokeStyle = a.fg;
      g.lineWidth = 6;
      g.strokeRect(6, 6, 244, 84);
      g.fillStyle = a.fg;
      g.textAlign = "center";
      g.font = "900 36px Impact, Arial Black, sans-serif";
      g.fillText(a.l1, 128, 46);
      g.font = "700 18px Arial, sans-serif";
      g.fillText(a.l2, 128, 76);
    }),
  );
  const ads = adTex.map((t) => {
    disposables.push(t);
    return std({ map: t, emissiveMap: t, emissive: "#ffffff", emissiveIntensity: 0.25, roughness: 0.5 });
  });
  const tagTex = TAGS.map((tag, i) =>
    canvasTex(256, 96, (g) => {
      g.clearRect(0, 0, 256, 96);
      const cols = ["#f43f5e", "#22d3ee", "#a3e635", "#facc15", "#ffffff", "#c084fc"];
      g.save();
      g.translate(128, 52);
      g.rotate((i % 3) * 0.05 - 0.05);
      g.font = "900 italic 46px 'Arial Black', Impact, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineWidth = 10;
      g.strokeStyle = "#111";
      g.strokeText(tag, 0, 0);
      g.fillStyle = cols[i % cols.length];
      g.fillText(tag, 0, 0);
      g.restore();
      g.fillStyle = cols[(i + 2) % cols.length];
      for (let k = 0; k < 5; k++) g.fillRect(30 + k * 45, 74 + (k % 2) * 4, 3, 10 + k * 3);
    }),
  );
  const tags = tagTex.map((t) => {
    disposables.push(t);
    return std({ map: t, transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  });

  const emitters = { fire: [] as THREE.Vector3[], smoke: [] as THREE.Vector3[], steam: [] as THREE.Vector3[], chimney: [] as THREE.Vector3[], flies: [] as THREE.Vector3[] };
  const PITCHED = new Set(["house", "mansion", "traphouse"]);

  // ---------- buildings: rooftops & facades ----------
  for (const spot of hidingSpots(world)) {
    if (spot.kind !== "bush") continue;
    I.add("hiding-bush", sphere, vegetation, spot.x, GROUND + 16, spot.y, 44, 36, 40, 0, "#327845");
    I.add("hiding-bush-top", sphere, vegetation, spot.x - 9, GROUND + 25, spot.y + 2, 27, 25, 27, 0, "#4b9250");
  }
  for (const b of world.buildings) {
    const h = heights[b.id];
    const top = GROUND + h;
    const cx = b.x + b.w / 2;
    const cz = b.y + b.h / 2;
    const front = b.doorSide === "bottom" ? b.y + b.h : b.y;
    const fdir = b.doorSide === "bottom" ? 1 : -1;
    const br = rng(b.id * 7 + 3);
    // Architectural edges frame the silhouette even at the far camera distance.
    const trim = PITCHED.has(b.kind) ? "#f2e4ce" : "#aabfc5";
    for (const x of [b.x + 1.4, b.x + b.w - 1.4]) {
      I.add("corner-trim", box, M.base, x, GROUND, front + fdir * .9, 2.8, h, 2.8, 0, trim);
    }
    I.add("foundation", box, M.base, cx, GROUND, front + fdir, b.w + 1, 4, 2, 0, "#6d8189");
    I.add("cornice", box, M.base, cx, top - 4, front + fdir * 1.5, b.w + 3, 4.5, 4, 0, trim);
    // Door casing, inset panels, brass hardware and a warm porch light.
    for (const x of [b.doorX - 10, b.doorX + 10]) I.add("door-frame", box, M.base, x, GROUND, front + fdir * 2.3, 2, 34, 2, 0, trim);
    I.add("door-frame", box, M.base, b.doorX, GROUND + 32, front + fdir * 2.3, 22, 2, 2, 0, trim);
    for (const y of [8, 21]) I.add("door-panel", box, M.base, b.doorX, GROUND + y, front + fdir * 3.1, 12, 8, .6, 0, "#694d3e");
    I.add("door-handle", sphere, M.metal, b.doorX + 5.5, GROUND + 15, front + fdir * 3.9, 1.8, 1.8, 1.8, 0, "#f0ce76", false);
    I.add("porch-light", box, M.dark, b.doorX + 15, GROUND + 25, front + fdir * 2, 3, 5, 3);
    I.add("porch-light-glass", box, neon[4], b.doorX + 15, GROUND + 26, front + fdir * 3.6, 2, 3, .6, 0, undefined, false);
    // Apartment and office entrances get a restrained threshold landing,
    // separate from the facade shader's window grid and commercial signage.
    if ((b.kind === "apartment" || b.kind === "office") && quality !== "low") {
      I.add("entry-landing", box, M.concrete, b.doorX, SIDEWALK + 1, front + fdir * 3.7, 28, 2, 7, 0, "#c6c4b8");
      I.add("entry-step", box, M.concrete, b.doorX, SIDEWALK + .4, front + fdir * 8.2, 28, .8, 3, 0, "#b8b6ab");
      if (quality === "high") {
        for (const side of [-1, 1]) {
          const railX = b.doorX + side * 16;
          for (const offset of [2, 6.5]) {
            I.add("entry-rail-post", box, M.metal, railX, SIDEWALK + 1, front + fdir * offset, 1.4, 12, 1.4, 0, "#77858a");
          }
          I.add("entry-handrail", box, M.metal, railX, SIDEWALK + 11, front + fdir * 4.25, 1.8, 2, 7.5, 0, "#89999a");
        }
      }
    }
    if (PITCHED.has(b.kind)) {
      for (const side of [-1, 1]) {
        const wx = cx + side * b.w * .27;
        const wy = GROUND + 29;
        I.add("window-frame", box, M.base, wx, wy - 10, front + fdir * 1.8, 21, 23, 1.5, 0, "#f2e4ce");
        I.add("window-blue", box, M.base, wx, wy - 8, front + fdir * 2.7, 17, 18, .6, 0, "#5b96ac", false);
        I.add("window-mullion", box, M.base, wx, wy - 8, front + fdir * 3.2, 1.2, 18, .6, 0, "#f4e8cf");
        I.add("window-mullion", box, M.base, wx, wy, front + fdir * 3.2, 17, 1.2, .6, 0, "#f4e8cf");
        I.add("window-sill", box, M.base, wx, wy - 11, front + fdir * 3, 24, 2.5, 5, 0, trim);
      }
    }

    if (!PITCHED.has(b.kind)) {
      const pc = new THREE.Color(b.color).multiplyScalar(0.75).getStyle();
      I.add("parapet", box, M.base, cx, top, b.y + 1.2, b.w, 3, 2.4, 0, pc);
      I.add("parapet", box, M.base, cx, top, b.y + b.h - 1.2, b.w, 3, 2.4, 0, pc);
      I.add("parapet", box, M.base, b.x + 1.2, top, cz, 2.4, 3, b.h, 0, pc);
      I.add("parapet", box, M.base, b.x + b.w - 1.2, top, cz, 2.4, 3, b.h, 0, pc);
      const acs = 1 + Math.floor(br() * (b.w > 150 ? 4 : 2));
      for (let i = 0; i < acs; i++) {
        const ax = b.x + 14 + br() * (b.w - 28);
        const az = b.y + 14 + br() * (b.h - 28);
        I.add("ac", box, M.metal, ax, top, az, 12, 7, 10, 0, "#a8acb3");
        I.add("acfan", cyl, M.dark, ax, top + 7, az, 7, 0.6, 7);
        if (quality !== "low") for (let fin = 0; fin < 4; fin++)
          I.add("ac-vent", box, M.dark, ax - 4 + fin * 2.5, top + 1, az + 5.2, .6, 4, .5, 0, "#536c77", false);
      }
      if (b.kind === "apartment" && br() < 0.5) {
        const wx = b.x + b.w * 0.7;
        const wz = b.y + b.h * 0.35;
        for (const [ox, oz] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) I.add("wtleg", box, M.base, wx + ox, top, wz + oz, 1.4, 14, 1.4, 0, "#5b3a1e");
        I.add("wtank", cyl, M.base, wx, top + 14, wz, 20, 18, 20, 0, "#7a4b2a");
        I.add("wroof", tent, M.base, wx, top + 32, wz, 22, 8, 22, 0, "#3f2a1a");
      }
      if (b.kind === "office") {
        I.add("antenna", cyl6, M.metal, cx + b.w * 0.25, top, cz - b.h * 0.25, 1.4, 50, 1.4, 0, "#cbd5e1");
        I.add("blink", sphere, blink, cx + b.w * 0.25, top + 51, cz - b.h * 0.25, 3, 3, 3, 0, undefined, false);
        if (h > 230) {
          I.add("helipad", cyl, M.base, cx - b.w * 0.1, top, cz + b.h * 0.1, 70, 1, 70, 0, "#334155");
          I.add("heliH", box, M.base, cx - b.w * 0.1 - 9, top + 1, cz + b.h * 0.1, 4, 0.3, 26, 0, "#fde047", false);
          I.add("heliH", box, M.base, cx - b.w * 0.1 + 9, top + 1, cz + b.h * 0.1, 4, 0.3, 26, 0, "#fde047", false);
          I.add("heliH", box, M.base, cx - b.w * 0.1, top + 1, cz + b.h * 0.1, 18, 0.3, 4, 0, "#fde047", false);
        }
      }
      if ((b.kind === "store" || b.kind === "gunshop" || b.kind === "mechanic" || b.kind === "apartment" || b.kind === "pawn") && br() < 0.28) {
        const k = Math.floor(br() * ads.length);
        const by0 = top + 3;
        I.add("bbpost", box, M.metal, cx - 22, by0, cz, 2, 18, 2, 0, "#52525b");
        I.add("bbpost", box, M.metal, cx + 22, by0, cz, 2, 18, 2, 0, "#52525b");
        I.add(`ad${k}`, plane, ads[k], cx, by0 + 30, cz + fdir * 1.2, 72, 27, 1, fdir > 0 ? 0 : Math.PI, undefined, true);
        I.add("bbback", box, M.dark, cx, by0 + 16.5, cz - fdir * 0.5, 74, 29, 1.6);
      }
      if (b.kind === "warehouse" && br() < 0.4) {
        const sx = b.x + 20 + br() * (b.w - 40);
        const sz = b.y + 20 + br() * (b.h - 40);
        I.add("stack", cyl, M.base, sx, top, sz, 12, 60, 12, 0, "#7f1d1d");
        I.add("stackband", cyl, M.base, sx, top + 46, sz, 12.6, 5, 12.6, 0, "#e5e7eb");
        emitters.smoke.push(new THREE.Vector3(sx, top + 62, sz));
      }
    } else {
      // chimney + porch + garage + driveway
      const chx = b.x + b.w * (br() < 0.5 ? 0.25 : 0.75);
      const chz = b.y + b.h * 0.4;
      I.add("chimney", box, M.base, chx, top, chz, 8, 22, 8, 0, b.kind === "traphouse" ? "#57534e" : "#9a3412");
      if (b.kind !== "traphouse") emitters.chimney.push(new THREE.Vector3(chx, top + 24, chz));
      if (b.kind === "house" && br() < 0.35) {
        const roofH = Math.min(b.w, b.h) * 0.42;
        I.add("solar", box, M.solar, cx, top + roofH * 0.35, cz + fdir * b.h * 0.18, b.w * 0.45, 1, b.h * 0.22, 0, undefined, false, fdir * 0.6);
      }
      I.add("porch", box, M.concrete, b.doorX, GROUND, front + fdir * 5, 22, 2.2, 10);
      if (b.kind !== "traphouse") {
        const gx = b.x + b.w * 0.78;
        I.add("garage", box, M.base, gx, GROUND, front + fdir * 0.4, b.w * 0.32, 18, 1.2, 0, "#e7e5e4");
        // driveway to sidewalk
        const ring = blockRing(b.bx, b.by);
        const edge = b.doorSide === "bottom" ? ring.y + ring.s - TILE : ring.y + TILE;
        const len = Math.abs(edge - front);
        if (len > 4) I.add("driveway", box, M.concrete, gx, GROUND - 0.1, (edge + front) / 2, b.w * 0.3, 0.45, len, 0, undefined, false);
        // mailbox
        I.add("mailpost", box, M.base, b.doorX - 16, GROUND, edge - fdir * 4, 1.4, 11, 1.4, 0, "#44403c");
        I.add("mailbox", box, M.metal, b.doorX - 16, GROUND + 11, edge - fdir * 4, 4, 4, 7, 0, br() < 0.5 ? "#1e3a8a" : "#3f3f46");
        // bushes
        for (let i = 0; i < 3; i++) {
          I.add("bush", sphere, vegetation, b.x + 8 + br() * (b.w - 16), GROUND + 4, front + fdir * (6 + br() * 4), 10 + br() * 6, 8 + br() * 4, 10 + br() * 6, 0, br() < 0.3 ? "#be185d" : "#2f6b2f");
        }
      } else {
        // boarded windows
        for (let i = 0; i < 2; i++) I.add("board", box, M.base, b.x + b.w * (0.25 + i * 0.5), GROUND + 12, front + fdir * 0.6, 14, 10, 0.8, 0, "#8b6b45");
      }
    }

    if (b.kind === "store" || b.kind === "pawn" || b.kind === "gunshop" || b.kind === "mechanic") {
      const n = b.kind === "pawn" || b.kind === "gunshop" || b.kind === "mechanic" ? 3 : Math.floor(br() * neon.length);
      I.add(`neon${n}`, box, neon[n], b.x + b.w / 2, GROUND + 32, front + fdir * 1.5, Math.min(60, b.w * 0.5), 6, 1.5, 0, undefined, false);
      I.add("shopglass", box, M.glass, b.x + b.w / 2, GROUND + 4, front + fdir * 0.4, b.w * 0.6, 16, 0.6, 0, undefined, false);
      // A fabric shop canopy and framed display panes add a legible street-level
      // silhouette without adding meshes outside the shared instancing batches.
      // Dress the canopy already supplied by Renderer3D, above the 32-unit
      // doorway, rather than creating a second canopy across players' heads.
      const awningW = b.w * 0.8;
      const awningZ = front + fdir * 7;
      I.add("shop-awning-valance", box, M.awning, cx, GROUND + 33, front + fdir * 13.5, awningW, 4, 1.3, 0, b.kind === "pawn" ? "#f0d89c" : b.kind === "gunshop" ? "#fecaca" : b.kind === "mechanic" ? "#a5f3fc" : "#527c82");
      if (quality !== "low") {
        const stripeCount = Math.max(3, Math.floor(awningW / 15));
        for (let stripe = 0; stripe < stripeCount; stripe++) {
          const stripeX = cx - awningW / 2 + (stripe + 0.5) * awningW / stripeCount;
          if (stripe % 2 === 0)
            I.add("awning-stripe", box, M.awning, stripeX, GROUND + 38.05, awningZ, awningW / stripeCount * 0.52, 0.12, 13.8, 0, "#f2e5c9", false);
        }
      }
      for (const side of [-1, 1]) {
        I.add("shop-mullion", box, M.base, cx + side * b.w * 0.15, GROUND + 4, front + fdir * 0.82, 1.2, 15, 0.7, 0, "#d8d2be", false);
      }
    }
    if ((b.district === "skidrow" || b.district === "industrial" || b.district === "eastside") && br() < 0.5) {
      const k = Math.floor(br() * tags.length);
      const side = br() < 0.5;
      if (side) {
        const sx = br() < 0.5 ? b.x - 0.3 : b.x + b.w + 0.3;
        I.add(`tag${k}`, plane, tags[k], sx, GROUND + 12, cz, Math.min(60, b.h * 0.7), 22, 1, sx < cx ? -Math.PI / 2 : Math.PI / 2, undefined, false);
      } else {
        const off = b.w * (br() < 0.5 ? 0.25 : 0.75);
        I.add(`tag${k}`, plane, tags[k], b.x + off, GROUND + 14, front + fdir * 0.4, Math.min(56, b.w * 0.4), 20, 1, fdir > 0 ? 0 : Math.PI, undefined, false);
      }
    }
  }

  // ---------- blocks: sidewalk furniture & district dressing ----------
  for (let by = 0; by < NB; by++)
    for (let bx = 0; bx < NB; bx++) {
      const d = districtOfBlock(bx, by);
      const kind = DISTRICTS[d].kind;
      const ring = blockRing(bx, by);
      const s = ring.s;
      const list = world.blockIndex.get(`${bx},${by}`) ?? [];
      const free = (x: number, z: number, pad: number) => !list.some((b) => x > b.x - pad && x < b.x + b.w + pad && z > b.y - pad && z < b.y + b.h + pad);
      const lawnPt = () => ({ x: ring.x + TILE + 8 + r() * (s - TILE * 2 - 16), z: ring.y + TILE + 8 + r() * (s - TILE * 2 - 16) });

      // curb stones
      I.add("curb", box, M.curb, ring.x + s / 2, 0, ring.y + 1.2, s, SIDEWALK + 0.7, 2.4, 0, undefined, false);
      I.add("curb", box, M.curb, ring.x + s / 2, 0, ring.y + s - 1.2, s, SIDEWALK + 0.7, 2.4, 0, undefined, false);
      I.add("curb", box, M.curb, ring.x + 1.2, 0, ring.y + s / 2, 2.4, SIDEWALK + 0.7, s, 0, undefined, false);
      I.add("curb", box, M.curb, ring.x + s - 1.2, 0, ring.y + s / 2, 2.4, SIDEWALK + 0.7, s, 0, undefined, false);

      // hydrant
      const hx = ring.x + 40 + r() * (s - 80);
      I.add("hydrant", cyl, M.metal, hx, SIDEWALK, ring.y + s - 6, 4.5, 9, 4.5, 0, "#dc2626");
      I.add("hydcap", sphere, M.metal, hx, SIDEWALK + 9, ring.y + s - 6, 4.5, 3, 4.5, 0, "#dc2626");
      for (const side of [-1, 1]) I.add("hydrant-valve", sphere, M.metal, hx + side * 2.4, SIDEWALK + 6, ring.y + s - 6, 3, 3, 3, 0, "#ef7258");
      I.add("hydrant-collar", cyl, M.metal, hx, SIDEWALK + 2, ring.y + s - 6, 5.8, 1, 5.8, 0, "#f8cb73");

      // traffic light at the block's NW corner (SE corner of intersection)
      const tx = ring.x + 4;
      const tz = ring.y + 4;
      I.add("tlpole", cyl6, M.metal, tx, SIDEWALK, tz, 1.8, 46, 1.8, 0, "#2b2f36");
      I.add("tlhouse", box, M.dark, tx, SIDEWALK + 34, tz - 3, 4, 12, 3);
      I.add("tlhouse", box, M.dark, tx - 3, SIDEWALK + 34, tz, 3, 12, 4);
      I.add("tl_nsR", sphere, traffic.nsR, tx, SIDEWALK + 43.5, tz - 4.7, 2.4, 2.4, 1.2, 0, undefined, false);
      I.add("tl_nsY", sphere, traffic.nsY, tx, SIDEWALK + 40, tz - 4.7, 2.4, 2.4, 1.2, 0, undefined, false);
      I.add("tl_nsG", sphere, traffic.nsG, tx, SIDEWALK + 36.5, tz - 4.7, 2.4, 2.4, 1.2, 0, undefined, false);
      I.add("tl_ewR", sphere, traffic.ewR, tx - 4.7, SIDEWALK + 43.5, tz, 1.2, 2.4, 2.4, 0, undefined, false);
      I.add("tl_ewY", sphere, traffic.ewY, tx - 4.7, SIDEWALK + 40, tz, 1.2, 2.4, 2.4, 0, undefined, false);
      I.add("tl_ewG", sphere, traffic.ewG, tx - 4.7, SIDEWALK + 36.5, tz, 1.2, 2.4, 2.4, 0, undefined, false);

      // manholes + steam on the adjacent road
      if (r() < 0.6) {
        const mx = bx * BLOCK_PX + 90 + r() * 200;
        const mz = by * BLOCK_PX + (r() < 0.5 ? 16 : 48);
        I.add("manhole", cyl, M.metal, mx, 0, mz, 14, 0.4, 14, 0, "#3f3f46", false);
        if (r() < 0.35) emitters.steam.push(new THREE.Vector3(mx, 1, mz));
      }
      // puddles
      for (let i = 0; i < (kind === "slum" || kind === "industrial" ? 3 : 1); i++) {
        if (r() < 0.6) {
          const px = bx * BLOCK_PX + r() * BLOCK_PX;
          const pz = by * BLOCK_PX + r() * 60;
          I.add("puddle", disc, M.puddle, px, 0.25, pz, 18 + r() * 26, 1, 10 + r() * 14, r() * Math.PI, undefined, false);
        }
      }

      if (kind === "city") {
        for (let i = 0; i < 2; i++) {
          const z = ring.y + (i ? s - 20 : 20);
          const x = ring.x + 60 + r() * (s - 120);
          const ry = i ? Math.PI : 0;
          I.add("bench", box, M.base, x, SIDEWALK + 4, z, 22, 1.6, 6, ry, "#7c4a24");
          I.add("bench", box, M.base, x, SIDEWALK + 5.6, z + (i ? 2.6 : -2.6), 22, 5, 1.2, ry, "#7c4a24");
          I.add("benchleg", box, M.dark, x - 9, SIDEWALK, z, 1.4, 4, 5);
          I.add("benchleg", box, M.dark, x + 9, SIDEWALK, z, 1.4, 4, 5);
        }
        for (let i = 0; i < 4; i++) {
          const along = 30 + i * ((s - 60) / 3);
          const side = i % 2;
          const x = side ? ring.x + along : ring.x + s - 22;
          const z = side ? ring.y + 22 : ring.y + along;
          I.add("planter", box, M.concrete, x, SIDEWALK, z, 12, 5, 12);
          I.add("ptrunk", cyl6, M.base, x, SIDEWALK + 5, z, 1.6, 12, 1.6, 0, "#5b3a1e");
          I.add("pcrown", sphere, vegetation, x, SIDEWALK + 22, z, 18, 16, 18, 0, "#3f7d3a");
          if (quality !== "low") {
            I.add("pcrown-lobe", sphere, vegetation, x - 7, SIDEWALK + 21, z + 2, 11, 10, 11, 0, "#568b47", false);
            I.add("pcrown-lobe", sphere, vegetation, x + 7, SIDEWALK + 24, z - 1, 10, 11, 10, 0, "#315f39", false);
          }
        }
        if ((bx + by) % 3 === 0) {
          const x = ring.x + s * 0.5;
          const z = ring.y + s - 14;
          I.add("busroof", box, M.glass, x, SIDEWALK + 24, z, 36, 1.5, 14, 0, undefined, false);
          I.add("buspost", box, M.metal, x - 17, SIDEWALK, z, 1.5, 24, 1.5, 0, "#94a3b8");
          I.add("buspost", box, M.metal, x + 17, SIDEWALK, z, 1.5, 24, 1.5, 0, "#94a3b8");
          const k = (bx * 3 + by) % ads.length;
          I.add(`adb${k}`, plane, ads[k], x, SIDEWALK + 12, z - 6.8, 30, 14, 1, 0, undefined, true);
        }
        if (r() < 0.6) {
          const x = ring.x + 20 + r() * (s - 40);
          I.add("newsbox", box, M.metal, x, SIDEWALK, ring.y + 6, 5, 9, 5, 0, pick(["#1d4ed8", "#dc2626", "#16a34a"]));
        }
      }

      if (kind === "slum") {
        for (let i = 0; i < 4; i++) {
          const p = r() < 0.5 ? lawnPt() : { x: ring.x + 20 + r() * (s - 40), z: ring.y + (r() < 0.5 ? 18 : s - 18) };
          if (!free(p.x, p.z, 10)) continue;
          I.add("tent", tent, M.tent, p.x, SIDEWALK, p.z, 34, 19, 30, r() * Math.PI, pick(["#2f5d8a", "#3f7a45", "#b5651d", "#5b6670", "#8a6d2f"]));
        }
        for (let i = 0; i < 3; i++) {
          const p = lawnPt();
          if (!free(p.x, p.z, 6)) continue;
          for (let k = 0; k < 4; k++) I.add("trashbag", sphere, M.bag, p.x + (r() - 0.5) * 16, GROUND + 3, p.z + (r() - 0.5) * 16, 9, 7, 8, r() * 3);
          emitters.flies.push(new THREE.Vector3(p.x, GROUND + 8, p.z));
        }
        if (r() < 0.7) {
          const p = lawnPt();
          if (free(p.x, p.z, 10)) {
            I.add("barrel", cyl, M.metal, p.x, GROUND, p.z, 9, 13, 9, 0, "#7c2d12");
            I.add("fireTop", disc, M.fireTop, p.x, GROUND + 13.2, p.z, 8, 1, 8, 0, undefined, false);
            emitters.fire.push(new THREE.Vector3(p.x, GROUND + 14, p.z));
          }
        }
        if (r() < 0.6) {
          const p = lawnPt();
          if (free(p.x, p.z, 12)) {
            I.add("mattress", box, M.base, p.x, GROUND, p.z, 30, 3, 18, r() * Math.PI, "#d6c9a8");
          }
        }
        if (r() < 0.6) {
          const x = ring.x + 30 + r() * (s - 60);
          const z = ring.y + 14;
          I.add("cart", box, M.metal, x, SIDEWALK + 3, z, 12, 9, 8, r(), "#b8c0cc");
          I.add("cartbase", box, M.dark, x, SIDEWALK, z, 10, 3, 7, 0);
        }
      }

      if (kind === "industrial") {
        for (let i = 0; i < 3; i++) {
          const p = lawnPt();
          if (!free(p.x, p.z, 26)) continue;
          const rot = r() < 0.5 ? 0 : Math.PI / 2;
          I.add("container", box, M.metal, p.x, GROUND, p.z, 58, 24, 24, rot, pick(["#b91c1c", "#1d4ed8", "#15803d", "#ca8a04", "#9a3412", "#0f766e"]));
          if (r() < 0.4) I.add("container", box, M.metal, p.x, GROUND + 24, p.z, 58, 24, 24, rot, pick(["#b91c1c", "#1d4ed8", "#ca8a04"]));
        }
        for (let i = 0; i < 4; i++) {
          const p = lawnPt();
          if (!free(p.x, p.z, 6)) continue;
          I.add("drum", cyl, M.metal, p.x, GROUND, p.z, 7, 11, 7, 0, pick(["#1e40af", "#b91c1c", "#3f6212"]));
          I.add("pallet", box, M.base, p.x + 12, GROUND, p.z + 4, 14, 2.5, 14, r(), "#a16207");
        }
        // fence along block edge
        I.add("fence", box, M.glass, ring.x + s / 2, GROUND, ring.y + TILE + 2, s - TILE * 2, 22, 0.6, 0, undefined, false);
        for (let k = 0; k <= 6; k++) I.add("fpost", cyl6, M.metal, ring.x + TILE + (k * (s - TILE * 2)) / 6, GROUND, ring.y + TILE + 2, 1.4, 24, 1.4, 0, "#71717a");
      }

      if (kind === "suburb" || kind === "rich") {
        const tall = kind === "rich";
        const inset = TILE + 4;
        const hc = tall ? "#1f5c2a" : "#2e7a35";
        const hh = tall ? 16 : 9;
        const segs = 6;
        for (const side of [0, 1, 2, 3]) {
          for (let k = 0; k < segs; k++) {
            if (r() < 0.3) continue;
            const t0 = inset + ((s - inset * 2) * k) / segs + 8;
            const len = (s - inset * 2) / segs - 16;
            const c = t0 + len / 2;
            const x = side === 0 || side === 1 ? ring.x + c : side === 2 ? ring.x + inset : ring.x + s - inset;
            const z = side === 0 ? ring.y + inset : side === 1 ? ring.y + s - inset : ring.y + c;
            if (!free(x, z, 4)) continue;
            const horiz = side < 2;
            if (quality === "low") {
              I.add("hedge", box, vegetation, x, GROUND, z, horiz ? len : 6, hh, horiz ? 6 : len, 0, hc);
            } else {
              const lobes = Math.max(2, Math.ceil(len / 12));
              for (let lobe = 0; lobe < lobes; lobe++) {
                const offset = -len / 2 + (lobe + 0.5) * len / lobes;
                I.add("hedge-lobes", sphere, vegetation, x + (horiz ? offset : 0), GROUND + hh / 2,
                  z + (horiz ? 0 : offset), horiz ? len / lobes * 1.2 : 6,
                  hh, horiz ? 6 : len / lobes * 1.2, 0, hc);
              }
            }
          }
        }
        if (tall) {
          const p = { x: ring.x + s / 2, z: ring.y + s - TILE - 22 };
          if (free(p.x, p.z, 16)) {
            I.add("fountain", cyl, M.concrete, p.x, GROUND, p.z, 34, 5, 34);
            I.add("fwater", disc, M.water, p.x, GROUND + 5.2, p.z, 30, 1, 30, 0, undefined, false);
            I.add("fcol", cyl, M.concrete, p.x, GROUND + 5, p.z, 5, 12, 5);
          }
          const q = lawnPt();
          if (free(q.x, q.z, 30)) {
            I.add("pooledge", box, M.concrete, q.x, GROUND, q.z, 52, 1.2, 32);
            I.add("pool", box, M.water, q.x, GROUND + 0.2, q.z, 46, 1.2, 26, 0, undefined, false);
          }
        } else if (r() < 0.4) {
          const p = lawnPt();
          if (free(p.x, p.z, 14)) {
            // trampoline
            I.add("tramp", cyl, M.dark, p.x, GROUND + 5, p.z, 26, 1, 26);
            I.add("trampleg", cyl6, M.metal, p.x, GROUND, p.z, 24, 5, 24, 0, "#9ca3af");
          }
        }
      }
    }

  // dumpster flies & trash bags around dumpsters
  for (const t of world.trash) {
    const dump = t.kind === "dumpster";
    const rot = dump && t.id % 2 === 0 ? Math.PI / 2 : 0;
    const local = (x: number, z: number) => ({
      x: t.x + x * Math.cos(rot) + z * Math.sin(rot),
      z: t.y - x * Math.sin(rot) + z * Math.cos(rot),
    });
    const scale = dump ? 1 : SMALL_CAN_SCALE;
    I.add("bin-lid", box, M.dark, t.x, SIDEWALK + (dump ? 17 : 15 * scale), t.y, (dump ? 30 : 14) * scale, 2 * scale, (dump ? 19 : 14) * scale, rot, "#29473f");
    if (dump) {
      for (const x of [-11, 11]) {
        const p = local(x, 8.8);
        I.add("bin-rib", box, M.metal, p.x, SIDEWALK + 2, p.z, 1, 13, 1, rot, "#78ab87", false);
      }
      const p = local(0, 9);
      I.add("bin-label", box, M.base, p.x, SIDEWALK + 8, p.z, 8, 4, .6, rot, "#ead69b", false);
    }
    if (t.kind !== "dumpster") continue;
    I.add("trashbag", sphere, M.bag, t.x + 18, SIDEWALK + 3, t.y + 4, 9, 7, 8, t.id);
    emitters.flies.push(new THREE.Vector3(t.x, SIDEWALK + 22, t.y));
  }

  const group = new THREE.Group();
  I.build(group, quality !== "low");
  root.add(group);

  return {
    traffic,
    neon,
    blink,
    ads,
    emitters,
    dispose: () => {
      for (const d of disposables) d.dispose();
      root.remove(group);
    },
  };
}

/** Adds photorealistic world-space concrete slab / grass turf with analytical normal bump. */
export function patternMaterial(mat: THREE.MeshStandardMaterial, kind: "sidewalk" | "lawn") {
  mat.customProgramCacheKey = () => `ground-pattern-${kind}-v3`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPW;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
vec4 pw = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
pw = instanceMatrix * pw;
#endif
vPW = (modelMatrix * pw).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vPW;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`,
      )
      .replace(
        "#include <color_fragment>",
        kind === "sidewalk"
          ? `#include <color_fragment>
vec2 tileCoord = vPW.xz / 20.0;
vec2 g = fract(tileCoord);
vec2 fw = max(fwidth(tileCoord) * 1.15, vec2(0.008));
vec2 seamMask = smoothstep(0.036 - fw, 0.036 + fw, g) * (1.0 - smoothstep(0.964 - fw, 0.964 + fw, g));
float joint = 1.0 - seamMask.x * seamMask.y;
float slabId = h21(floor(tileCoord));
float slabTint = (slabId - 0.5) * 0.11;
float grainCoarse = vnoise(vPW.xz * 0.22);
float grainFine = vnoise(vPW.xz * 1.45);
float fineFade = 1.0 - smoothstep(0.35, 1.8, length(fwidth(vPW.xz)));
float weather = vnoise(vPW.xz * 0.028);
// Subtle curb-edge wear and weathered concrete warmth/coolness variation
float curbEdge = smoothstep(0.5, 2.0, vPW.y);
vec3 concTint = mix(vec3(0.95, 0.94, 0.91), vec3(1.03, 1.01, 0.97), slabId);
float crack = 1.0 - smoothstep(0.0, 0.045, abs(vnoise(vPW.xz * 0.14 + slabId * 9.0) - 0.5));
crack *= step(0.76, slabId) * fineFade;
float groundHeight = (1.0 - joint) * 0.72 + grainFine * 0.18 * fineFade + grainCoarse * 0.10 - crack * 0.45;
diffuseColor.rgb *= concTint * (1.0 - joint * 0.34 - crack * 0.26)
  * (0.86 + slabTint + (grainCoarse - 0.5) * 0.14 + (grainFine - 0.5) * 0.09 * fineFade + weather * 0.12)
  * mix(0.76, 1.0, curbEdge);`
          : `#include <color_fragment>
float nMacro = vnoise(vPW.xz * 0.032);
float nMid = vnoise(vPW.xz * 0.18);
float nFine = vnoise(vPW.xz * 0.72);
float bladeFade = 1.0 - smoothstep(0.25, 1.15, length(fwidth(vPW.xz)));
float stripe = smoothstep(0.45, 0.55, fract(vPW.x / 28.0)) * 0.04;
// Natural earth/turf palette instead of flat toy-block green
float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = mix(vec3(luma), diffuseColor.rgb, 0.78);
float dryPatch = smoothstep(0.62, 0.86, nMacro) * (0.6 + 0.4 * nMid);
vec3 dryEarth = vec3(0.38, 0.35, 0.23);
vec3 lushDeep = diffuseColor.rgb * vec3(0.80, 0.93, 0.76);
diffuseColor.rgb = mix(lushDeep, diffuseColor.rgb * vec3(1.04, 1.02, 0.87), nMid);
diffuseColor.rgb = mix(diffuseColor.rgb, dryEarth, dryPatch * 0.34);
float turfShade = 0.70 + nMacro * 0.26 + nMid * 0.18 + (nFine - 0.5) * 0.16 * bladeFade + stripe;
diffuseColor.rgb *= turfShade;
float groundHeight = nMacro * 0.45 + nMid * 0.40 + nFine * 0.15 * bladeFade;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        kind === "sidewalk"
          ? `#include <roughnessmap_fragment>
roughnessFactor = clamp(0.76 + grainCoarse * 0.20 + joint * 0.12 - smoothstep(0.72, 0.92, weather) * 0.16, 0.46, 0.98);`
          : `#include <roughnessmap_fragment>
roughnessFactor = clamp(0.86 + nMid * 0.12, 0.80, 0.98);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
{
  float nf = 1.0 - smoothstep(0.25, 1.35, length(fwidth(vPW.xz)));
  if (nf > 0.01) {
    vec3 dpdx = dFdx(vViewPosition);
    vec3 dpdy = dFdy(vViewPosition);
    vec3 r1 = cross(dpdy, normal);
    vec3 r2 = cross(normal, dpdx);
    float det = dot(dpdx, r1);
    if (abs(det) > 1e-6) {
      vec3 surfGrad = sign(det) * (dFdx(groundHeight) * r1 + dFdy(groundHeight) * r2);
      normal = normalize(abs(det) * normal - surfGrad * ${kind === "sidewalk" ? "0.48" : "0.35"} * nf);
    }
  }
}`,
      );
  };
  return mat;
}
