import * as THREE from "three";
import type { WeaponId } from "./weapons";

export interface AnimRig {
  body: THREE.Group;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  weaponMesh?: THREE.Group | null;
}

export interface AttackState {
  serial: number;
  weapon: WeaponId;
  elapsed: number;
  duration: number;
  combo: number;
  /** World-space attack angle (engine radians, +X = 0, +Y/+Z = π/2). */
  angle: number;
  /** Whether the melee slash / muzzle burst has already been spawned for this strike. */
  fxSpawned: boolean;
}

export interface SlashArcSpec {
  color: string;
  coreColor: string;
  radius: number;
  thickness: number;
  arcLength: number;
  /** Pitch/roll of the slash plane in character local space. */
  tiltX: number;
  tiltZ: number;
  height: number;
  forward: number;
  /** Starting yaw sweep offset and sweep delta (radians). */
  startYaw: number;
  sweepYaw: number;
  duration: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeInOutQuad = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
};
const easeOutBack = (t: number) => {
  const x = clamp01(t) - 1;
  return 1 + 2.4 * x * x * x + 1.4 * x * x;
};

/** Duration of the visual animation per weapon (slightly overlaps cooldown for snappy chaining). */
export function attackDuration(weapon: WeaponId, combo: number): number {
  switch (weapon) {
    case "fists": return combo === 2 ? 0.42 : 0.31;
    case "bat": return combo === 1 ? 0.5 : 0.46;
    case "knife": return combo === 2 ? 0.27 : 0.22;
    case "taser": return 0.36;
    case "pistol": return 0.22;
    case "shotgun": return 0.46;
    case "smg": return 0.13;
  }
}

/** Smooth 3-phase envelope: windup -> fast strike -> hold/follow-through -> return to 0. */
function strikePhases(u: number, windEnd: number, hitEnd: number, holdEnd: number) {
  const wind = u < windEnd
    ? easeInOutQuad(u / windEnd)
    : u < hitEnd
      ? 1 - easeOutCubic((u - windEnd) / (hitEnd - windEnd))
      : 0;
  const hit = u < windEnd
    ? 0
    : u < hitEnd
      ? easeOutBack((u - windEnd) / (hitEnd - windEnd))
      : u < holdEnd
        ? 1
        : 1 - easeInOutQuad((u - holdEnd) / Math.max(0.001, 1 - holdEnd));
  const follow = u < hitEnd
    ? 0
    : u < holdEnd
      ? easeOutCubic((u - hitEnd) / Math.max(0.001, holdEnd - hitEnd))
      : 1 - easeInOutQuad((u - holdEnd) / Math.max(0.001, 1 - holdEnd));
  return { wind, hit, follow };
}

/** Reset extra animation offsets that aren't overwritten every frame by poseRig. */
export function resetCombatOffsets(r: AnimRig) {
  r.body.rotation.z = 0;
  r.body.position.x = 0;
  r.body.position.z = 0;
  r.torso.rotation.set(0, 0, 0);
  r.head.rotation.set(0, 0, 0);
  r.armL.rotation.y = 0;
  r.armL.rotation.z = 0;
  r.armR.rotation.y = 0;
  r.armR.rotation.z = 0;
  if (r.weaponMesh) {
    r.weaponMesh.rotation.set(0, 0, 0);
    r.weaponMesh.position.set(0, -13.1, 0.85);
  }
}

/**
 * Correct weapon orientation inside `armR` so when `armR.rotation.x = -π/2` (pointing straight forward)
 * firearms aim horizontally along world forward instead of pointing skyward.
 */
function alignHandGunForward(r: AnimRig, extraPitch = 0, roll = 0, yaw = 0) {
  if (!r.weaponMesh) return;
  // Because armR is pitched -π/2 around X, armR local +Z becomes +Y and local -Y becomes +Z.
  // Rotating the held gun +π/2 around X re-aims its +Z barrel straight down the player's forward axis.
  r.weaponMesh.rotation.set(Math.PI * 0.48 + extraPitch, yaw, roll);
  r.weaponMesh.position.set(0, -13.2, -0.35);
}

