import * as THREE from "three";
import { WORLD_AVATAR_SCALE } from "./avatar-scale";
import type { AnimRig } from "./combat-anim";
import type { HidingSpot } from "./hiding";

export interface DigAnimState {
  serial: number;
  binId: number;
  kind: "can" | "dumpster";
  binX: number;
  binY: number;
  startX: number;
  startY: number;
  elapsed: number;
  duration: number;
  /** True if the player started walking away mid-dig; character pose stops while bin settles. */
  detached: boolean;
  /** Periodic particle burst tracker. */
  nextBurstAt: number;
}

export interface HideAnimState {
  phase: "enter" | "idle" | "exit";
  spot: HidingSpot;
  binId: number | null;
  /** Player world position before diving in (or target when exiting). */
  fromX: number;
  fromY: number;
  elapsed: number;
  duration: number;
  nextRustleAt: number;
  /** Remembered facing toward/out of the spot (Three.js rig yaw). */
  yaw: number;
}

/** Synchronized container rattle, squash-and-stretch, and lid motion. */
export interface BinMotion {
  binId: number;
  kind: "can" | "dumpster";
  x: number;
  y: number;
  /** Base dumpster yaw (0 or π/2); ignored for round cans. */
  baseYaw: number;
  tiltX: number;
  tiltZ: number;
  bounceY: number;
  scaleXZ: number;
  scaleY: number;
  /** 0 = closed, 1 = wide open (hinged flap for dumpster, popped cap for trash can). */
  lidOpen: number;
  /** Extra upward offset for popped trash can lid (world units). */
  lidLift: number;
  /** Sideways tilt for popped trash can lid (radians). */
  lidTilt: number;
  /** Sideways horizontal shift for popped trash can lid (world units). */
  lidOffsetX: number;
}

export interface ActionAnimResult {
  /** Whether the player root should be visible (ignoring first-person flag). */
  playerVisible: boolean;
  /** Vertical crouch offset for first-person camera feel (world units, negative = lower). */
  firstPersonDip: number;
  /** Optional world-space bin rattle + lid motion to apply this frame. */
  binMotion: BinMotion | null;
  /** Optional continuous rustle burst signal for renderer particles. */
  emitDust?: { x: number; y: number; z: number; count: number; leafy?: boolean };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeInOutQuad = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
};
const easeInQuad = (t: number) => clamp01(t) ** 2;

export const DIG_CAN_DURATION = 0.96;
export const DIG_DUMPSTER_DURATION = 1.28;
export const HIDE_ENTER_DURATION = 0.38;
export const HIDE_EXIT_DURATION = 0.34;

/** Interaction kinds that play a short full-body animation on the player rig. */
export type ActionKind =
  | "pickpocket" | "curb" | "enterCar" | "exitCar"
  | "hotwireStart" | "hotwireDone" | "breakinStart" | "heistLoot"
  | "eat" | "buy" | "useMeth" | "heal"
  | "chop" | "storeVehicle" | "modCar" | "bribe" | "wrap" | "talk";

export interface ActionAnimState {
  kind: ActionKind;
  elapsed: number;
  duration: number;
}

/** How long each interaction animation plays (seconds). */
export const ACTION_ANIM_DURATION: Record<ActionKind, number> = {
  pickpocket: 1.1, curb: 1.0, enterCar: 0.7, exitCar: 0.7,
  hotwireStart: 0.5, hotwireDone: 0.8, breakinStart: 0.6, heistLoot: 0.9,
  eat: 1.25, buy: 0.9, useMeth: 1.2, heal: 1.2,
  chop: 1.1, storeVehicle: 0.9, modCar: 1.0, bribe: 1.3, wrap: 0.8, talk: 1.0,
};

/** Instant transitions that should keep playing even if the player moves right after. */
const INSTANT_KINDS: ActionKind[] = ["enterCar", "exitCar", "wrap", "hotwireDone"];

export function actionSurvivesMove(kind: ActionKind): boolean {
  return INSTANT_KINDS.includes(kind);
}

/** Minimal bot state needed for ambient poses (wave, dig mime, flee). Down pose comes from poseRig. */
export interface BotPoseState {
  mode: "wander" | "idle" | "dig" | "flee" | "down";
  waveT: number;
  actionT: number;
}

/** Rookie bot life: friendly waves, trash-digging mime, nervous flee flail. */
export function applyBotPose(r: AnimRig, bot: BotPoseState, time: number) {
  if (bot.waveT > 0) {
    const k = Math.sin(Math.min(1, bot.waveT / 1.4) * Math.PI);
    r.armR.rotation.x = -2.5 * k;
    r.armR.rotation.z = -0.35 * k + Math.sin(time * 10) * 0.25 * k;
    r.head.rotation.y = Math.sin(time * 3) * 0.2 * k;
    r.body.rotation.x = -0.06 * k;
    return;
  }
  if (bot.mode === "dig") {
    const rummage = Math.sin(time * 13);
    r.body.rotation.x = 0.72;
    r.body.position.y = -2.4 + Math.abs(rummage) * 0.4;
    r.head.rotation.x = 0.35;
    r.armL.rotation.x = -1.1 + rummage * 0.35;
    r.armR.rotation.x = -1.1 - rummage * 0.35;
    r.legL.rotation.x = -0.35;
    r.legR.rotation.x = 0.3;
    return;
  }
  if (bot.mode === "flee") {
    const pump = Math.sin(time * 16);
    r.body.rotation.x = 0.22;
    r.armL.rotation.x = pump * 0.9;
    r.armR.rotation.x = -pump * 0.9;
    r.head.rotation.y = Math.sin(time * 5) * 0.4;
    return;
  }
  // idle/wander: easy sway, drifting gaze
  r.body.rotation.z = Math.sin(time * 1.8) * 0.02;
  r.head.rotation.y = Math.sin(time * 0.7) * 0.25;
}

