import * as THREE from "three";

export type WeaponId = "fists" | "bat" | "knife" | "taser" | "pistol" | "shotgun" | "smg";

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortName: string;
  actionLabel: string;
  emoji: string;
  kind: "melee" | "ranged";
  oneHanded: boolean;
  price: number;
  damage: number;
  pellets: number;
  spread: number;
  range: number;
  cooldown: number;
  ammoPerShot: number;
  stunSec: number;
  loudness: number;
  tracerColor: string;
  desc: string;
}

export const WEAPON_ORDER: WeaponId[] = [
  "fists",
  "bat",
  "knife",
  "taser",
  "pistol",
  "shotgun",
  "smg",
];

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: {
    id: "fists",
    name: "Bare Knuckles",
    shortName: "Fists",
    actionLabel: "PUNCH",
    emoji: "👊",
    kind: "melee",
    oneHanded: true,
    price: 0,
    damage: 11,
    pellets: 1,
    spread: 0,
    range: 42,
    cooldown: 0.38,
    ammoPerShot: 0,
    stunSec: 0,
    loudness: 1,
    tracerColor: "#fde68a",
    desc: "Always on you. Close-range haymakers with zero ammo cost.",
  },
  bat: {
    id: "bat",
    name: "Aluminum Slugger",
    shortName: "Bat",
    actionLabel: "SWING",
    emoji: "🏏",
    kind: "melee",
    oneHanded: false,
    price: 180,
    damage: 27,
    pellets: 1,
    spread: 0,
    range: 58,
    cooldown: 0.46,
    ammoPerShot: 0,
    stunSec: 0.65,
    loudness: 1.05,
    tracerColor: "#e2e8f0",
    desc: "Heavy street reach and dazes targets on impact. Needs no ammo.",
  },
  knife: {
    id: "knife",
    name: "Stiletto Switchblade",
    shortName: "Knife",
    actionLabel: "SHANK",
    emoji: "🔪",
    kind: "melee",
    oneHanded: true,
    price: 260,
    damage: 22,
    pellets: 1,
    spread: 0,
    range: 46,
    cooldown: 0.22,
    ammoPerShot: 0,
    stunSec: 0,
    loudness: 0.55,
    tracerColor: "#cbd5e1",
    desc: "Rapid close-quarters strikes with quieter street profile.",
  },
  taser: {
    id: "taser",
    name: "Street Stun Gun",
    shortName: "Taser",
    actionLabel: "ZAP",
    emoji: "⚡",
    kind: "ranged",
    oneHanded: true,
    price: 420,
    damage: 18,
    pellets: 1,
    spread: 0.02,
    range: 165,
    cooldown: 0.68,
    ammoPerShot: 1,
    stunSec: 2.8,
    loudness: 0.9,
    tracerColor: "#38bdf8",
    desc: "Stuns police and pedestrians for nearly 3 seconds. Drive-by capable.",
  },
  pistol: {
    id: "pistol",
    name: "9mm Street Burner",
    shortName: "9mm",
    actionLabel: "FIRE",
    emoji: "🔫",
    kind: "ranged",
    oneHanded: true,
    price: 650,
    damage: 34,
    pellets: 1,
    spread: 0.03,
    range: 310,
    cooldown: 0.31,
    ammoPerShot: 1,
    stunSec: 0,
    loudness: 1.75,
    tracerColor: "#facc15",
    desc: "Accurate mid-range sidearm. Works on foot and for vehicle drive-bys.",
  },
  shotgun: {
    id: "shotgun",
    name: "Sawed-Off Double",
    shortName: "Shotgun",
    actionLabel: "BLAST",
    emoji: "💥",
    kind: "ranged",
    oneHanded: false,
    price: 1450,
    damage: 19,
    pellets: 5,
    spread: 0.24,
    range: 215,
    cooldown: 0.78,
    ammoPerShot: 2,
    stunSec: 0.4,
    loudness: 2.15,
    tracerColor: "#fb923c",
    desc: "5-pellet buckshot cone that shreds cars, cruisers and close crowds.",
  },
  smg: {
    id: "smg",
    name: "Micro Mac-10 SMG",
    shortName: "SMG",
    actionLabel: "SPRAY",
    emoji: "🔥",
    kind: "ranged",
    oneHanded: true,
    price: 2400,
    damage: 21,
    pellets: 1,
    spread: 0.085,
    range: 275,
    cooldown: 0.12,
    ammoPerShot: 1,
    stunSec: 0,
    loudness: 1.9,
    tracerColor: "#fde047",
    desc: "Full-auto street sweeper. Hold Attack to spray on foot or from the wheel.",
  },
};

export interface AmmoPackDef {
  id: "small" | "large";
  name: string;
  rounds: number;
  price: number;
  emoji: string;
  desc: string;
}

export const AMMO_PACKS: Record<"small" | "large", AmmoPackDef> = {
  small: {
    id: "small",
    name: "Street Clip (24 rds)",
    rounds: 24,
    price: 75,
    emoji: "🧱",
    desc: "24 universal rounds for Taser, 9mm, Shotgun, or SMG.",
  },
  large: {
    id: "large",
    name: "Ammo Crate (72 rds)",
    rounds: 72,
    price: 190,
    emoji: "🧰",
    desc: "Bulk 72-round box for extended street combat.",
  },
};

export function isWeaponId(raw: unknown): raw is WeaponId {
  return typeof raw === "string" && Object.hasOwn(WEAPONS, raw);
}