/** Subtle ready/guard posture when holding a weapon or right after swinging. */
export function applyWeaponStance(r: AnimRig, weapon: WeaponId, stanceWeight: number, time: number) {
  const breath = Math.sin(time * 2.8) * 0.03;
  if (weapon === "fists") {
    if (stanceWeight <= 0.01) return;
    const w = clamp01(stanceWeight);
    // Angled street-boxer guard: fists raised near chin, slight bob.
    r.body.rotation.y += 0.24 * w;
    r.head.rotation.y -= 0.22 * w;
    r.body.rotation.x += 0.08 * w;
    r.armL.rotation.x = THREE.MathUtils.lerp(r.armL.rotation.x, -1.18 + breath, w);
    r.armL.rotation.y = THREE.MathUtils.lerp(r.armL.rotation.y, 0.34, w);
    r.armL.rotation.z = THREE.MathUtils.lerp(r.armL.rotation.z, 0.14, w);
    r.armR.rotation.x = THREE.MathUtils.lerp(r.armR.rotation.x, -1.05 - breath, w);
    r.armR.rotation.y = THREE.MathUtils.lerp(r.armR.rotation.y, -0.28, w);
    r.armR.rotation.z = THREE.MathUtils.lerp(r.armR.rotation.z, -0.1, w);
    return;
  }

  if (weapon === "bat") {
    const w = Math.max(0.55, clamp01(stanceWeight));
    // Bat rests angled across/over right shoulder ready to swing.
    r.armR.rotation.x = THREE.MathUtils.lerp(r.armR.rotation.x, -0.82 + breath, w);
    r.armR.rotation.y = THREE.MathUtils.lerp(r.armR.rotation.y, 0.25, w);
    r.armR.rotation.z = THREE.MathUtils.lerp(r.armR.rotation.z, 0.22, w);
    if (r.weaponMesh) {
      r.weaponMesh.rotation.set(0.35, -0.15, -0.22);
      r.weaponMesh.position.set(0, -13.1, 0.7);
    }
    if (stanceWeight > 0.05) {
      const s = clamp01(stanceWeight);
      r.body.rotation.y += 0.26 * s;
      r.head.rotation.y -= 0.24 * s;
      r.armL.rotation.x = THREE.MathUtils.lerp(r.armL.rotation.x, -0.95, s);
      r.armL.rotation.y = THREE.MathUtils.lerp(r.armL.rotation.y, 0.55, s);
    }
    return;
  }

  if (weapon === "knife") {
    const w = Math.max(0.45, clamp01(stanceWeight));
    r.armR.rotation.x = THREE.MathUtils.lerp(r.armR.rotation.x, -0.78 + breath, w);
    r.armR.rotation.y = THREE.MathUtils.lerp(r.armR.rotation.y, -0.18, w);
    r.armR.rotation.z = THREE.MathUtils.lerp(r.armR.rotation.z, 0.1, w);
    if (r.weaponMesh) {
      r.weaponMesh.rotation.set(0.65, 0, 0.12);
      r.weaponMesh.position.set(0, -13.1, 0.35);
    }
    if (stanceWeight > 0.05) {
      const s = clamp01(stanceWeight);
      r.armL.rotation.x = THREE.MathUtils.lerp(r.armL.rotation.x, -0.88, s);
      r.armL.rotation.y = THREE.MathUtils.lerp(r.armL.rotation.y, 0.28, s);
    }
    return;
  }

  // Ranged weapons: crisp aiming stance aligned forward along the player's heading.
  if (weapon === "shotgun") {
    r.body.rotation.y += 0.22;
    r.head.rotation.y -= 0.2;
    r.body.rotation.x += 0.06;
    r.armR.rotation.x = -Math.PI * 0.48 + breath * 0.6;
    r.armR.rotation.y = -0.22;
    r.armR.rotation.z = -0.05;
    r.armL.rotation.x = -Math.PI * 0.46 + breath * 0.6;
    r.armL.rotation.y = 0.52;
    r.armL.rotation.z = 0.12;
    alignHandGunForward(r, 0, 0, 0.04);
    return;
  }

  if (weapon === "smg") {
    // Street canted sideways Mac-10 aim
    r.body.rotation.y += 0.18;
    r.head.rotation.y -= 0.16;
    r.armR.rotation.x = -Math.PI * 0.49 + breath * 0.7;
    r.armR.rotation.y = -0.14;
    r.armR.rotation.z = -0.18;
    r.armL.rotation.x = THREE.MathUtils.lerp(r.armL.rotation.x, -0.58, 0.55);
    r.armL.rotation.y = 0.2;
    alignHandGunForward(r, 0, -0.42, 0.04);
    return;
  }

  // Pistol & Taser: crisp two-handed Weaver-style support on pistol, braced one-hand on taser
  r.body.rotation.y += 0.12;
  r.head.rotation.y -= 0.1;
  r.armR.rotation.x = -Math.PI * 0.49 + breath * 0.5;
  r.armR.rotation.y = weapon === "pistol" ? -0.2 : -0.08;
  r.armR.rotation.z = -0.04;
  if (weapon === "pistol") {
    r.armL.rotation.x = -Math.PI * 0.46 + breath * 0.5;
    r.armL.rotation.y = 0.46;
    r.armL.rotation.z = 0.14;
  }
  alignHandGunForward(r, 0, 0, weapon === "pistol" ? 0.08 : 0);
}