const easeOutBackSmall = (t: number) => {
  const x = clamp01(t) - 1;
  return 1 + 2.2 * x * x * x + 1.2 * x * x;
};

/**
 * Apply a one-shot interaction animation to the player rig.
 * `u` is normalized progress 0..1. Assumes resetCombatOffsets() ran first.
 */
export function applyActionPose(r: AnimRig, kind: ActionKind, u: number, time: number) {
  const c = clamp01(u);
  switch (kind) {
    case "pickpocket": {
      // Sneaky crouch, careful reach, quick snatch back!
      const reach = c < 0.45 ? easeInOutQuad(c / 0.45) : c < 0.62 ? 1 : 1 - easeOutCubic((c - 0.62) / 0.38);
      const snatch = c > 0.55 ? Math.sin(clamp01((c - 0.55) / 0.45) * Math.PI) : 0;
      r.body.position.y = -3.4 * reach;
      r.body.rotation.x = 0.42 * reach;
      r.body.rotation.y += 0.3 * reach;
      r.head.rotation.x = 0.2 * reach;
      r.armR.rotation.x = -0.5 - 0.85 * reach + 0.9 * snatch;
      r.armR.rotation.y = -0.3 * reach;
      r.armL.rotation.x = -0.4 - 0.3 * reach;
      r.armL.rotation.z = 0.3 * reach;
      r.legL.rotation.x = -0.55 * reach;
      r.legR.rotation.x = 0.5 * reach;
      return;
    }
    case "curb": {
      // Bend down, grab with both hands, hoist up triumphantly!
      const bend = c < 0.4 ? easeInOutQuad(c / 0.4) : c < 0.62 ? 1 : 1 - easeOutCubic((c - 0.62) / 0.38);
      const lift = c > 0.55 ? easeOutBackSmall((c - 0.55) / 0.45) : 0;
      r.body.position.y = -4.2 * bend + 1.6 * lift;
      r.body.rotation.x = 0.85 * bend - 0.25 * lift;
      r.head.rotation.x = 0.3 * bend;
      r.armL.rotation.x = -0.4 - 1.1 * bend + 0.9 * lift;
      r.armR.rotation.x = -0.4 - 1.1 * bend + 0.9 * lift;
      r.armL.rotation.z = 0.15;
      r.armR.rotation.z = -0.15;
      r.legL.rotation.x = -0.4 * bend;
      r.legR.rotation.x = 0.35 * bend;
      return;
    }
    case "enterCar":
    case "exitCar": {
      // Swing a leg, duck the head, slide in (or hop out and straighten up).
      const k = kind === "enterCar" ? c : 1 - c;
      const e = easeInOutQuad(k);
      r.body.position.y = -2.2 * Math.sin(k * Math.PI);
      r.body.rotation.x = 0.3 * e;
      r.body.rotation.y += (kind === "enterCar" ? 0.5 : -0.5) * Math.sin(k * Math.PI);
      r.head.rotation.x = 0.35 * e;
      const legSwing = Math.sin(k * Math.PI);
      r.legL.rotation.x = -0.9 * legSwing;
      r.legR.rotation.x = 0.4 * legSwing;
      r.armL.rotation.x = -0.5 * e;
      r.armR.rotation.x = -0.7 * e;
      return;
    }
    case "hotwireStart":
    case "breakinStart": {
      // Drop to a knee and start working the lock.
      const e = easeInOutQuad(Math.min(1, c * 1.6));
      r.body.position.y = -4.5 * e;
      r.body.rotation.x = 0.5 * e;
      r.head.rotation.x = 0.3 * e;
      r.armL.rotation.x = -1.2 * e + Math.sin(time * 22) * 0.15 * e;
      r.armR.rotation.x = -1.2 * e - Math.sin(time * 22) * 0.15 * e;
      r.legL.rotation.x = -0.9 * e;
      r.legR.rotation.x = 0.7 * e;
      return;
    }
    case "hotwireDone": {
      // Triumphant key-turn + fist pump!
      const pump = Math.sin(c * Math.PI);
      r.body.position.y = 1.2 * pump;
      r.body.rotation.x = -0.12 * pump;
      r.head.rotation.x = -0.25 * pump;
      r.armR.rotation.x = -2.4 * pump;
      r.armR.rotation.z = -0.3 * pump;
      r.armL.rotation.x = -0.6 * pump;
      r.legL.rotation.x = -0.2 * pump;
      return;
    }
    case "heistLoot": {
      // Quick grab-and-stash into the bag.
      const grab = c < 0.4 ? easeOutCubic(c / 0.4) : c < 0.6 ? 1 : 1 - easeInOutQuad((c - 0.6) / 0.4);
      const stash = c > 0.5 ? Math.sin(clamp01((c - 0.5) / 0.5) * Math.PI) : 0;
      r.body.rotation.x = 0.55 * grab - 0.2 * stash;
      r.body.position.y = -2.4 * grab + 0.8 * stash;
      r.head.rotation.x = 0.3 * grab;
      r.armR.rotation.x = -1.5 * grab + 0.7 * stash;
      r.armL.rotation.x = -0.9 * grab - 0.5 * stash;
      r.armL.rotation.z = 0.4 * stash;
      r.legL.rotation.x = -0.4 * grab;
      r.legR.rotation.x = 0.35 * grab;
      return;
    }
    case "eat":
    case "heal": {
      // Hungry munching: hand to mouth, happy chew, satisfied pat!
      const munch = Math.sin(c * Math.PI * 5) * Math.sin(c * Math.PI);
      const rub = c > 0.7 ? Math.sin(clamp01((c - 0.7) / 0.3) * Math.PI) : 0;
      r.head.rotation.x = 0.22 + munch * 0.1;
      r.body.rotation.x = 0.1;
      r.armR.rotation.x = -1.9 + munch * 0.28 - 0.4 * rub;
      r.armR.rotation.y = -0.35;
      r.armL.rotation.x = -0.5 - 0.9 * rub;
      r.armL.rotation.y = 0.5 * rub;
      r.body.position.y = 0.5 * Math.abs(munch);
      return;
    }
    case "buy":
    case "talk": {
      // Friendly handoff nod: extend hand, shake, nod.
      const out = c < 0.35 ? easeOutCubic(c / 0.35) : c < 0.6 ? 1 : 1 - easeInOutQuad((c - 0.6) / 0.4);
      const nod = c > 0.55 ? Math.sin(clamp01((c - 0.55) / 0.45) * Math.PI * 2) * 0.5 + 0.5 : 0;
      r.armR.rotation.x = -1.1 * out;
      r.armR.rotation.y = -0.25 * out;
      r.head.rotation.x = 0.28 * nod;
      r.body.rotation.x = 0.1 * nod;
      r.body.rotation.y += 0.15 * out;
      r.armL.rotation.x = -0.3 * out;
      return;
    }
    case "useMeth": {
      // Sniff, shiver, then buzzy wide-eyed surge!
      const sniff = c < 0.35 ? Math.sin((c / 0.35) * Math.PI) : 0;
      const surge = c > 0.4 ? easeOutBackSmall((c - 0.4) / 0.6) : 0;
      r.head.rotation.x = -0.3 * sniff + 0.15 * surge;
      r.armR.rotation.x = -1.7 * sniff - 0.3 * surge;
      r.body.rotation.x = -0.15 * surge + 0.1 * sniff;
      r.body.position.y = 1.4 * surge + Math.sin(time * 26) * 0.5 * surge;
      r.body.rotation.z = Math.sin(time * 30) * 0.03 * surge;
      r.armL.rotation.x = -0.4 * surge;
      r.armR.rotation.z = -0.2 * surge;
      r.legL.rotation.x = -0.15 * surge;
      return;
    }
    case "chop": {
      // Cash-counting celebration: fan the bills, throw hands up!
      const count = c < 0.5 ? Math.sin((c / 0.5) * Math.PI * 3) * 0.5 + 0.5 : 0;
      const cheer = c > 0.5 ? easeOutBackSmall((c - 0.5) / 0.5) : 0;
      r.armL.rotation.x = -1.0 * count - 2.3 * cheer;
      r.armR.rotation.x = -1.0 * count - 2.3 * cheer;
      r.armL.rotation.z = 0.3 * cheer + 0.15 * count;
      r.armR.rotation.z = -0.3 * cheer - 0.15 * count;
      r.head.rotation.x = -0.3 * cheer + 0.15 * count;
      r.body.position.y = 2.0 * cheer;
      r.body.rotation.x = -0.15 * cheer;
      return;
    }
    case "storeVehicle": {
      // Toss the keys, pat the roof, step back proudly.
      const toss = c < 0.4 ? Math.sin((c / 0.4) * Math.PI) : 0;
      const pat = c > 0.45 && c < 0.75 ? Math.sin(((c - 0.45) / 0.3) * Math.PI * 2) : 0;
      r.armR.rotation.x = -1.6 * toss - 0.9 * pat;
      r.armR.rotation.z = -0.3 * toss;
      r.body.rotation.y += 0.4 * pat;
      r.head.rotation.y = 0.3 * pat;
      r.body.position.y = 0.6 * Math.abs(pat);
      return;
    }
    case "modCar": {
      // Crouch to inspect the ride, run a hand along the paint, approving nod.
      const crouch = c < 0.3 ? easeInOutQuad(c / 0.3) : c < 0.7 ? 1 : 1 - easeInOutQuad((c - 0.7) / 0.3);
      const stroke = c > 0.3 && c < 0.7 ? Math.sin(((c - 0.3) / 0.4) * Math.PI * 2) : 0;
      const nod = c > 0.72 ? Math.sin(clamp01((c - 0.72) / 0.28) * Math.PI * 2) * 0.5 + 0.5 : 0;
      r.body.position.y = -3.8 * crouch;
      r.body.rotation.x = 0.45 * crouch;
      r.head.rotation.x = 0.25 * crouch + 0.25 * nod;
      r.armR.rotation.x = -1.3 * crouch + 0.35 * stroke;
      r.armR.rotation.z = -0.2 * crouch;
      r.legL.rotation.x = -0.7 * crouch;
      r.legR.rotation.x = 0.55 * crouch;
      return;
    }
    case "bribe": {
      // Sly look-around, slip the cash, relieved exhale!
      const sneak = c < 0.4 ? easeInOutQuad(c / 0.4) : c < 0.65 ? 1 : 1 - easeOutCubic((c - 0.65) / 0.35);
      const slip = c > 0.35 && c < 0.65 ? 1 : 0;
      const relief = c > 0.65 ? Math.sin(clamp01((c - 0.65) / 0.35) * Math.PI) : 0;
      r.head.rotation.y = Math.sin(c * Math.PI * 2.5) * 0.55 * sneak;
      r.body.rotation.x = 0.3 * sneak - 0.12 * relief;
      r.body.position.y = -1.6 * sneak + 0.8 * relief;
      r.armR.rotation.x = -0.7 * sneak - 0.6 * slip;
      r.armR.rotation.y = -0.4 * slip;
      r.armL.rotation.x = -0.4 * sneak;
      r.legL.rotation.x = -0.3 * sneak;
      r.legR.rotation.x = 0.25 * sneak;
      return;
    }
    case "wrap": {
      // Dizzy swirl through the city fold!
      const spin = easeInOutQuad(c);
      r.body.rotation.y += spin * Math.PI * 2;
      r.body.position.y = Math.sin(c * Math.PI) * 6;
      r.body.rotation.x = Math.sin(c * Math.PI) * 0.35;
      r.armL.rotation.z = 1.2 * Math.sin(c * Math.PI);
      r.armR.rotation.z = -1.2 * Math.sin(c * Math.PI);
      r.head.rotation.y = Math.sin(c * Math.PI * 2) * 0.4;
      return;
    }
  }
}

