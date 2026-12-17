import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CAR_MODELS, type CarModelId } from "./vehicles";
import {
  cleanPlate,
  defaultVehicleCustom,
  isCustomized,
  vehicleCustomKey,
  type PaintFinish,
  type VehicleCustomization,
} from "./vehicle-custom";

/** Material slots used by car body geometry groups. */
const S = {
  paint: 0,
  glass: 1,
  chrome: 2,
  trim: 3,
  head: 4,
  tail: 5,
  panel: 6,
  sirenR: 7,
  sirenB: 8,
  interior: 9,
  sign: 10,
  plate: 11,
} as const;
const NSLOTS = 12;

export interface CarRig3D {
  root: THREE.Group;
  body: THREE.Mesh;
  tilt: THREE.Group;
  mods: THREE.Group | null;
  underglow: THREE.Mesh | null;
  wheels: THREE.Object3D[];
  slotIds: number[];
  mats: THREE.Material[];
  paint: THREE.Material;
  model: CarModelId;
  color: string;
  custom: VehicleCustomization | null;
  customKey: string;
  spin: number;
  lx: number;
  lz: number;
  lean: number;
  pitch: number;
  lastSpeed: number;
  state: string;
  wheelR: number;
}

interface Built {
  geo: THREE.BufferGeometry;
  slotIds: number[];
  wheel: THREE.BufferGeometry;
  wheelPos: [number, number, number][];
  wheelR: number;
}

const CAR_PROFILE: Record<Exclude<CarModelId, "bicycle">, { h1: number; cl: number; cabL: number; cabX: number; cabH: number; wr: number }> = {
  sedan: { h1: 8, cl: 3.6, cabL: 0.5, cabX: -1.5, cabH: 7.5, wr: 4.6 },
  taxi: { h1: 8, cl: 3.6, cabL: 0.5, cabX: -1.5, cabH: 7.5, wr: 4.6 },
  police: { h1: 8.2, cl: 3.8, cabL: 0.5, cabX: -1.5, cabH: 7.5, wr: 4.8 },
  beater: { h1: 7.6, cl: 3, cabL: 0.5, cabX: -1, cabH: 7.2, wr: 4.4 },
  hatch: { h1: 8, cl: 3.4, cabL: 0.56, cabX: -3.2, cabH: 8, wr: 4.4 },
  sports: { h1: 6, cl: 2.4, cabL: 0.4, cabX: -2.5, cabH: 5.4, wr: 4.5 },
  muscle: { h1: 7.8, cl: 3.2, cabL: 0.4, cabX: -3.5, cabH: 6.2, wr: 4.9 },
  suv: { h1: 10, cl: 5.2, cabL: 0.64, cabX: -3, cabH: 9, wr: 5.6 },
  pickup: { h1: 9.4, cl: 5, cabL: 0.3, cabX: 3.5, cabH: 8.6, wr: 5.6 },
  van: { h1: 10, cl: 4.4, cabL: 0.84, cabX: -2.5, cabH: 11, wr: 5 },
};

export class CarFactory {
  private built = new Map<CarModelId, Built>();
  private paints = new Map<string, THREE.Material>();
  private plates = new Map<string, THREE.Material>();
  private plateTextures: THREE.Texture[] = [];
  private rimMats = new Map<string, THREE.Material>();
  private glowMats = new Map<string, THREE.MeshBasicMaterial>();
  private quality: "low" | "medium" | "high" | "ultra";
  shared: Record<string, THREE.Material>;
  private shadowTex: THREE.Texture;
  private glowTex: THREE.Texture;
  private plateTex: THREE.Texture;
  private shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

  constructor(quality: "low" | "medium" | "high" | "ultra", sirenR: THREE.Material, sirenB: THREE.Material, headlight: THREE.MeshStandardMaterial) {
    this.quality = quality;
    this.plateTex = this.makePlateTexture("7CURB9");
    this.plateTextures.push(this.plateTex);

    this.shared = {
      glass: new THREE.MeshPhysicalMaterial({ color: "#0e1d24", metalness: 0.18, roughness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.95 }),
      chrome: new THREE.MeshStandardMaterial({ color: "#dce4e8", metalness: 0.96, roughness: 0.12, envMapIntensity: 1.75 }),
      trim: new THREE.MeshStandardMaterial({ color: "#191d21", roughness: 0.56, metalness: 0.16 }),
      head: headlight,
      tailOff: new THREE.MeshStandardMaterial({ color: "#7f1414", emissive: "#ff1a1a", emissiveIntensity: 0.65, roughness: 0.2 }),
      tailOn: new THREE.MeshStandardMaterial({ color: "#f43f5e", emissive: "#ff2020", emissiveIntensity: 5.0, roughness: 0.18 }),
      hazard: new THREE.MeshStandardMaterial({ color: "#fb923c", emissive: "#ff8a00", emissiveIntensity: 5.5 }),
      white: new THREE.MeshStandardMaterial({ color: "#eceff2", metalness: 0.42, roughness: 0.22, envMapIntensity: 1.3 }),
      primer: new THREE.MeshStandardMaterial({ color: "#6e7278", roughness: 0.9 }),
      sirenR,
      sirenB,
      interior: new THREE.MeshStandardMaterial({ color: "#161514", roughness: 0.94 }),
      sign: new THREE.MeshStandardMaterial({ color: "#fde047", emissive: "#facc15", emissiveIntensity: 2.0 }),
      plate: new THREE.MeshStandardMaterial({ map: this.plateTex, roughness: 0.38, metalness: 0.15 }),
      glassSmoke: new THREE.MeshPhysicalMaterial({ color: "#070d12", metalness: 0.25, roughness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 2.0 }),
      glassLimo: new THREE.MeshPhysicalMaterial({ color: "#020305", metalness: 0.42, roughness: 0.02, clearcoat: 1.0, clearcoatRoughness: 0.02, envMapIntensity: 2.25 }),
      glassGold: new THREE.MeshPhysicalMaterial({ color: "#926c15", metalness: 0.85, roughness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 2.15 }),
      rimGold: new THREE.MeshStandardMaterial({ color: "#facc15", metalness: 0.96, roughness: 0.14, envMapIntensity: 1.9 }),
      rimBlack: new THREE.MeshStandardMaterial({ color: "#141619", metalness: 0.45, roughness: 0.34, envMapIntensity: 1.1 }),
      rimChrome: new THREE.MeshStandardMaterial({ color: "#f8fafc", metalness: 1.0, roughness: 0.05, envMapIntensity: 2.3 }),
      carbon: new THREE.MeshStandardMaterial({ color: "#181b20", metalness: 0.35, roughness: 0.32 }),
      bullbar: new THREE.MeshStandardMaterial({ color: "#272b30", metalness: 0.84, roughness: 0.24, envMapIntensity: 1.5 }),
      tire: new THREE.MeshStandardMaterial({ color: "#121417", roughness: 0.86 }),
      charred: new THREE.MeshStandardMaterial({ color: "#171412", roughness: 0.96, metalness: 0.12 }),
    };
    // Deep, soft rounded-chassis contact shadow so vehicles sit convincingly on asphalt.
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, 128, 128);
    for (let i = 0; i < 18; i++) {
      const t = i / 17;
      const pad = 8 + t * 24;
      const rad = 28 - t * 10;
      const alpha = (1 - t) * 0.068;
      g.fillStyle = `rgba(3,5,10,${alpha.toFixed(3)})`;
      g.beginPath();
      g.roundRect(pad, pad, 128 - pad * 2, 128 - pad * 2, rad);
      g.fill();
    }
    this.shadowTex = new THREE.CanvasTexture(c);