/** Apply active weapon attack animation on top of the walk/ready pose. */
export function applyAttackAnimation(r: AnimRig, anim: AttackState, baseYaw: number) {
  const u = clamp01(anim.elapsed / Math.max(0.01, anim.duration));
  const fwdX = Math.sin(baseYaw);
  const fwdZ = Math.cos(baseYaw);
  const step = (amount: number) => {
    // body is scaled by WORLD_AVATAR_SCALE inside root; body.position is in root (world) units.
    r.body.position.x += fwdX * amount;
    r.body.position.z += fwdZ * amount;
  };

  if (anim.weapon === "fists") {
    if (anim.combo === 0) {
      // Hit 0: Snappy LEFT JAB (off-hand armL shoots forward, armR guards chin)
      const { wind, hit } = strikePhases(u, 0.16, 0.42, 0.62);
      const twist = -0.22 * wind + 0.52 * hit;
      r.body.rotation.y += twist;
      r.head.rotation.y -= twist * 0.85;
      r.body.rotation.x += 0.18 * hit - 0.05 * wind;
      r.torso.rotation.z += -0.08 * hit;
      r.body.position.y += 0.5 * Math.sin(Math.min(1, u * 1.4) * Math.PI);
      step(3.4 * hit - 0.9 * wind);

      // Left arm jabs straight out
      r.armL.rotation.x = -0.95 + 0.55 * wind - 0.72 * hit;
      r.armL.rotation.y = 0.15 + 0.35 * hit;
      r.armL.rotation.z = 0.25 * wind - 0.12 * hit;
      // Right arm tucked tight in guard
      r.armR.rotation.x = -1.18 - 0.18 * hit;
      r.armR.rotation.y = -0.35;
      r.armR.rotation.z = -0.18;
      // Front lunge footwork
      r.legL.rotation.x += -0.26 * hit;
      r.legR.rotation.x += 0.34 * hit;
      return;
    }
    if (anim.combo === 1) {
      // Hit 1: Heavy RIGHT CROSS (deep shoulder coil -> explosive straight drive)
      const { wind, hit, follow } = strikePhases(u, 0.2, 0.46, 0.68);
      const twist = 0.55 * wind - 0.78 * hit - 0.12 * follow;
      r.body.rotation.y += twist;
      r.head.rotation.y -= twist * 0.88;
      r.body.rotation.x += -0.08 * wind + 0.26 * hit;
      r.torso.rotation.z += 0.12 * hit;
      r.body.position.y += 0.8 * Math.sin(u * Math.PI);
      step(4.8 * hit - 1.5 * wind);

      r.armR.rotation.x = -0.9 + 0.85 * wind - 0.82 * hit;
      r.armR.rotation.y = 0.45 * wind - 0.55 * hit;
      r.armR.rotation.z = 0.28 * wind - 0.15 * hit;
      // Off-hand pulls back for torque
      r.armL.rotation.x = -1.1 + 0.65 * hit;
      r.armL.rotation.y = 0.2 - 0.25 * hit;
      r.armL.rotation.z = -0.14 * hit;
      r.legR.rotation.x += -0.36 * hit + 0.18 * wind;
      r.legL.rotation.x += 0.42 * hit;
      return;
    }
    // Hit 2: Big HAYMAKER / UPPERCUT HOOK (crouch wind-up -> sweeping upward smash + hop!)
    const { wind, hit, follow } = strikePhases(u, 0.26, 0.54, 0.76);
    const twist = 0.82 * wind - 0.96 * hit - 0.18 * follow;
    r.body.rotation.y += twist;
    r.head.rotation.y -= twist * 0.82;
    r.body.rotation.x += 0.22 * wind - 0.12 * hit;
    r.body.rotation.z += -0.14 * wind + 0.16 * hit;
    r.body.position.y += -1.3 * wind + 2.4 * Math.max(0, Math.sin(clamp01((u - 0.2) / 0.55) * Math.PI));
    step(5.6 * hit - 2.0 * wind);

    // Wide uppercut arc sweeping low-right -> high-left across chin
    r.armR.rotation.x = -0.35 + 0.95 * wind - 2.05 * hit;
    r.armR.rotation.y = 0.78 * wind - 0.95 * hit;
    r.armR.rotation.z = 0.82 * wind - 0.48 * hit;
    r.armL.rotation.x = -0.8 + 0.95 * hit;
    r.armL.rotation.z = -0.35 * hit;
    r.legL.rotation.x += 0.48 * hit;
    r.legR.rotation.x += -0.45 * hit;
    return;
  }

  if (anim.weapon === "bat") {
    if (anim.combo === 0) {
      // Forehand two-handed horizontal slugger home-run sweep (R -> L)
      const { wind, hit, follow } = strikePhases(u, 0.28, 0.54, 0.78);
      const twist = 0.95 * wind - 1.15 * hit - 0.2 * follow;
      r.body.rotation.y += twist;
      r.head.rotation.y -= twist * 0.8;
      r.body.rotation.x += -0.14 * wind + 0.24 * hit;
      r.body.rotation.z += -0.1 * wind + 0.12 * hit;
      r.body.position.y += -0.8 * wind + 1.2 * Math.sin(clamp01((u - 0.22) / 0.5) * Math.PI);
      step(5.2 * hit - 2.2 * wind);

      r.armR.rotation.x = -1.45 - 0.3 * wind - 0.18 * hit;
      r.armR.rotation.y = 1.05 * wind - 1.32 * hit;
      r.armR.rotation.z = 0.65 * wind - 0.42 * hit;
      // Left arm reaches across to grip handle together
      r.armL.rotation.x = -1.35 - 0.2 * wind;
      r.armL.rotation.y = 1.15 * wind - 0.35 * hit;
      r.armL.rotation.z = 0.45 * wind - 0.5 * hit;
      if (r.weaponMesh) {
        // Lay the bat horizontal along the sweep plane with snappy wrist whip
        r.weaponMesh.rotation.set(Math.PI * 0.48, 0.45 * wind - 0.65 * hit, -Math.PI * 0.45);
        r.weaponMesh.position.set(0, -13.1, -0.2);
      }
      r.legR.rotation.x += 0.3 * wind - 0.42 * hit;
      r.legL.rotation.x += -0.2 * wind + 0.45 * hit;
      return;
    }
    // Combo 1: Heavy overhead diagonal smash (High -> Low-Right)
    const { wind, hit, follow } = strikePhases(u, 0.3, 0.56, 0.78);
    const twist = -0.35 * wind + 0.62 * hit + 0.1 * follow;
    r.body.rotation.y += twist;
    r.head.rotation.y -= twist * 0.8;
    r.body.rotation.x += -0.26 * wind + 0.36 * hit;
    r.body.position.y += 1.5 * wind - 0.8 * hit;
    step(5.8 * hit - 1.8 * wind);

    r.armR.rotation.x = -2.75 * wind + (-0.65) * hit - 0.2 * follow;
    r.armR.rotation.y = -0.45 * wind + 0.35 * hit;
    r.armR.rotation.z = -0.25 * wind + 0.2 * hit;
    r.armL.rotation.x = -2.55 * wind + (-0.7) * hit;
    r.armL.rotation.y = 0.45;
    r.armL.rotation.z = 0.28;
    if (r.weaponMesh) {
      r.weaponMesh.rotation.set(Math.PI * 0.28 + 0.75 * hit, 0, -0.25);
      r.weaponMesh.position.set(0, -13.1, 0.1);
    }
    r.legL.rotation.x += -0.35 * hit;
    r.legR.rotation.x += 0.45 * hit;
    return;
  }

  if (anim.weapon === "knife") {
    if (anim.combo === 0) {
      // Fast diagonal slash (R -> L)
      const { wind, hit } = strikePhases(u, 0.15, 0.42, 0.65);
      const twist = 0.45 * wind - 0.68 * hit;
      r.body.rotation.y += twist;
      r.head.rotation.y -= twist * 0.85;
      r.body.rotation.x += 0.18 * hit;
      step(3.2 * hit - 0.7 * wind);
      r.armR.rotation.x = -1.65 * wind + (-1.15) * hit;
      r.armR.rotation.y = 0.85 * wind - 1.1 * hit;
      r.armR.rotation.z = 0.55 * wind - 0.42 * hit;
      r.armL.rotation.x = -0.85 + 0.45 * hit;
      if (r.weaponMesh) {
        r.weaponMesh.rotation.set(Math.PI * 0.5, -0.45 * hit, -0.75);
        r.weaponMesh.position.set(0, -13.1, -0.2);
      }
      return;
    }
    if (anim.combo === 1) {
      // Rapid reverse backhand slash (L -> R)
      const { wind, hit } = strikePhases(u, 0.15, 0.42, 0.65);
      const twist = -0.58 * wind + 0.66 * hit;
      r.body.rotation.y += twist;
      r.head.rotation.y -= twist * 0.85;
      r.body.rotation.x += 0.18 * hit;
      step(3.4 * hit - 0.6 * wind);
      r.armR.rotation.x = -1.25 - 0.35 * hit;
      r.armR.rotation.y = -0.95 * wind + 1.05 * hit;
      r.armR.rotation.z = -0.45 * wind + 0.65 * hit;
      r.armL.rotation.x = -1.05;
      r.armL.rotation.y = 0.35;
      if (r.weaponMesh) {
        r.weaponMesh.rotation.set(Math.PI * 0.5, 0.45 * hit, 0.85);
        r.weaponMesh.position.set(0, -13.1, -0.2);
      }
      return;
    }
    // Combo 2: Forward lunge thrust (SHANK!)
    const { wind, hit } = strikePhases(u, 0.18, 0.44, 0.68);
    const twist = 0.48 * wind - 0.72 * hit;
    r.body.rotation.y += twist;
    r.head.rotation.y -= twist * 0.88;
    r.body.rotation.x += 0.32 * hit;
    r.body.position.y += -0.9 * hit;
    step(5.4 * hit - 1.4 * wind);
    r.armR.rotation.x = -0.45 + 0.85 * wind - 1.25 * hit;
    r.armR.rotation.y = 0.25 * wind - 0.32 * hit;
    r.armR.rotation.z = -0.1 * hit;
    r.armL.rotation.x = -0.55 + 0.75 * hit;
    r.legR.rotation.x += -0.45 * hit;
    r.legL.rotation.x += 0.48 * hit;
    if (r.weaponMesh) {
      r.weaponMesh.rotation.set(Math.PI * 0.5, 0, 0);
      r.weaponMesh.position.set(0, -13.4, -0.4);
    }
    return;
  }

  // Ranged recoil animations (stacked cleanly over the forward firearm stance)
  const kick = u < 0.16 ? easeOutCubic(u / 0.16) : 1 - easeInOutQuad((u - 0.16) / 0.84);
  if (anim.weapon === "shotgun") {
    // Punchy two-handed double-barrel recoil with both hands staying braced
    r.body.rotation.x -= 0.19 * kick;
    r.head.rotation.x += 0.12 * kick;
    r.body.rotation.y += 0.1 * kick;
    step(-2.4 * kick);
    r.armR.rotation.x -= 0.36 * kick;
    r.armL.rotation.x -= 0.35 * kick;
    r.armL.rotation.y = 0.44;
    r.legL.rotation.x += 0.16 * kick;
    r.legR.rotation.x -= 0.16 * kick;
    alignHandGunForward(r, -0.16 * kick, 0, 0.04);
  } else if (anim.weapon === "pistol") {
    // Crisp controlled upward muzzle flip
    r.body.rotation.x -= 0.08 * kick;
    step(-0.9 * kick);
    r.armR.rotation.x -= 0.25 * kick;
    r.armL.rotation.x -= 0.24 * kick;
    r.armL.rotation.y = 0.4;
    alignHandGunForward(r, -0.15 * kick, 0, 0.08);
  } else if (anim.weapon === "smg") {
    // Rapid cyclic recoil jitter with sideways tilt
    const jitter = Math.sin(u * Math.PI * 3) * 0.07 * kick;
    r.body.rotation.x -= 0.06 * kick;
    step(-0.6 * kick);
    r.armR.rotation.x -= 0.18 * kick;
    r.armR.rotation.y += jitter;
    alignHandGunForward(r, -0.12 * kick, -0.42 + jitter * 1.2, 0.04);
  } else if (anim.weapon === "taser") {
    // High-frequency electric discharge jolt
    const buzz = Math.sin(u * Math.PI * 10) * 0.07 * (1 - u);
    r.body.rotation.x -= 0.06 * kick;
    step(-0.6 * kick);
    r.armR.rotation.x -= 0.18 * kick + buzz;
    r.armR.rotation.y += buzz * 0.9;
    alignHandGunForward(r, buzz * 0.6, 0, 0);
  }
}