/** Looping pose while hotwiring or prying a break-in (ongoing engine states). */
export function applyOngoingActionPose(r: AnimRig, which: "hotwire" | "breaking", time: number) {
  if (which === "hotwire") {
    const fiddle = Math.sin(time * 24);
    const fiddleAlt = Math.sin(time * 24 + Math.PI);
    r.body.position.y = -4.2;
    r.body.rotation.x = 0.52;
    r.head.rotation.x = 0.34;
    r.armL.rotation.x = -1.25 + fiddle * 0.22;
    r.armR.rotation.x = -1.25 + fiddleAlt * 0.22;
    r.legL.rotation.x = -0.85;
    r.legR.rotation.x = 0.65;
    return;
  }
  const pry = Math.sin(time * 9);
  r.body.position.y = -2.6 + Math.abs(pry) * 0.7;
  r.body.rotation.x = 0.62 + pry * 0.12;
  r.body.rotation.y += 0.25;
  r.head.rotation.x = 0.3;
  r.armL.rotation.x = -1.5 + pry * 0.3;
  r.armR.rotation.x = -1.5 - pry * 0.3;
  r.legL.rotation.x = -0.5;
  r.legR.rotation.x = 0.45;
}

/** Low-energy readable body language: slump scales as tweak drains toward 0. */
export function applyLowEnergyPose(r: AnimRig, tweak: number, time: number, moving: boolean) {
  const low = clamp01((25 - tweak) / 25);
  if (low <= 0) return;
  const shiver = tweak <= 8 ? Math.sin(time * 31) * 0.022 * (1 - tweak / 8) : 0;
  const breathe = Math.sin(time * (moving ? 7 : 4.6)) * (0.35 + 0.65 * low);
  r.body.rotation.x += 0.17 * low;
  r.body.rotation.z += shiver;
  r.head.rotation.x += 0.3 * low;
  r.head.rotation.y += Math.sin(time * 1.7) * 0.06 * low;
  r.torso.rotation.z += shiver * 0.6;
  // Arms hang heavy, hands barely lift while moving.
  r.armL.rotation.x += 0.35 * low;
  r.armR.rotation.x += 0.35 * low;
  r.armL.rotation.z += 0.1 * low;
  r.armR.rotation.z += -0.1 * low;
  r.body.position.y += breathe * (moving ? 0.9 : 0.55) * (0.4 + 0.6 * low) - 1.1 * low;
}