export function sanitizeWeapons(raw: unknown): WeaponId[] {
  const list = Array.isArray(raw) ? raw.filter(isWeaponId) : [];
  const set = new Set<WeaponId>(["fists", ...list]);
  return WEAPON_ORDER.filter((id) => set.has(id));
}

export function sanitizeEquippedWeapon(raw: unknown, owned: WeaponId[]): WeaponId {
  if (isWeaponId(raw) && owned.includes(raw)) return raw;
  return "fists";
}

/**
 * Build a crisp, low-overhead 3D weapon prop anchored in right-hand local space
 * (`armR`, around y = -13.1, z = 0.8, pointing forward along +Z).
 */
export function buildWeaponMesh(id: WeaponId): THREE.Group | null {
  if (id === "fists") return null;
  const g = new THREE.Group();
  g.position.set(0, -13.1, 0.85);

  const darkSteel = new THREE.MeshStandardMaterial({ color: "#1e242b", metalness: 0.82, roughness: 0.28 });
  const brightSteel = new THREE.MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.92, roughness: 0.16 });
  const gripMat = new THREE.MeshStandardMaterial({ color: "#171717", roughness: 0.88, metalness: 0.08 });

  if (id === "bat") {
    const bat = new THREE.Group();
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.68, 10, 8), darkSteel);
    knob.position.set(0, 0, -1.2);
    const tape = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 4.4, 10).rotateX(Math.PI / 2), gripMat);
    tape.position.set(0, 0, 1.0);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 0.48, 10.2, 12).rotateX(Math.PI / 2), brightSteel);
    barrel.position.set(0, 0, 8.1);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1.0, 10, 8), brightSteel);
    cap.scale.set(1, 1, 0.55);
    cap.position.set(0, 0, 13.2);
    bat.add(knob, tape, barrel, cap);
    bat.rotation.x = -0.35;
    g.add(bat);
    return g;
  }

  if (id === "knife") {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.95, 3.4), gripMat);
    handle.position.set(0, 0, 0.5);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.4, 0.32), brightSteel);
    guard.position.set(0, 0, 2.25);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.55, 5.2, 4).rotateX(Math.PI / 2), brightSteel);
    blade.scale.set(0.38, 1, 1);
    blade.position.set(0, 0.05, 4.9);
    g.add(handle, guard, blade);
    return g;
  }

  if (id === "taser") {
    const yellowPoly = new THREE.MeshStandardMaterial({ color: "#facc15", roughness: 0.4, metalness: 0.12 });
    const arcGlow = new THREE.MeshBasicMaterial({ color: "#38bdf8" });
    const grip = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.7, 1.4), gripMat);
    grip.rotation.x = 0.24;
    grip.position.set(0, -0.8, 0.3);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.6, 4.4), yellowPoly);
    body.position.set(0, 0.45, 1.8);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.45, 3.2), gripMat);
    stripe.position.set(0, 0.35, 1.9);
    for (const sx of [-0.34, 0.34]) {
      const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.85, 6).rotateX(Math.PI / 2), brightSteel);
      prong.position.set(sx, 0.55, 4.35);
      g.add(prong);
    }
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), arcGlow);
    spark.position.set(0, 0.55, 4.75);
    g.add(grip, body, stripe, spark);
    return g;
  }

  if (id === "pistol") {
    const grip = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.9, 1.45), gripMat);
    grip.rotation.x = 0.22;
    grip.position.set(0, -0.9, 0.3);
    const slide = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.38, 5.2), darkSteel);
    slide.position.set(0, 0.55, 2.05);
    const port = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.45, 1.2), brightSteel);
    port.position.set(0, 0.72, 1.9);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.6, 8).rotateX(Math.PI / 2), darkSteel);
    muzzle.position.set(0, 0.62, 4.85);
    g.add(grip, slide, port, muzzle);
    return g;
  }

  if (id === "shotgun") {
    const wood = new THREE.MeshStandardMaterial({ color: "#6b3e26", roughness: 0.72, metalness: 0.05 });
    const stock = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.9, 4.2), wood);
    stock.rotation.x = 0.26;
    stock.position.set(0, -0.55, -0.4);
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.55, 2.8), darkSteel);
    receiver.position.set(0, 0.4, 2.3);
    const forend = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.15, 4.4), wood);
    forend.position.set(0, 0.05, 5.3);
    for (const sx of [-0.42, 0.42]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 7.6, 10).rotateX(Math.PI / 2), darkSteel);
      barrel.position.set(sx, 0.68, 6.9);
      g.add(barrel);
    }
    g.add(stock, receiver, forend);
    return g;
  }

  // Micro SMG (Mac-10)
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.95, 5.4), darkSteel);
  receiver.position.set(0, 0.6, 1.9);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(1.08, 2.8, 1.4), gripMat);
  grip.position.set(0, -0.95, 0.7);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.82, 4.2, 1.05), darkSteel);
  mag.position.set(0, -2.15, 0.7);
  const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 3.8, 10).rotateX(Math.PI / 2), gripMat);
  suppressor.position.set(0, 0.65, 6.3);
  g.add(receiver, grip, mag, suppressor);
  return g;
}

export function disposeWeaponMesh(group: THREE.Group | null) {
  if (!group) return;
  const mats = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
      else mats.add(obj.material);
    }
  });
  mats.forEach((m) => m.dispose());
}