/** Descriptor for the glowing melee swipe crescent spawned at the strike apex. */
export function meleeSlashSpec(weapon: WeaponId, combo: number): SlashArcSpec | null {
  if (weapon === "fists") {
    if (combo === 2) {
      return {
        color: "#fbbf24", coreColor: "#fef3c7",
        radius: 10.5, thickness: 3.4, arcLength: Math.PI * 0.7,
        tiltX: -0.52, tiltZ: 0.68, height: 12.2, forward: 2.8,
        startYaw: 0.85, sweepYaw: -1.75, duration: 0.18,
      };
    }
    return {
      color: "#fde68a", coreColor: "#ffffff",
      radius: 8.6, thickness: 2.4, arcLength: Math.PI * 0.4,
      tiltX: 0.1, tiltZ: combo === 0 ? -0.24 : 0.24, height: 12.6, forward: 4.5,
      startYaw: combo === 0 ? -0.4 : 0.4, sweepYaw: combo === 0 ? 0.8 : -0.8, duration: 0.13,
    };
  }
  if (weapon === "bat") {
    if (combo === 0) {
      return {
        color: "#cbd5e1", coreColor: "#ffffff",
        radius: 15.8, thickness: 4.8, arcLength: Math.PI * 0.88,
        tiltX: 0.08, tiltZ: 0.14, height: 12.6, forward: 2.5,
        startYaw: 1.15, sweepYaw: -2.35, duration: 0.2,
      };
    }
    return {
      color: "#e2e8f0", coreColor: "#ffffff",
      radius: 15.2, thickness: 4.5, arcLength: Math.PI * 0.82,
      tiltX: 0.14, tiltZ: -1.16, height: 13.6, forward: 3.2,
      startYaw: -0.9, sweepYaw: 1.9, duration: 0.2,
    };
  }
  if (weapon === "knife") {
    if (combo === 2) {
      return {
        color: "#67e8f9", coreColor: "#ffffff",
        radius: 10.2, thickness: 2.1, arcLength: Math.PI * 0.32,
        tiltX: 0.05, tiltZ: 1.48, height: 12.2, forward: 5.2,
        startYaw: -0.18, sweepYaw: 0.36, duration: 0.12,
      };
    }
    return {
      color: "#a5f3fc", coreColor: "#ffffff",
      radius: 12.2, thickness: 2.6, arcLength: Math.PI * 0.74,
      tiltX: 0.1, tiltZ: combo === 0 ? 0.44 : -0.46, height: 12.6, forward: 3.4,
      startYaw: combo === 0 ? 0.88 : -0.88, sweepYaw: combo === 0 ? -1.8 : 1.8, duration: 0.14,
    };
  }
  return null;
}