export function dumpsterBaseYaw(binId: number): number {
  return binId % 2 ? 0 : Math.PI / 2;
}

/**
 * Compute & apply a scavenging dig animation to the player rig and return
 * synced bin wobble / lid motion.
 */
export function applyDigAnimation(
  r: AnimRig,
  root: THREE.Group,
  dig: DigAnimState,
  groundY: number,
  playerX: number,
  playerY: number,
): ActionAnimResult {
  const u = clamp01(dig.elapsed / Math.max(0.01, dig.duration));
  const dx = dig.binX - playerX;
  const dz = dig.binY - playerY;
  const distToBin = Math.hypot(dx, dz);
  const faceYaw = distToBin > 0.5 ? Math.atan2(dx, dz) : r.body.rotation.y;
  const baseYaw = dig.kind === "dumpster" ? dumpsterBaseYaw(dig.binId) : 0;

  // Always reset body scale back to standard before applying offsets.
  r.body.scale.setScalar(WORLD_AVATAR_SCALE);

  if (dig.kind === "can") {
    // Phases: 0..0.18 pop lid -> 0.18..0.78 frantic two-hand rummage -> 0.78..1 stand up & loot toss
    const inW = u < 0.18 ? easeInOutQuad(u / 0.18) : u < 0.78 ? 1 : 1 - easeInOutQuad((u - 0.78) / 0.22);
    const rummage = u >= 0.14 && u <= 0.82 ? Math.sin(clamp01((u - 0.14) / 0.68) * Math.PI) : 0;
    const rapid = Math.sin(dig.elapsed * 28);
    const rapidAlt = Math.sin(dig.elapsed * 28 + Math.PI);
    const celebrate = u > 0.72 ? Math.sin(clamp01((u - 0.72) / 0.28) * Math.PI) : 0;

    if (!dig.detached) {
      r.body.rotation.y = faceYaw + rapid * 0.12 * rummage;
      // Stand at ~11.5 units from can center so leaning forward puts hands right inside the rim
      const desiredDist = 11.5;
      const offsetDist = THREE.MathUtils.clamp(distToBin - desiredDist, -5, 6) * inW;
      r.body.position.x = Math.sin(faceYaw) * offsetDist;
      r.body.position.z = Math.cos(faceYaw) * offsetDist;
      // Keep feet planted above the ground while pitching forward over the can
      r.body.position.y = 0.25 + Math.abs(rapid) * 0.35 * rummage + 0.8 * celebrate;
      r.body.rotation.x = 0.54 * inW + Math.sin(dig.elapsed * 14) * 0.08 * rummage - 0.08 * celebrate;
      r.body.rotation.z = rapid * 0.07 * rummage;
      r.torso.rotation.z = -rapid * 0.09 * rummage;
      r.head.rotation.x = 0.42 * inW - 0.22 * celebrate;
      r.head.rotation.y = rapid * 0.18 * rummage;

      // Lid flick on phase 1, alternating scooping arms straight down into can on phase 2, loot lift on phase 3
      const flick = u < 0.2 ? Math.sin((u / 0.2) * Math.PI) : 0;
      r.armL.rotation.x = -0.82 * inW + rapid * 0.36 * rummage - 0.55 * flick;
      r.armL.rotation.y = 0.2 * inW + rapid * 0.14 * rummage;
      r.armL.rotation.z = 0.12 * inW;
      r.armR.rotation.x = -0.82 * inW + rapidAlt * 0.38 * rummage - 1.45 * celebrate;
      r.armR.rotation.y = -0.2 * inW + rapidAlt * 0.14 * rummage - 0.25 * celebrate;
      r.armR.rotation.z = -0.12 * inW + 0.25 * celebrate;

      // Counter-rotate legs partially so feet stay planted on the sidewalk while leaning forward
      r.legL.rotation.x = -0.52 * inW;
      r.legR.rotation.x = -0.22 * inW;
      root.position.set(playerX, groundY, playerY);
    }

    // Popped steel lid hovers tilted off to the side clear of the player's head, then clatters down
    const lidOpen = u < 0.16
      ? easeOutCubic(u / 0.16)
      : u < 0.78
        ? 1
        : Math.max(0, 1 - easeInQuad((u - 0.78) / 0.16));
    const clatter = u >= 0.9 ? Math.sin(((u - 0.9) / 0.1) * Math.PI * 2) * (1 - (u - 0.9) / 0.1) : 0;
    const binShake = Math.sin(dig.elapsed * 32) * (0.14 * rummage + 0.05 * Math.abs(clatter));
    const binMotion: BinMotion = {
      binId: dig.binId,
      kind: "can",
      x: dig.binX,
      y: dig.binY,
      baseYaw,
      tiltX: Math.cos(dig.elapsed * 24) * 0.09 * rummage,
      tiltZ: binShake,
      bounceY: Math.abs(rapid) * 0.45 * rummage + Math.abs(clatter) * 0.45,
      scaleXZ: 1 + 0.08 * rummage * Math.max(0, rapid) + 0.05 * Math.abs(clatter),
      scaleY: 1 - 0.07 * rummage * Math.max(0, rapid) - 0.04 * Math.abs(clatter),
      lidOpen,
      lidLift: lidOpen * 3.8 + Math.abs(clatter) * 1.0,
      lidTilt: lidOpen * 1.15 + clatter * 0.25,
      lidOffsetX: lidOpen * 5.6,
    };

    return {
      playerVisible: true,
      firstPersonDip: dig.detached ? 0 : -5.6 * inW + Math.abs(rapid) * 0.6 * rummage,
      binMotion,
    };
  }

  // ---- Dumpster Dive (hilarious head-first over-the-rim dive with kicking legs!)
  // 0..0.22 heave onto rim & fling lid -> 0.22..0.84 head-first dive & leg kicks -> 0.84..1 hop back down
  const heave = u < 0.22 ? easeInOutQuad(u / 0.22) : 1;
  const dive = u < 0.18
    ? 0
    : u < 0.34
      ? easeOutCubic((u - 0.18) / 0.16)
      : u < 0.8
        ? 1
        : 1 - easeInOutQuad((u - 0.8) / 0.2);
  const kickWave = u >= 0.26 && u <= 0.84 ? Math.sin(clamp01((u - 0.26) / 0.58) * Math.PI) : 0;
  const kick = Math.sin(dig.elapsed * 20);
  const hopDown = u >= 0.78 ? Math.sin(clamp01((u - 0.78) / 0.22) * Math.PI) : 0;
  const landDip = u >= 0.92 ? Math.sin(((u - 0.92) / 0.08) * Math.PI) : 0;

  if (!dig.detached) {
    r.body.rotation.y = faceYaw + Math.sin(dig.elapsed * 10) * 0.1 * kickWave;
    // Position feet just outside & ABOVE the y=17 dumpster lip when diving so waist balances
    // cleanly on top of the rim, head plunges into the open top, and legs kick in the air!
    const desiredDist = THREE.MathUtils.lerp(18.5, 13.8, dive);
    const pull = THREE.MathUtils.clamp(distToBin - desiredDist, -8, 14) * Math.max(heave * 0.45, dive);
    r.body.position.x = Math.sin(faceYaw) * pull;
    r.body.position.z = Math.cos(faceYaw) * pull;
    // Pivot is at feet (y=0). At pitch 1.92 rad (>90°), waist (local y=8.6) drops to body.y - 3.0.
    // Putting body.y = 20.6 seats the hips right at y=17.6 (on top of the rim) and plunges chest inside!
    const hopUp = u < 0.26 ? Math.sin((u / 0.26) * Math.PI) * 5.2 : 0;
    r.body.position.y = 20.6 * dive + hopUp + 3.8 * hopDown + Math.abs(kick) * 0.9 * kickWave - 0.8 * landDip;
    r.body.rotation.x = 1.92 * dive + 0.32 * (heave * (1 - dive)) + Math.sin(dig.elapsed * 18) * 0.12 * kickWave + 0.16 * landDip;
    r.body.rotation.z = kick * 0.12 * kickWave;
    r.torso.rotation.z = -kick * 0.1 * kickWave;
    r.head.rotation.x = 0.25 * dive;

    // Arms thrust deep inside the open dumpster rummaging fast
    const armDig = Math.sin(dig.elapsed * 26);
    const lidFling = u < 0.24 ? Math.sin((u / 0.24) * Math.PI) : 0;
    r.armL.rotation.x = -2.4 * dive - 2.0 * lidFling + armDig * 0.36 * kickWave - 0.65 * hopDown;
    r.armR.rotation.x = -2.4 * dive - 2.0 * lidFling - armDig * 0.36 * kickWave - 0.65 * hopDown;
    r.armL.rotation.z = 0.2 * dive + 0.45 * hopDown;
    r.armR.rotation.z = -0.2 * dive - 0.45 * hopDown;

    // Legs scissor-kicking excitedly up in the air above the dumpster rim!
    r.legL.rotation.x = 0.12 * dive + kick * 0.78 * kickWave;
    r.legR.rotation.x = 0.12 * dive - kick * 0.78 * kickWave;
    root.position.set(playerX, groundY, playerY);
  }

  const lidOpen = u < 0.18
    ? easeOutCubic(u / 0.18)
    : u < 0.84
      ? 1 + Math.sin(dig.elapsed * 18) * 0.04 * kickWave
      : Math.max(0, 1 - easeInQuad((u - 0.84) / 0.12));
  const slam = u >= 0.93 ? Math.sin(((u - 0.93) / 0.07) * Math.PI * 2) * (1 - (u - 0.93) / 0.07) : 0;
  const wobble = Math.sin(dig.elapsed * 22) * 0.042 * kickWave;
  const binMotion: BinMotion = {
    binId: dig.binId,
    kind: "dumpster",
    x: dig.binX,
    y: dig.binY,
    baseYaw,
    tiltX: wobble + slam * 0.025,
    tiltZ: Math.cos(dig.elapsed * 19) * 0.032 * kickWave,
    bounceY: Math.abs(kick) * 0.35 * kickWave + Math.abs(slam) * 0.4,
    scaleXZ: 1 + 0.025 * kickWave + 0.025 * Math.abs(slam),
    scaleY: 1 - 0.022 * kickWave - 0.03 * Math.abs(slam),
    lidOpen: clamp01(lidOpen),
    lidLift: 0,
    lidTilt: 0,
    lidOffsetX: 0,
  };

  return {
    playerVisible: true,
    firstPersonDip: dig.detached ? 0 : -4.2 * dive + Math.sin(dig.elapsed * 16) * 0.55 * kickWave,
    binMotion,
  };
}