    // Soft additive underbody neon glow map
    const gc = document.createElement("canvas");
    gc.width = gc.height = 128;
    const gg = gc.getContext("2d")!;
    const grad = gg.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, "rgba(255,255,255,0.92)");
    grad.addColorStop(0.55, "rgba(255,255,255,0.42)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    gg.fillStyle = grad;
    gg.fillRect(0, 0, 128, 128);
    this.glowTex = new THREE.CanvasTexture(gc);
  }

  private makePlateTexture(text: string): THREE.CanvasTexture {
    const pc = document.createElement("canvas");
    pc.width = 128;
    pc.height = 64;
    const pg = pc.getContext("2d")!;
    const custom = cleanPlate(text) !== "7CURB9";
    pg.fillStyle = custom ? "#0f172a" : "#f1f5f9";
    pg.fillRect(0, 0, 128, 64);
    pg.fillStyle = custom ? "#eab308" : "#1d4ed8";
    pg.fillRect(0, 0, 128, 14);
    pg.strokeStyle = custom ? "#facc15" : "#334155";
    pg.lineWidth = 4;
    pg.strokeRect(2, 2, 124, 60);
    pg.fillStyle = custom ? "#fde047" : "#0f172a";
    pg.font = "900 25px monospace";
    pg.textAlign = "center";
    pg.textBaseline = "middle";
    pg.fillText(cleanPlate(text), 64, 41);
    const tex = new THREE.CanvasTexture(pc);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private plateMaterialFor(plate?: string): THREE.Material {
    const clean = cleanPlate(plate);
    if (clean === "7CURB9") return this.shared.plate;
    let m = this.plates.get(clean);
    if (!m) {
      const tex = this.makePlateTexture(clean);
      this.plateTextures.push(tex);
      m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.34, metalness: 0.22 });
      this.plates.set(clean, m);
    }
    return m;
  }

  private rimMaterialFor(custom?: VehicleCustomization | null): THREE.Material {
    if (!custom || custom.rims === "stock") return this.shared.chrome;
    if (custom.rims === "gold") return this.shared.rimGold;
    if (custom.rims === "black") return this.shared.rimBlack;
    if (custom.rims === "chrome") return this.shared.rimChrome;
    const key = `neon:${custom.rimColor}`;
    let m = this.rimMats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: custom.rimColor,
        emissive: custom.rimColor,
        emissiveIntensity: 0.65,
        metalness: 0.72,
        roughness: 0.18,
      });
      this.rimMats.set(key, m);
    }
    return m;
  }

  private glassMaterialFor(custom?: VehicleCustomization | null): THREE.Material {
    if (!custom || custom.tint === "clear") return this.shared.glass;
    if (custom.tint === "smoke") return this.shared.glassSmoke;
    if (custom.tint === "limo") return this.shared.glassLimo;
    return this.shared.glassGold;
  }

  private glowMaterialFor(hex: string): THREE.MeshBasicMaterial {
    let m = this.glowMats.get(hex);
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        map: this.glowTex,
        color: hex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.glowMats.set(hex, m);
    }
    return m;
  }

  paintFor(color: string, finish: PaintFinish = "gloss") {
    const key = `${color}|${finish}`;
    let m = this.paints.get(key);
    if (!m) {
      const col = new THREE.Color(color);
      const hsl = { h: 0, s: 0, l: 0 };
      col.getHSL(hsl);
      if (finish === "chrome") {
        col.setHSL(hsl.h, hsl.s * 0.45, Math.max(0.65, hsl.l));
      } else {
        col.setHSL(hsl.h, hsl.s * (finish === "pearlescent" ? 0.96 : 0.86), hsl.l * 0.92);
      }
      if (this.quality === "low") {
        m = new THREE.MeshStandardMaterial({
          color: col,
          metalness: finish === "chrome" ? 0.95 : finish === "matte" ? 0.15 : 0.58,
          roughness: finish === "matte" ? 0.65 : finish === "chrome" ? 0.08 : 0.24,
          envMapIntensity: finish === "chrome" ? 2.1 : 1.25,
        });
      } else if (finish === "matte") {
        m = new THREE.MeshPhysicalMaterial({
          color: col,
          metalness: 0.16,
          roughness: 0.62,
          clearcoat: 0.05,
          clearcoatRoughness: 0.55,
          envMapIntensity: 0.85,
        });
      } else if (finish === "chrome") {
        m = new THREE.MeshPhysicalMaterial({
          color: col,
          metalness: 0.98,
          roughness: 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          envMapIntensity: 2.35,
        });
      } else if (finish === "metallic") {
        m = new THREE.MeshPhysicalMaterial({
          color: col,
          metalness: 0.84,
          roughness: 0.15,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.85,
        });
      } else if (finish === "pearlescent") {
        m = new THREE.MeshPhysicalMaterial({
          color: col,
          metalness: 0.68,
          roughness: 0.14,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          iridescence: 0.85,
          iridescenceIOR: 1.45,
          envMapIntensity: 1.9,
        });
      } else {
        m = new THREE.MeshPhysicalMaterial({
          color: col,
          metalness: 0.64,
          roughness: 0.2,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          envMapIntensity: 1.55,
        });
      }
      this.paints.set(key, m);
    }
    return m;
  }

  private build(model: CarModelId): Built {
    const cached = this.built.get(model);
    if (cached) return cached;
    const M = CAR_MODELS[model];
    const L = M.len * 2;
    const W = M.wid * 2;
    const slots: THREE.BufferGeometry[][] = Array.from({ length: NSLOTS }, () => []);
    if (model === "bicycle") {
      const add = (slot: number, geometry: THREE.BufferGeometry) => slots[slot].push(geometry);
      const tube = (slot: number, a: THREE.Vector3, b: THREE.Vector3, radius: number) => {
        const delta = new THREE.Vector3().subVectors(b, a);
        const geometry = new THREE.CylinderGeometry(radius, radius, delta.length(), 7);
        geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
        geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
        add(slot, geometry);
      };
      const wheelRadius = 6;
      const rear = new THREE.Vector3(-11, wheelRadius, 0);
      const front = new THREE.Vector3(11, wheelRadius, 0);
      const crank = new THREE.Vector3(-1, 6.5, 0);
      const seatJoint = new THREE.Vector3(-5, 13.2, 0);
      const headJoint = new THREE.Vector3(6, 13, 0);
      const seatPost = new THREE.Vector3(-5.5, 16, 0);
      const handleStem = new THREE.Vector3(8.4, 16, 0);

      // Thin road tires, alloy rims, hubs and fine crossed spokes.
      for (const center of [rear, front]) {
        const tire = new THREE.TorusGeometry(wheelRadius, 0.62, 6, 28);
        tire.translate(center.x, center.y, center.z);
        add(S.trim, tire);
        const rim = new THREE.TorusGeometry(wheelRadius - 0.9, 0.16, 5, 28);
        rim.translate(center.x, center.y, center.z);
        add(S.chrome, rim);
        const hub = new THREE.CylinderGeometry(0.72, 0.72, 2.6, 10);
        hub.rotateX(Math.PI / 2);
        hub.translate(center.x, center.y, center.z);
        add(S.chrome, hub);
        for (let i = 0; i < 12; i++) {
          const angle = (i / 12) * Math.PI * 2;
          tube(S.chrome, new THREE.Vector3(center.x, center.y, -0.95),
            new THREE.Vector3(center.x + Math.cos(angle) * (wheelRadius - 1), center.y + Math.sin(angle) * (wheelRadius - 1), 0.95), 0.09);
          tube(S.chrome, new THREE.Vector3(center.x, center.y, 0.95),
            new THREE.Vector3(center.x + Math.cos(angle + 0.12) * (wheelRadius - 1), center.y + Math.sin(angle + 0.12) * (wheelRadius - 1), -0.95), 0.09);
        }
      }

      // Painted diamond frame, rear stays, fork, chainring and pedals.
      tube(S.paint, rear, seatJoint, 0.48);
      tube(S.paint, seatJoint, crank, 0.55);
      tube(S.paint, crank, rear, 0.42);
      tube(S.paint, seatJoint, headJoint, 0.58);
      tube(S.paint, headJoint, crank, 0.55);
      tube(S.chrome, rear, new THREE.Vector3(-3.8, 13.2, 0), 0.34);
      tube(S.chrome, rear, crank, 0.34);
      tube(S.paint, front, headJoint, 0.72);
      tube(S.chrome, crank, seatJoint, 0.38);
      const chainring = new THREE.TorusGeometry(1.6, 0.17, 5, 20);
      chainring.rotateY(Math.PI / 2);
      chainring.translate(crank.x, crank.y, crank.z);
      add(S.chrome, chainring);
      tube(S.chrome, crank, new THREE.Vector3(-1, 6.5, 2.3), 0.28);
      tube(S.trim, new THREE.Vector3(-1, 6.5, 2.3), new THREE.Vector3(1, 6.5, 2.3), 0.36);
      tube(S.chrome, crank, new THREE.Vector3(-1, 6.5, -2.3), 0.28);
      tube(S.trim, new THREE.Vector3(-1, 6.5, -2.3), new THREE.Vector3(1, 6.5, -2.3), 0.36);

      // Cushioned saddle and curved drop-style handlebars.
      tube(S.chrome, seatJoint, seatPost, 0.42);
      const saddle = new RoundedBoxGeometry(4.6, 0.8, 2.2, 2, 0.32);
      saddle.translate(-5.8, 16.25, 0);
      add(S.trim, saddle);
      tube(S.chrome, headJoint, handleStem, 0.42);
      tube(S.chrome, handleStem, new THREE.Vector3(9.3, 17, 0), 0.4);
      tube(S.trim, new THREE.Vector3(9.3, 17, 0), new THREE.Vector3(10.8, 16.5, 0), 0.5);
      tube(S.chrome, new THREE.Vector3(9.3, 17, 0), new THREE.Vector3(9, 15.6, 0), 0.4);
      tube(S.trim, new THREE.Vector3(9, 15.6, 0), new THREE.Vector3(10.4, 15.3, 0), 0.5);
      // Raised fenders, rack stays and compact safety lamps finish the bicycle silhouette.
      for (const center of [rear, front]) {
        const fender = new THREE.TorusGeometry(wheelRadius + 1.35, 0.42, 5, 28, Math.PI);
        fender.translate(center.x, center.y, 0);
        add(S.trim, fender);
      }
      tube(S.chrome, new THREE.Vector3(-10, 14, 0), new THREE.Vector3(-7, 18, 0), 0.34);
      tube(S.chrome, new THREE.Vector3(-7, 18, 0), new THREE.Vector3(-2, 18, 0), 0.34);
      tube(S.chrome, new THREE.Vector3(-2, 18, 0), new THREE.Vector3(0, 14, 0), 0.34);
      const rearLamp = new THREE.SphereGeometry(0.9, 8, 6);
      rearLamp.translate(-10.1, 17.4, 0);
      add(S.tail, rearLamp);
      const frontLamp = new THREE.SphereGeometry(1.15, 8, 6);
      frontLamp.translate(9.9, 17.2, 0);
      add(S.head, frontLamp);
      // A compact wire basket, reflector tabs and bell make the bike read as a
      // practical neighborhood ride, not just a bare frame silhouette.
      for (const y of [17, 20.2]) {
        for (const z of [-2.3, 2.3])
          tube(S.chrome, new THREE.Vector3(8.2, y, z), new THREE.Vector3(12.8, y, z), 0.18);
        for (const x of [8.2, 12.8])
          tube(S.chrome, new THREE.Vector3(x, y, -2.3), new THREE.Vector3(x, y, 2.3), 0.18);
      }
      for (const x of [8.2, 10.5, 12.8]) for (const z of [-2.3, 2.3])
        tube(S.chrome, new THREE.Vector3(x, 17, z), new THREE.Vector3(x, 20.2, z), 0.14);
      for (const z of [-1.15, 0, 1.15])
        tube(S.chrome, new THREE.Vector3(8.2, 17, z), new THREE.Vector3(12.8, 17, z), 0.14);
      const bell = new THREE.SphereGeometry(0.8, 8, 6);
      bell.translate(8.5, 17.8, 2.8);
      add(S.sign, bell);
      const reflector = new THREE.SphereGeometry(0.72, 8, 6);
      reflector.translate(-11.2, 12.8, 0);
      add(S.tail, reflector);

      const slotIds: number[] = [];
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < NSLOTS; i++) {
        if (!slots[i].length) continue;
        const normalized = slots[i].map((geometry) => geometry.index ? geometry.toNonIndexed() : geometry);
        for (const geometry of normalized) {
          if (!geometry.attributes.uv) geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
        }
        const merged = mergeGeometries(normalized.map((geometry) => {
          const out = new THREE.BufferGeometry();
          out.setAttribute("position", geometry.attributes.position);
          out.setAttribute("normal", geometry.attributes.normal);
          out.setAttribute("uv", geometry.attributes.uv);
          return out;
        }));
        if (merged) {
          parts.push(merged);
          slotIds.push(i);
        }
      }
      const geo = mergeGeometries(parts, true)!;
      geo.computeBoundingSphere();
      const built: Built = { geo, slotIds, wheel: new THREE.BufferGeometry(), wheelPos: [], wheelR: wheelRadius };
      this.built.set(model, built);
      return built;
    }
    // More silhouette segments on the handful of reusable car models makes
    // highlights read as painted metal instead of a stack of hard boxes.
    const seg = this.quality === "low" ? 2 : this.quality === "medium" ? 4 : 6;
    const part = (slot: number, w: number, h: number, d: number, x: number, y: number, z: number, r = 0, rotZ = 0) => {
      const g = r > 0 ? new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01)) : new THREE.BoxGeometry(w, h, d);
      if (rotZ) g.rotateZ(rotZ);
      g.translate(x, y, z);
      slots[slot].push(g.index ? g : g);
    };
    const cyl = (slot: number, r: number, h: number, x: number, y: number, z: number) => {
      const g = new THREE.CylinderGeometry(r, r, h, 10);
      g.translate(x, y, z);
      slots[slot].push(g);
    };

    const P = CAR_PROFILE[model];
    const baseY = P.cl + P.h1 / 2;
    const topY = P.cl + P.h1;

    // lower body
    part(S.paint, L, P.h1, W, 0, baseY, 0, 2.6);
    // bumpers & skirts
    part(S.trim, 2.4, 3.2, W - 1, L / 2 - 1.2, P.cl + 1.8, 0, 1);
    part(S.trim, 2.4, 3.2, W - 1, -L / 2 + 1.2, P.cl + 1.8, 0, 1);
    part(S.trim, L * 0.7, 1.4, W + 0.4, 0, P.cl + 0.6, 0, 0.5);
    // grille
    part(S.trim, 0.8, P.h1 * 0.35, W * 0.5, L / 2 - 0.45, baseY + 0.5, 0);
    // lights
    part(S.head, 1, 2.2, W * 0.2, L / 2 - 0.55, baseY + 1.2, W * 0.32, 0.5);
    part(S.head, 1, 2.2, W * 0.2, L / 2 - 0.55, baseY + 1.2, -W * 0.32, 0.5);
    part(S.tail, 1, 2, W * 0.22, -L / 2 + 0.55, baseY + 1.4, W * 0.32, 0.4);
    part(S.tail, 1, 2, W * 0.22, -L / 2 + 0.55, baseY + 1.4, -W * 0.32, 0.4);
    part(S.plate, 0.4, 2.2, 5, -L / 2 + 0.8, P.cl + 2.2, 0);
    // door seams / handles
    part(S.trim, 0.3, P.h1 * 0.7, W + 0.15, P.cabX + 1, baseY + 0.5, 0);
    part(S.chrome, 2, 0.6, W + 0.3, P.cabX - 2, baseY + 2, 0);

    const cabL = L * P.cabL;
    if (model === "van") {
      part(S.paint, cabL, P.cabH, W - 0.6, P.cabX, topY + P.cabH / 2 - 0.5, 0, 2.2);
      part(S.glass, 4, P.cabH * 0.6, W - 1.8, P.cabX + cabL / 2 - 1, topY + P.cabH * 0.55, 0, 1, -0.35);
      part(S.glass, cabL * 0.25, P.cabH * 0.45, W - 0.3, P.cabX + cabL * 0.3, topY + P.cabH * 0.6, 0, 0.6);
      part(S.trim, cabL * 0.6, 0.8, W + 0.1, P.cabX - cabL * 0.1, topY + P.cabH * 0.35, 0);
    } else {
      // glass cabin with sloped wind/back shields
      part(S.glass, cabL, P.cabH, W - 2.2, P.cabX, topY + P.cabH / 2 - 0.4, 0, Math.min(2.6, P.cabH * 0.35));
      part(S.interior, cabL * 0.85, P.cabH * 0.5, W - 3, P.cabX, topY + P.cabH * 0.3, 0);
      // roof + pillars
      part(S.paint, cabL * 0.78, 1.3, W - 1.6, P.cabX - 0.4, topY + P.cabH - 0.2, 0, 0.6);
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) part(S.paint, 1.2, P.cabH * 0.95, 1, P.cabX + sx * (cabL / 2 - 1.6), topY + P.cabH / 2, sz * (W / 2 - 1.3), 0.3, sx * -0.35);
      // Distinct inset windscreens and a glass sunroof make the cabin read as
      // a formed shell rather than a single dark block. These remain part of
      // the material-batched body geometry.
      const screenX = P.cabX + cabL / 2 - 1.15;
      part(S.glass, 0.34, P.cabH * 0.48, W * 0.72, screenX, topY + P.cabH * 0.52, 0, 0.4, -0.28);
      part(S.glass, 0.3, P.cabH * 0.38, W * 0.62, P.cabX - cabL / 2 + 1.1, topY + P.cabH * 0.55, 0, 0.35, 0.24);
      part(S.glass, cabL * 0.27, 0.2, W * 0.43, P.cabX - cabL * 0.03, topY + P.cabH + 0.42, 0, 0.12);
      // Fine wiper blades sit just proud of the front screen.
      for (const side of [-1, 1])
        part(S.trim, 0.26, 0.3, W * 0.22, screenX + 0.22, topY + P.cabH * 0.34, side * W * 0.13, 0.1, side * -0.08);
      // mirrors
        part(S.trim, 2, 1.6, 1.6, P.cabX + cabL / 2 - 1, topY + 1.4, W / 2 - 1.1, 0.4);
        part(S.trim, 2, 1.6, 1.6, P.cabX + cabL / 2 - 1, topY + 1.4, -W / 2 + 1.1, 0.4);
    }

    // The cabin gets a clear dashboard, two sculpted seat backs and a steering
    // wheel. All detail is merged into the existing material batches.
    if (model !== "van") {
      const seatX = P.cabX + cabL * 0.24;
      const seatY = topY + 1.1;
      for (const side of [-1, 1]) {
        part(S.interior, cabL * 0.29, 1.7, W * 0.28, seatX - 1, seatY, side * W * 0.2, 0.7);
        part(S.interior, cabL * 0.2, P.cabH * 0.38, W * 0.27, seatX - cabL * 0.09, seatY + P.cabH * 0.24, side * W * 0.2, 0.9);
        part(S.trim, cabL * 0.11, 2.2, W * 0.2, seatX - cabL * 0.1, seatY + P.cabH * 0.48, side * W * 0.2, 0.7);
      }
      part(S.trim, 2.3, 2, W * 0.72, P.cabX + cabL * 0.42, topY + P.cabH * 0.32, 0, 0.5);
      const steering = new THREE.TorusGeometry(2.05, 0.32, 5, this.quality === "low" ? 10 : 16);
      steering.rotateY(Math.PI / 2);
      steering.translate(P.cabX + cabL * 0.38, topY + P.cabH * 0.39, -W * 0.2);
      slots[S.trim].push(steering);
      part(S.chrome, 1.5, 3.6, 0.7, P.cabX + cabL * 0.38, topY + P.cabH * 0.26, -W * 0.2, 0.35);
    }

    if (model === "pickup") {
      const bedL = L * 0.44;
      const bx = -L / 2 + bedL / 2 + 0.5;
      part(S.trim, bedL, 0.6, W - 2, bx, topY - 0.8, 0);
      part(S.paint, bedL, 4, 1, bx, topY + 1.6, W / 2 - 0.5, 0.4);
      part(S.paint, bedL, 4, 1, bx, topY + 1.6, -W / 2 + 0.5, 0.4);
      part(S.paint, 1, 4, W, -L / 2 + 0.5, topY + 1.6, 0, 0.4);
      part(S.chrome, 0.8, 5, W - 2, bx + bedL / 2 + 0.2, topY + 2.4, 0);
      if (this.quality !== "low") {
        // Pressed bed ribs and wheel-well humps make the open cargo bed read in silhouette.
        for (let rib = -2; rib <= 2; rib++)
          part(S.trim, bedL * 0.72, 0.32, 0.34, bx, topY - 0.42, rib * (W - 4) / 5, 0.12);
        for (const side of [-1, 1])
          part(S.trim, bedL * 0.25, 2.2, 5.4, bx - bedL * 0.08, topY + 0.35, side * W * 0.27, 0.8);
      }
    }
    if (model === "suv") {
      part(S.chrome, cabL * 0.7, 0.7, 0.7, P.cabX, topY + P.cabH + 0.9, W / 2 - 2);
      part(S.chrome, cabL * 0.7, 0.7, 0.7, P.cabX, topY + P.cabH + 0.9, -W / 2 + 2);
      part(S.trim, 2.5, 7, 7, -L / 2 - 1.4, baseY + 1, 0, 2);
    }
    if (model === "sports") {
      part(S.trim, 1.2, 3, 1, -L / 2 + 2, topY + 1.5, W / 2 - 2.5);
      part(S.trim, 1.2, 3, 1, -L / 2 + 2, topY + 1.5, -W / 2 + 2.5);
      part(S.paint, 4, 0.8, W - 1, -L / 2 + 1.6, topY + 3.2, 0, 0.3);
      part(S.trim, L * 0.25, 0.5, 2, L * 0.25, topY + 0.2, W / 2 - 4);
      part(S.trim, L * 0.25, 0.5, 2, L * 0.25, topY + 0.2, -W / 2 + 4);
    }
    if (model === "muscle") {
      part(S.trim, 6, 2, 5, L * 0.22, topY + 0.8, 0, 0.6);
      part(S.panel, L * 0.98, 0.2, 2.4, 0, topY + 0.05, 1.8);
      part(S.panel, L * 0.98, 0.2, 2.4, 0, topY + 0.05, -1.8);
      cyl(S.chrome, 0.9, 3, -L / 2 - 0.5, P.cl + 1, W * 0.3);
    }
    if (model === "police") {
      part(S.panel, cabL * 1.1, P.h1 * 0.75, W + 0.2, P.cabX, baseY + 0.5, 0, 1);
      part(S.trim, 2.5, 2, 18, -2.2, topY + P.cabH + 0.9, 0, 0.4);
      part(S.sirenR, 3, 2.2, 7.5, -2.2, topY + P.cabH + 2, -4.5, 0.6);
      part(S.sirenB, 3, 2.2, 7.5, -2.2, topY + P.cabH + 2, 4.5, 0.6);
      part(S.trim, 1.6, 6, W * 0.7, L / 2 + 1.8, P.cl + 4, 0, 0.4);
    }
    if (model === "taxi") {
      part(S.sign, 4, 2.6, 9, P.cabX, topY + P.cabH + 1.2, 0, 0.6);
      part(S.trim, L * 0.6, 1, W + 0.25, -1, baseY + 2.6, 0);
    }
    if (model === "beater") {
      part(S.panel, cabL * 0.45, P.h1 * 0.7, W + 0.2, P.cabX + 3, baseY + 0.3, 0, 0.6);
      part(S.trim, 3, 0.4, W * 0.6, L / 2 - 4, topY + 0.1, 0);
    }
    // Sculpted side glass, a body crease, sill trim and wheel lips add depth to every car.
    for (const side of [-1, 1]) {
      const zSide = side * (W / 2 - 1.05);
      if (model !== "van") {
        part(S.glass, cabL * 0.39, P.cabH * 0.43, 0.38, P.cabX - cabL * 0.16, topY + P.cabH * 0.56, zSide, 0.65, -0.08);
        if (model !== "sports")
          part(S.glass, cabL * 0.3, P.cabH * 0.4, 0.38, P.cabX + cabL * 0.28, topY + P.cabH * 0.55, zSide, 0.65, 0.08);
      }
      part(S.trim, L * 0.38, 0.6, 0.48, 0, P.cl + P.h1 * 0.56, side * (W / 2 + 0.08));
      part(S.chrome, 3.2, 0.7, 0.55, P.cabX - 2.5, baseY + P.h1 * 0.4, side * (W / 2 + 0.15), 0.3);
      part(S.trim, L * 0.64, 1.15, 1.2, 0, P.cl + 1, side * (W / 2 - 0.5), 0.45);
      // Flush door handles and small side repeaters give the long body planes
      // a few deliberately restrained, readable landmarks.
      for (const doorX of [P.cabX - cabL * 0.2, P.cabX + cabL * 0.25]) {
        part(S.chrome, 2.8, 0.55, 0.34, doorX, baseY + P.h1 * 0.52, side * (W / 2 + 0.19), 0.24);
      }
      part(S.sign, 1.3, 0.55, 0.3, L / 2 - Math.max(5.5, L * 0.18), P.cl + P.h1 * 0.57, side * (W / 2 + 0.2), 0.2);
    }
    if (model !== "van") {
      // Narrow hood creases and compact grille slats break up broad painted planes.
      for (const side of [-1, 1])
        part(S.trim, L * 0.2, 0.32, 0.48, L * 0.25, topY - 0.1, side * W * 0.23, 0.15);
      for (let i = -1; i <= 1; i++)
        part(S.chrome, 0.3, P.h1 * 0.17, W * 0.22, L / 2 - 0.15, baseY + i * 1.25, i * 1.55);
    }
    const wheelX = L / 2 - Math.max(5.5, L * 0.18);
    for (const x of [wheelX, -wheelX]) {
      const arch = new THREE.TorusGeometry(P.wr + 1.15, 0.72, 6, this.quality === "low" ? 18 : 28, Math.PI);
      arch.translate(x, P.wr, W / 2 + 0.08);
      slots[S.trim].push(arch);
      const archFar = arch.clone();
      archFar.translate(0, 0, -W - 0.16);
      slots[S.trim].push(archFar);
    }

    const slotIds: number[] = [];
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < NSLOTS; i++) {
      if (!slots[i].length) continue;
      const norm = slots[i].map((g) => (g.index ? g.toNonIndexed() : g));
      for (const g of norm) {
        if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      }
      const merged = mergeGeometries(norm.map((g) => {
        const out = new THREE.BufferGeometry();
        out.setAttribute("position", g.attributes.position);
        out.setAttribute("normal", g.attributes.normal);
        out.setAttribute("uv", g.attributes.uv);
        return out;
      }));
      if (merged) {
        parts.push(merged);
        slotIds.push(i);
      }
    }
    const geo = mergeGeometries(parts, true)!;
    geo.computeBoundingSphere();

    const wr = P.wr;
    const wheelSegments = this.quality === "low" ? 12 : this.quality === "medium" ? 20 : 28;
    const tire = new THREE.CylinderGeometry(wr, wr, 3.8, wheelSegments).rotateX(Math.PI / 2).toNonIndexed();
    const tireParts: THREE.BufferGeometry[] = [tire];
    const treadCount = this.quality === "low" ? 10 : this.quality === "medium" ? 14 : 18;
    for (let i = 0; i < treadCount; i++) {
      const angle = (i / treadCount) * Math.PI * 2;
      const tread = new RoundedBoxGeometry(1.2, 0.9, 3.5, 2, 0.18);
      tread.rotateZ(angle);
      tread.translate(Math.cos(angle) * wr * 0.99, Math.sin(angle) * wr * 0.99, 0);
      tireParts.push(tread);
    }
    // A soft sidewall bead catches light on the visible wheel faces without
    // adding per-car objects or changing the wheel's collision envelope.
    for (const face of [-1, 1]) {
      const bead = new THREE.TorusGeometry(wr * 0.82, 0.14, 5, wheelSegments);
      bead.translate(0, 0, face * 1.94);
      tireParts.push(bead);
    }
    const detailedTire = mergeGeometries(tireParts.map((g) => {
      const source = g.index ? g.toNonIndexed() : g;
      const out = new THREE.BufferGeometry();
      out.setAttribute("position", source.attributes.position);
      out.setAttribute("normal", source.attributes.normal);
      if (source.attributes.uv) out.setAttribute("uv", source.attributes.uv);
      return out;
    }))!;
    const rim = new THREE.CylinderGeometry(wr * 0.58, wr * 0.58, 4.1, this.quality === "low" ? 8 : 12).rotateX(Math.PI / 2).toNonIndexed();
    const hub = new THREE.CylinderGeometry(wr * 0.2, wr * 0.2, 4.4, this.quality === "low" ? 8 : 12).rotateX(Math.PI / 2).toNonIndexed();
    const rimParts: THREE.BufferGeometry[] = [rim, hub];
    const spokeCount = this.quality === "low" ? 6 : this.quality === "medium" ? 8 : 10;
    for (let i = 0; i < spokeCount; i++) {
      const angle = (i / spokeCount) * Math.PI * 2;
      const spoke = new RoundedBoxGeometry(0.52, wr * 0.44, 0.58, this.quality === "low" ? 2 : 3, 0.18);
      spoke.rotateZ(angle);
      spoke.translate(Math.cos(angle) * wr * 0.28, Math.sin(angle) * wr * 0.28, 0);
      rimParts.push(spoke);
    }
    rimParts.push(new THREE.TorusGeometry(wr * 0.57, 0.2, 5, wheelSegments));
    const lugCount = this.quality === "low" ? 4 : 5;
    for (const face of [-1, 1]) {
      const faceZ = face * 2.08;
      const centerCap = new THREE.CylinderGeometry(wr * 0.12, wr * 0.12, 0.28, this.quality === "low" ? 8 : 12)
        .rotateX(Math.PI / 2);
      centerCap.translate(0, 0, faceZ);
      rimParts.push(centerCap);
      for (let i = 0; i < lugCount; i++) {
        const angle = (i / lugCount) * Math.PI * 2;
        const lug = new THREE.CylinderGeometry(0.28, 0.28, 0.22, 6).rotateX(Math.PI / 2);
        lug.translate(Math.cos(angle) * wr * 0.31, Math.sin(angle) * wr * 0.31, face * 2.13);
        rimParts.push(lug);
      }
    }
    const rimAll = mergeGeometries(rimParts.map((g) => {
      const source = g.index ? g.toNonIndexed() : g;
      const o = new THREE.BufferGeometry();
      o.setAttribute("position", source.attributes.position);
      o.setAttribute("normal", source.attributes.normal);
      if (source.attributes.uv) o.setAttribute("uv", source.attributes.uv);
      return o;
    }))!;
    const t2 = new THREE.BufferGeometry();
    t2.setAttribute("position", detailedTire.attributes.position);
    t2.setAttribute("normal", detailedTire.attributes.normal);
    t2.setAttribute("uv", detailedTire.attributes.uv);
    const wheel = mergeGeometries([t2, rimAll], true)!;
    const wx = L / 2 - Math.max(5.5, L * 0.18);
    const wz = W / 2 - 2.1;
    const b: Built = {
      geo,
      slotIds,
      wheel,
      wheelR: wr,
      wheelPos: [
        [wx, wr, wz],
        [wx, wr, -wz],
        [-wx, wr, wz],
        [-wx, wr, -wz],
      ],
    };
    this.built.set(model, b);
    return b;
  }

  private slotMaterial(
    slot: number,
    paint: THREE.Material,
    model: CarModelId,
    custom?: VehicleCustomization | null,
  ): THREE.Material {
    const sh = this.shared;
    switch (slot) {
      case S.paint:
        return paint;
      case S.glass:
        return this.glassMaterialFor(custom);
      case S.chrome:
        return model === "bicycle" ? this.rimMaterialFor(custom) : sh.chrome;
      case S.trim:
        return sh.trim;
      case S.head:
        return sh.head;
      case S.tail:
        return sh.tailOff;
      case S.panel:
        return model === "police" ? sh.white : model === "muscle" ? sh.white : sh.primer;
      case S.sirenR:
        return sh.sirenR;
      case S.sirenB:
        return sh.sirenB;
      case S.interior:
        return sh.interior;
      case S.sign:
        return sh.sign;
      case S.plate:
        return this.plateMaterialFor(custom?.plate);
      default:
        return sh.trim;
    }
  }

  private disposeMods(group: THREE.Group | null) {
    if (!group) return;
    group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }

  private buildModsGroup(
    model: CarModelId,
    color: string,
    custom: VehicleCustomization,
    castShadow: boolean,
  ): THREE.Group | null {
    if (model === "bicycle") return null;
    const hasSpoiler = custom.spoiler !== "none";
    const hasStripe = custom.stripe !== "none";
    const hasBullbar = custom.armorStage >= 2;
    if (!hasSpoiler && !hasStripe && !hasBullbar) return null;

    const M = CAR_MODELS[model];
    const L = M.len * 2;
    const W = M.wid * 2;
    const P = CAR_PROFILE[model];
    const topY = P.cl + P.h1;
    const cabL = L * P.cabL;
    const g = new THREE.Group();

    const addBox = (
      mat: THREE.Material,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      rotZ = 0,
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      if (rotZ) m.rotation.z = rotZ;
      m.castShadow = castShadow;
      m.receiveShadow = true;
      g.add(m);
    };

    // 1. Rear aero spoilers
    if (hasSpoiler) {
      const deckY = model === "van" || model === "suv" ? topY + P.cabH : topY;
      const rearX = -L / 2 + 1.8;
      const wingPaint = this.paintFor(color, custom.finish);
      if (custom.spoiler === "lip") {
        addBox(this.shared.carbon, 2.2, 1.35, W - 2.2, rearX + 0.5, deckY + 0.55, 0, -0.25);
      } else if (custom.spoiler === "gt") {
        const strutH = 3.8;
        for (const sz of [-1, 1]) {
          addBox(this.shared.carbon, 1.3, strutH, 0.42, rearX + 0.6, deckY + strutH / 2, sz * (W * 0.28), 0.14);
          addBox(wingPaint, 3.6, 2.1, 0.35, rearX + 0.2, deckY + strutH + 0.2, sz * (W * 0.46));
        }
        addBox(this.shared.carbon, 3.2, 0.48, W * 0.94, rearX + 0.2, deckY + strutH + 0.15, 0, -0.09);
      } else if (custom.spoiler === "drag") {
        addBox(wingPaint, 4.4, 0.55, W - 1.4, rearX - 0.6, deckY + 1.25, 0, -0.06);
        for (const sz of [-1, 1]) {
          addBox(this.shared.carbon, 3.8, 1.6, 0.36, rearX - 0.3, deckY + 0.85, sz * (W / 2 - 0.9));
        }
      }
    }

    // 2. Vinyl racing stripes
    if (hasStripe) {
      const stripeMat = this.paintFor(custom.stripeColor, "gloss");
      const frontLen = Math.max(4, L / 2 - (P.cabX + cabL / 2) - 1.2);
      const frontX = L / 2 - frontLen / 2 - 0.8;
      const rearLen = Math.max(3.5, L / 2 + (P.cabX - cabL / 2) - 1.2);
      const rearX = -L / 2 + rearLen / 2 + 0.8;
      const roofY = topY + P.cabH + 0.48;
      if (custom.stripe === "twin") {
        for (const sz of [-2.1, 2.1]) {
          if (model !== "van") addBox(stripeMat, frontLen, 0.18, 1.55, frontX, topY + 0.08, sz);
          addBox(stripeMat, cabL * 0.74, 0.18, 1.55, P.cabX - 0.4, roofY, sz);
          if (model !== "van" && model !== "pickup") addBox(stripeMat, rearLen, 0.18, 1.55, rearX, topY + 0.08, sz);
        }
      } else if (custom.stripe === "offset") {
        const zOff = W * 0.18;
        if (model !== "van") addBox(stripeMat, frontLen, 0.18, 2.2, frontX, topY + 0.08, zOff);
        addBox(stripeMat, cabL * 0.74, 0.18, 2.2, P.cabX - 0.4, roofY, zOff);
        if (model !== "van" && model !== "pickup") addBox(stripeMat, rearLen, 0.18, 2.2, rearX, topY + 0.08, zOff);
      } else if (custom.stripe === "side") {
        for (const sz of [-1, 1]) {
          addBox(stripeMat, L * 0.72, 1.05, 0.24, 0, P.cl + 2.4, sz * (W / 2 + 0.08));
        }
      }
    }

    // 3. Heavy front steel bullbar / ram bar (Armor Stage 2)
    if (hasBullbar) {
      const fx = L / 2 + 0.85;
      const by = P.cl + P.h1 * 0.46;
      for (const sz of [-1, 1]) {
        addBox(this.shared.bullbar, 1.3, P.h1 * 0.82, 0.85, fx, by + 0.6, sz * (W * 0.26));
        addBox(this.shared.bullbar, 1.8, 0.6, 0.6, fx - 0.7, by, sz * (W * 0.26));
      }
      addBox(this.shared.bullbar, 0.9, 0.85, W * 0.82, fx + 0.25, by + 1.5, 0);
      addBox(this.shared.bullbar, 0.9, 0.85, W * 0.86, fx + 0.25, by - 0.6, 0);
    }

    return g;
  }

  applyCustomization(
    rig: CarRig3D,
    color: string,
    custom: VehicleCustomization | null | undefined,
    castShadow = false,
  ) {
    const norm = custom && isCustomized(custom) ? custom : null;
    const key = vehicleCustomKey(color, norm);
    if (rig.customKey === key) return;
    rig.color = color;
    rig.custom = norm;
    rig.customKey = key;
    rig.paint = this.paintFor(color, norm?.finish ?? "gloss");
    rig.state = ""; // force material refresh

    // Update wheel rim material
    const wheelMats = [this.shared.tire, this.rimMaterialFor(norm)];
    for (const pivot of rig.wheels) {
      const mesh = pivot.children[0] as THREE.Mesh | undefined;
      if (mesh) mesh.material = wheelMats;
    }

    // Update 3D body add-ons (spoiler, stripes, bullbar)
    if (rig.mods) {
      rig.tilt.remove(rig.mods);
      this.disposeMods(rig.mods);
      rig.mods = null;
    }
    if (norm) {
      rig.mods = this.buildModsGroup(rig.model, color, norm, castShadow);
      if (rig.mods) rig.tilt.add(rig.mods);
    }

    // Update underglow neon halo
    if (rig.underglow) {
      rig.root.remove(rig.underglow);
      rig.underglow = null;
    }
    if (norm && norm.underglow !== "none" && rig.model !== "bicycle") {
      const M = CAR_MODELS[rig.model];
      const glow = new THREE.Mesh(this.shadowGeo, this.glowMaterialFor(norm.underglow));
      glow.scale.set(M.len * 2.15, 1, M.wid * 2.5);
      glow.position.y = 0.45;
      glow.renderOrder = 2;
      rig.root.add(glow);
      rig.underglow = glow;
    }

    const mats = rig.slotIds.map((s) => this.slotMaterial(s, rig.paint, rig.model, norm));
    rig.body.material = mats;
    rig.mats = mats;
  }

  create(
    model: CarModelId,
    color: string,
    castShadow: boolean,
    custom?: VehicleCustomization | null,
  ): CarRig3D {
    const b = this.build(model);
    const norm = custom && isCustomized(custom) ? custom : null;
    const paint = this.paintFor(color, norm?.finish ?? "gloss");
    const mats = b.slotIds.map((s) => this.slotMaterial(s, paint, model, norm));
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    const body = new THREE.Mesh(b.geo, mats);
    body.castShadow = castShadow;
    body.receiveShadow = true;
    tilt.add(body);
    const wheelMats = [this.shared.tire, this.rimMaterialFor(norm)];
    const wheels = b.wheelPos.map(([x, y, z]) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      const w = new THREE.Mesh(b.wheel, wheelMats);
      w.castShadow = castShadow;
      pivot.add(w);
      root.add(pivot);
      return pivot;
    });
    const M = CAR_MODELS[model];
    if (model === "bicycle") root.scale.set(1, 1, 1);
    else root.scale.set(1.4, 1.15, 1.12);
    const shadow = new THREE.Mesh(this.shadowGeo, new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false }));
    shadow.scale.set(M.len * 1.65, 1, M.wid * 1.8);
    shadow.position.y = 0.35;
    shadow.renderOrder = 1;
    root.add(shadow);

    let mods: THREE.Group | null = null;
    let underglow: THREE.Mesh | null = null;
    if (norm) {
      mods = this.buildModsGroup(model, color, norm, castShadow);
      if (mods) tilt.add(mods);
      if (norm.underglow !== "none" && model !== "bicycle") {
        underglow = new THREE.Mesh(this.shadowGeo, this.glowMaterialFor(norm.underglow));
        underglow.scale.set(M.len * 2.15, 1, M.wid * 2.5);
        underglow.position.y = 0.45;
        underglow.renderOrder = 2;
        root.add(underglow);
      }
    }

    return {
      root,
      body,
      tilt,
      mods,
      underglow,
      wheels,
      slotIds: b.slotIds,
      mats,
      paint,
      model,
      color,
      custom: norm,
      customKey: vehicleCustomKey(color, norm),
      spin: 0,
      lx: 0,
      lz: 0,
      lean: 0,
      pitch: 0,
      lastSpeed: 0,
      state: "",
      wheelR: b.wheelR * 1.15,
    };
  }

  /** Swap state-dependent materials (brakes, hazards, wreck). */
  setState(rig: CarRig3D, braking: boolean, hazard: boolean, wreck: boolean, damaged: boolean) {
    const key = `${braking ? 1 : 0}${hazard ? 1 : 0}${wreck ? 1 : 0}${damaged ? 1 : 0}`;
    if (key === rig.state) return;
    rig.state = key;
    const sh = this.shared;
    const mats = rig.slotIds.map((s) => {
      if (wreck) return s === S.glass || s === S.interior ? sh.trim : sh.charred;
      if (s === S.tail) return hazard ? sh.hazard : braking ? sh.tailOn : sh.tailOff;
      if (s === S.head && hazard) return sh.hazard;
      if (s === S.paint && damaged) {
        return this.paintFor(new THREE.Color(rig.color).multiplyScalar(0.62).getStyle(), rig.custom?.finish ?? "gloss");
      }
      return this.slotMaterial(s, rig.paint, rig.model, rig.custom);
    });
    rig.body.material = mats;
    rig.mats = mats;
    if (rig.mods) rig.mods.visible = !wreck;
    if (rig.underglow) rig.underglow.visible = !wreck;
  }

  pose(rig: CarRig3D, x: number, z: number, angle: number, steer: number, dt: number) {
    const dx = x - rig.lx;
    const dz = z - rig.lz;
    const fwd = dx * Math.cos(angle) + dz * Math.sin(angle);
    const speed = fwd / Math.max(dt, 1e-3);
    rig.lx = x;
    rig.lz = z;
    rig.spin += fwd / rig.wheelR;
    for (let i = 0; i < rig.wheels.length; i++) {
      const w = rig.wheels[i];
      w.rotation.order = "YXZ";
      w.rotation.y = i < 2 ? -steer * 0.9 : 0;
      (w.children[0] as THREE.Object3D).rotation.z = -rig.spin;
    }
    // body roll + pitch from acceleration/turning
    const acc = (speed - rig.lastSpeed) / Math.max(dt, 1e-3);
    rig.lastSpeed = speed;
    const targetPitch = Math.max(-0.06, Math.min(0.06, -acc * 0.00012));
    const targetLean = Math.max(-0.07, Math.min(0.07, steer * Math.min(1, Math.abs(speed) / 250) * 0.12));
    rig.pitch += (targetPitch - rig.pitch) * Math.min(1, dt * 6);
    rig.lean += (targetLean - rig.lean) * Math.min(1, dt * 6);
    rig.tilt.rotation.z = rig.pitch;
    rig.tilt.rotation.x = rig.lean;
    rig.root.position.set(x, 0, z);
    rig.root.rotation.y = -angle;
  }

  dispose() {
    for (const b of this.built.values()) {
      b.geo.dispose();
      b.wheel.dispose();
    }
    for (const m of this.paints.values()) m.dispose();
    for (const m of this.plates.values()) m.dispose();
    for (const m of this.rimMats.values()) m.dispose();
    for (const m of this.glowMats.values()) m.dispose();
    for (const t of this.plateTextures) t.dispose();
    for (const m of Object.values(this.shared)) m.dispose();
    this.shadowTex.dispose();
    this.glowTex.dispose();
    this.shadowGeo.dispose();
  }
}