/** Brief hit-flinch / stagger animation applied to NPCs when their HP drops. */
export function applyHitFlinch(r: AnimRig, hitTimer: number, hitDirSign: number) {
  if (hitTimer <= 0) return;
  const k = Math.sin(clamp01(hitTimer / 0.28) * Math.PI);
  r.body.rotation.x -= 0.42 * k;
  r.body.rotation.z += 0.22 * hitDirSign * k;
  r.body.rotation.y += 0.32 * hitDirSign * k;
  r.head.rotation.x -= 0.25 * k;
  r.armL.rotation.x -= 0.65 * k;
  r.armR.rotation.x -= 0.65 * k;
  r.armL.rotation.z -= 0.42 * k;
  r.armR.rotation.z += 0.42 * k;
  r.body.position.y += 0.9 * k;
}

/** Quick firing/lunge pose when a cop or mugger attacks. */
export function applyNpcAttackPose(r: AnimRig, timer: number, isCop: boolean) {
  if (timer <= 0) return;
  const u = 1 - clamp01(timer / 0.32);
  const k = Math.sin(u * Math.PI);
  if (isCop) {
    r.armR.rotation.x = -Math.PI * 0.48 - 0.32 * k;
    r.armL.rotation.x = -Math.PI * 0.44 - 0.2 * k;
    r.body.rotation.x -= 0.1 * k;
  } else {
    r.body.rotation.y -= 0.45 * k;
    r.body.rotation.x += 0.22 * k;
    r.armR.rotation.x = -1.6 * k;
    r.armR.rotation.y = -0.4 * k;
  }
}