/**
 * Compute & apply hiding transitions (`enter`, looping `idle` with sneaky peeks,
 * and `exit` vault/pop-out) for dumpsters, trash cans, and bushes.
 */
export function applyHideAnimation(
  r: AnimRig,
  root: THREE.Group,
  hide: HideAnimState,
  groundY: number,
  playerX: number,
  playerY: number,
  worldTime: number,
): ActionAnimResult {
  const { spot, phase } = hide;
  const baseYaw = spot.kind === "dumpster" && hide.binId !== null ? dumpsterBaseYaw(hide.binId) : 0;
  const makeBin = (partial: Partial<BinMotion>): BinMotion | null => {
    if (spot.kind === "bush" || hide.binId === null) return null;
    return {
      binId: hide.binId,
      kind: spot.kind,
      x: spot.x,
      y: spot.y,
      baseYaw,
      tiltX: 0,
      tiltZ: 0,
      bounceY: 0,
      scaleXZ: 1,
      scaleY: 1,
      lidOpen: 0,
      lidLift: 0,
      lidTilt: 0,
      lidOffsetX: 0,
      ...partial,
    };
  };

  if (phase === "enter") {
    const u = clamp01(hide.elapsed / Math.max(0.01, hide.duration));
    const ease = easeInOutQuad(u);
    const arc = Math.sin(u * Math.PI);
    const lx = THREE.MathUtils.lerp(hide.fromX, spot.x, ease);
    const lz = THREE.MathUtils.lerp(hide.fromY, spot.y, ease);
    root.position.set(lx, groundY, lz);
    r.body.position.set(0, 0, 0);
    r.body.rotation.y = hide.yaw;

    if (spot.kind === "dumpster") {
      // Leap up over the 16-unit rim, tuck forward, drop inside as the lid slams shut!
      const dropY = u < 0.52 ? arc * 15.5 : THREE.MathUtils.lerp(15.5 * Math.sin(0.52 * Math.PI), -4.5, easeInQuad((u - 0.52) / 0.48));
      r.body.position.y = dropY;
      r.body.rotation.x = arc * 1.15 + (u > 0.52 ? (u - 0.52) * 0.6 : 0);
      const shrink = u > 0.65 ? THREE.MathUtils.lerp(1, 0.72, (u - 0.65) / 0.35) : 1;
      r.body.scale.setScalar(WORLD_AVATAR_SCALE * shrink);
      r.armL.rotation.x = -2.2 * arc - 0.6;
      r.armR.rotation.x = -2.2 * arc - 0.6;
      r.armL.rotation.z = 0.28 * arc;
      r.armR.rotation.z = -0.28 * arc;
      r.legL.rotation.x = -0.85 * arc;
      r.legR.rotation.x = -0.55 * arc;

      const lidOpen = u < 0.25 ? easeOutCubic(u / 0.25) : u < 0.76 ? 1 : 1 - easeInQuad((u - 0.76) / 0.24);
      const landImpact = u > 0.76 ? Math.sin(((u - 0.76) / 0.24) * Math.PI) : 0;
      return {
        playerVisible: u < 0.88,
        firstPersonDip: -8.5 * ease + arc * 3.5,
        binMotion: makeBin({
          lidOpen,
          tiltX: landImpact * 0.055,
          tiltZ: Math.sin(u * 26) * 0.03 * landImpact,
          scaleXZ: 1 + 0.045 * landImpact,
          scaleY: 1 - 0.055 * landImpact,
        }),
      };
    }

    if (spot.kind === "can") {
      // Comedic dive-and-squish into the steel trash can while the lid pops up!
      const peakY = u < 0.48 ? arc * 7.8 : THREE.MathUtils.lerp(7.8, -1.8, easeInQuad((u - 0.48) / 0.52));
      r.body.position.y = peakY;
      r.body.rotation.x = arc * 0.48;
      const sx = u > 0.38 ? THREE.MathUtils.lerp(1, 0.56, easeInQuad((u - 0.38) / 0.62)) : 1;
      const sy = u > 0.42 ? THREE.MathUtils.lerp(1, 0.44, easeInQuad((u - 0.42) / 0.58)) : 1 + 0.12 * arc;
      r.body.scale.set(WORLD_AVATAR_SCALE * sx, WORLD_AVATAR_SCALE * sy, WORLD_AVATAR_SCALE * sx);
      r.armL.rotation.x = -2.35 * arc;
      r.armR.rotation.x = -2.35 * arc;
      r.armL.rotation.z = 0.18;
      r.armR.rotation.z = -0.18;
      r.legL.rotation.x = 0.25 * arc;
      r.legR.rotation.x = -0.25 * arc;

      const lidOpen = u < 0.22 ? easeOutCubic(u / 0.22) : u < 0.78 ? 1 : 1 - easeInQuad((u - 0.78) / 0.22);
      const stuff = u > 0.52 ? easeOutCubic((u - 0.52) / 0.48) : 0;
      const wobble = u > 0.65 ? Math.sin(((u - 0.65) / 0.35) * Math.PI * 2) * (1 - (u - 0.65) / 0.35) : 0;
      return {
        playerVisible: u < 0.86,
        firstPersonDip: -10.2 * ease + arc * 2.2,
        binMotion: makeBin({
          lidOpen,
          lidLift: lidOpen * 7.5,
          lidTilt: lidOpen * 0.48 + wobble * 0.3,
          lidOffsetX: lidOpen * 2.2,
          scaleXZ: 1 + 0.32 * stuff + Math.abs(wobble) * 0.14,
          scaleY: 1 + 0.24 * stuff - Math.abs(wobble) * 0.1,
          tiltZ: wobble * 0.18,
        }),
      };
    }

    // Bush enter: quick dive & tuck into the leaves
    r.body.position.y = arc * 4.5 - 3.5 * ease;
    r.body.rotation.x = 0.9 * ease + 0.3 * arc;
    r.body.scale.setScalar(WORLD_AVATAR_SCALE * THREE.MathUtils.lerp(1, 0.78, ease));
    r.armL.rotation.x = -1.4 * arc;
    r.armR.rotation.x = -1.4 * arc;
    r.legL.rotation.x = -0.5 * ease;
    r.legR.rotation.x = 0.5 * ease;
    return {
      playerVisible: u < 0.8,
      firstPersonDip: -7.5 * ease,
      binMotion: null,
    };
  }

  if (phase === "idle") {
    root.position.set(spot.x, groundY, spot.y);
    r.body.position.set(0, 0, 0);
    // Periodic sneaky peek cycle (~2.8s dumpster, ~2.5s can, ~3.0s bush)
    const period = spot.kind === "can" ? 2.5 : spot.kind === "dumpster" ? 2.8 : 3.0;
    const phaseT = (hide.elapsed % period) / period;
    // Active peek window between 0.36 and 0.84 of each cycle
    const peek = phaseT > 0.36 && phaseT < 0.84
      ? Math.sin(((phaseT - 0.36) / 0.48) * Math.PI) ** 0.75
      : 0;
    const glance = peek > 0.05 ? Math.sin(((phaseT - 0.36) / 0.48) * Math.PI * 2.2) * 0.58 * peek : 0;
    const breath = Math.sin(worldTime * 3.2);
    const rattle = phaseT > 0.16 && phaseT < 0.28 ? Math.sin(worldTime * 38) * Math.sin(((phaseT - 0.16) / 0.12) * Math.PI) : 0;

    if (spot.kind === "dumpster") {
      // Head/eyes clearly peek above the y=17.6 dumpster rim under the cracked lid!
      const peekY = THREE.MathUtils.lerp(-3.8, 3.0, peek);
      r.body.scale.setScalar(WORLD_AVATAR_SCALE * 0.96);
      r.body.position.y = peekY;
      // Nudge slightly toward the front side of the open dumpster so the face clears the hinged lid
      r.body.position.x = Math.sin(hide.yaw + Math.PI) * 2.4 * peek;
      r.body.position.z = Math.cos(hide.yaw + Math.PI) * 2.4 * peek;
      r.body.rotation.y = hide.yaw + Math.PI; // Peek outward the way they came in
      r.body.rotation.x = 0.06;
      r.head.rotation.y = glance;
      r.head.rotation.x = -0.05 * peek;
      // Hands gripping up toward the lid/rim while peeking
      r.armL.rotation.x = -2.25 * peek;
      r.armR.rotation.x = -2.25 * peek;
      r.armL.rotation.z = 0.2;
      r.armR.rotation.z = -0.2;
      r.legL.rotation.x = 0.2;
      r.legR.rotation.x = -0.2;

      return {
        playerVisible: peek > 0.18,
        firstPersonDip: -7.6 + peek * 3.8 + breath * 0.15,
        binMotion: makeBin({
          lidOpen: 0.03 + 0.015 * breath + peek * 0.44,
          tiltZ: rattle * 0.038,
          tiltX: rattle * 0.02,
          scaleXZ: 1 + 0.008 * Math.max(0, breath) + Math.abs(rattle) * 0.018,
          scaleY: 1 - 0.006 * Math.max(0, breath) - Math.abs(rattle) * 0.014,
        }),
      };
    }

    if (spot.kind === "can") {
      // Classic Oscar-the-Grouch peek: slightly swelled steel can, lid resting up above the eyes!
      const canScale = 0.68;
      r.body.scale.setScalar(WORLD_AVATAR_SCALE * canScale);
      r.body.position.y = THREE.MathUtils.lerp(-6.2, -1.75, peek);
      r.body.rotation.y = hide.yaw + Math.PI;
      r.body.rotation.x = 0;
      r.head.rotation.y = glance;
      // Hands tucked tight holding the lid up over the head
      r.armL.rotation.x = -2.85 * peek;
      r.armR.rotation.x = -2.85 * peek;
      r.armL.rotation.z = -0.08;
      r.armR.rotation.z = 0.08;
      return {
        playerVisible: peek > 0.16,
        firstPersonDip: -9.6 + peek * 3.2 + breath * 0.15,
        binMotion: makeBin({
          scaleXZ: 1.34 + 0.025 * breath + Math.abs(rattle) * 0.08,
          scaleY: 1.28 - 0.02 * breath - Math.abs(rattle) * 0.06,
          bounceY: Math.abs(rattle) * 0.65,
          tiltZ: rattle * 0.16 + glance * 0.04,
          tiltX: rattle * 0.08,
          lidOpen: peek > 0.02 ? 0.35 + peek * 0.45 : 0.04,
          lidLift: 0.25 + 0.15 * Math.max(0, breath) + peek * 3.8 + Math.abs(rattle) * 0.9,
          lidTilt: peek * 0.14 + glance * 0.16 + rattle * 0.22,
          lidOffsetX: peek * 0.3,
        }),
      };
    }

    // Bush idle: deeply crouched inside the green foliage, peeking head out subtly
    r.body.scale.setScalar(WORLD_AVATAR_SCALE * 0.88);
    r.body.position.y = -4.2 + peek * 2.8;
    r.body.rotation.y = hide.yaw + Math.PI;
    r.body.rotation.x = 0.45 * (1 - peek * 0.6);
    r.head.rotation.y = glance;
    return {
      playerVisible: peek > 0.22,
      firstPersonDip: -7.4 + peek * 2.2 + breath * 0.15,
      binMotion: null,
    };
  }

  // ---- Exit phase: springy vault / jack-in-the-box pop-out back onto the sidewalk!
  const u = clamp01(hide.elapsed / Math.max(0.01, hide.duration));
  const ease = easeOutCubic(u);
  const arc = Math.sin(u * Math.PI);
  const landSquash = u > 0.78 ? Math.sin(((u - 0.78) / 0.22) * Math.PI) : 0;
  const lx = THREE.MathUtils.lerp(spot.x, playerX, ease);
  const lz = THREE.MathUtils.lerp(spot.y, playerY, ease);
  root.position.set(lx, groundY, lz);
  r.body.position.set(0, 0, 0);
  r.body.rotation.y = hide.yaw + Math.PI;

  if (spot.kind === "dumpster") {
    r.body.position.y = THREE.MathUtils.lerp(-2, 0, ease) + arc * 14.5 - landSquash * 1.4;
    r.body.rotation.x = 0.55 * arc + 0.22 * landSquash;
    const sc = THREE.MathUtils.lerp(0.78, 1, ease);
    r.body.scale.set(
      WORLD_AVATAR_SCALE * (sc + 0.06 * landSquash),
      WORLD_AVATAR_SCALE * (sc - 0.08 * landSquash),
      WORLD_AVATAR_SCALE * (sc + 0.06 * landSquash),
    );
    r.armL.rotation.x = -1.6 * arc;
    r.armR.rotation.x = -1.6 * arc;
    r.armL.rotation.z = -0.58 * arc;
    r.armR.rotation.z = 0.58 * arc;
    r.legL.rotation.x = -0.55 * arc;
    r.legR.rotation.x = 0.5 * arc;

    const lidOpen = u < 0.22 ? easeOutCubic(u / 0.22) : u < 0.65 ? 1 : Math.max(0, 1 - easeInQuad((u - 0.65) / 0.28));
    const slam = u > 0.85 ? Math.sin(((u - 0.85) / 0.15) * Math.PI) : 0;
    return {
      playerVisible: true,
      firstPersonDip: -6.5 * (1 - ease) + arc * 3.2 - landSquash * 0.9,
      binMotion: makeBin({
        lidOpen,
        tiltX: -0.05 * (1 - u) + slam * 0.03,
        scaleXZ: 1 + 0.03 * slam,
        scaleY: 1 - 0.035 * slam,
      }),
    };
  }

  if (spot.kind === "can") {
    // Jack-in-the-box spring out of the trash can!
    r.body.position.y = arc * 7.8 - landSquash * 1.2;
    r.body.rotation.x = 0.26 * arc + 0.16 * landSquash;
    const sx = THREE.MathUtils.lerp(0.62, 1, ease) + 0.06 * landSquash;
    const sy = THREE.MathUtils.lerp(0.54, 1, ease) + 0.14 * arc - 0.08 * landSquash;
    r.body.scale.set(WORLD_AVATAR_SCALE * sx, WORLD_AVATAR_SCALE * sy, WORLD_AVATAR_SCALE * sx);
    r.armL.rotation.x = -1.9 * arc;
    r.armR.rotation.x = -1.9 * arc;
    r.armL.rotation.z = -0.55 * arc;
    r.armR.rotation.z = 0.55 * arc;
    const lidOpen = u < 0.2 ? easeOutCubic(u / 0.2) : u < 0.68 ? 1 : Math.max(0, 1 - easeInQuad((u - 0.68) / 0.26));
    const settle = Math.sin(u * Math.PI * 3) * (1 - u);
    return {
      playerVisible: true,
      firstPersonDip: -8.5 * (1 - ease) + arc * 2.2 - landSquash * 0.8,
      binMotion: makeBin({
        scaleXZ: THREE.MathUtils.lerp(1.34, 1, ease) + Math.abs(settle) * 0.06,
        scaleY: THREE.MathUtils.lerp(1.28, 1, ease) - Math.abs(settle) * 0.05,
        tiltZ: settle * 0.18,
        lidOpen,
        lidLift: lidOpen * 8.2,
        lidTilt: lidOpen * 0.82 + settle * 0.2,
        lidOffsetX: lidOpen * 3.4,
      }),
    };
  }

  // Bush exit
  r.body.position.y = arc * 6.5 - landSquash * 1.1;
  r.body.rotation.x = 0.28 * (1 - ease) + 0.16 * landSquash;
  r.body.scale.setScalar(WORLD_AVATAR_SCALE * THREE.MathUtils.lerp(0.84, 1, ease));
  r.armL.rotation.z = -0.45 * arc;
  r.armR.rotation.z = 0.45 * arc;
  return {
    playerVisible: true,
    firstPersonDip: -6 * (1 - ease) + arc * 1.5,
    binMotion: null,
  };
}
