import { TRASH_COOLDOWN, TRASH_KEY_CHANCE, PICKPOCKET_KEY_CHANCE } from "./balance";
import { drivingAcceleration, type VehicleControls } from "./controls";
import { SKILLS, TRAINING, SKILL_XP_CAP, sanitizeSkills, skillBonus, skillLevel, type SkillId } from "./skills";
import {
  BLOCK_PX,
  DISTRICTS,
  NB,
  TILE,
  WORLD_PX,
  blockOf,
  blockRing,
  collidesBuilding,
  districtAt,
  districtOfBlock,
  getWorld, getTrainingWorld, TRAINING_BOUNDS,
  randomRoadPoint,
  randomSidewalkPoint,
  rng,
  trashBinKey,
  type Building,
  type Dealer,
  type DistrictId,
  type TrashBin,
  type World,
} from "./world";
import { ITEMS, MISSIONS, missionUnlocked, UPGRADES, HOUSE_BOX_LIMIT, HOUSE_BOX_CAPACITY, capacityOf, weightOf, carriedFood, isFood, type GameEventType, type PlayerState } from "./types";
import { defaultLook, sanitizeLook, type Look } from "./look";
import { shopKind } from "./commerce";
import { mergeTrashProgress, sanitizeTrashProgress } from "./trash-cooldowns";
import { HomeNavigation } from "./navigation";
import { clearPoliceSight, hidingSpots, type HidingSpot } from "./hiding";
import { theftTool } from "./vehicle-tools";
import { alarmChance, breakInTime, rollHeist, type Heist, type LootSpot } from "./heist";
import {
  CAR_MODELS,
  headingAngle,
  laneCoord,
  pickModel,
  randomLaneSpawn,
  randomParkingSpot,
  trafficStep,
  type CarModelId,
  type TrafficState,
} from "./vehicles";

import { AMMO_PACKS, WEAPONS, isWeaponId, type WeaponId } from "./weapons";
import {
  customizationQuote,
  defaultVehicleCustom,
  sanitizeVehicleCustom,
  vehicleModValue,
  vehicleStatMultipliers,
  type VehicleCustomization,
} from "./vehicle-custom";
import { gameMath as Math, gameNow, gameUuid } from "./simulation-random";
import { initializeSimulation, type Simulation } from "./simulation";
import { INTERACTIVE_STEPS, TOTAL_INTERACTIVE_STEPS } from "./interactive-tutorial";
import { tickStreetEvents, trackStreetEvent } from "./street-events-engine";
import { isBot, updateBots, type Bot } from "./bots";
import type { StreetEvent, StreetEventKind } from "./random-events";
import type { ActionKind } from "./action-anim";

export interface Npc {
  id: number;
  kind: "ped" | "cop";
  x: number;
  y: number;
  dir: number;
  hp: number;
  color: string;
  skin: string;
  mode: "walk" | "flee" | "chase" | "dead";
  timer: number;
  deadAt: number;
  atkCd: number;
  robbed: boolean;
  stunUntil?: number;
}

export type CarMode = "parked" | "traffic" | "chase" | "player" | "abandoned" | "wreck";

export interface Car {
  id: number;
  x: number;
  y: number;
  angle: number;
  model: CarModelId;
  color: string;
  custom?: VehicleCustomization;
  speed: number;
  police: boolean;
  mode: CarMode;
  hp: number;
  maxHp: number;
  disabledUntil: number;
  turnTimer: number;
  traffic: TrafficState | null;
  fireAt: number;
  wreckedAt: number;
  alarmUntil: number;
  stolen: boolean;
  hasDriver: boolean;
  steer: number;
  braking: boolean;
}

export interface FxEvent {
  kind: "boom" | "spark" | "dust" | "glass" | "shot";
  x: number;
  y: number;
  tx?: number;
  ty?: number;
  color?: string;
}

export interface Curb {
  id: string;
  x: number;
  y: number;
  charity: boolean;
  items: string[];
}

export interface Remote {
  crewTag?: string | null;
  crewColor?: string | null;
  id: number;
  name: string;
  x: number;
  y: number;
  tx: number;
  ty: number;
  angle: number;
  inCar: boolean;
  vehicleModel?: CarModelId | null;
  vehicleColor?: string | null;
  vehicleCustom?: VehicleCustomization | null;
  weapon?: WeaponId | null;
  stars: number;
  friend: boolean;
  look: Look;
}

export type WorldEventKind = "cash_drop" | "supply_crate" | "free_ride" | "crackdown";

/** Random street event. Spawned and resolved inside the simulated update, so
 * it uses the seeded RNG and replays identically on the server. */
export interface WorldEvent {
  id: number;
  kind: WorldEventKind;
  x: number;
  y: number;
  endsAt: number;
  reward: number;
  carId?: number;
}

export const WORLD_EVENT_INFO: Record<WorldEventKind, { emoji: string; title: string }> = {
  cash_drop: { emoji: "💵", title: "Armored truck spill" },
  supply_crate: { emoji: "📦", title: "Dropped supply crate" },
  free_ride: { emoji: "🔑", title: "Keys-in-ignition ride" },
  crackdown: { emoji: "🚨", title: "Police crackdown" },
};

export interface Owned {
  security?: number;
  cameras?: boolean;
  buildingId: number;
  ownerId: number;
  ownerName: string;
  lab: boolean;
  labCollectedAt: number | null;
}

export type Target =
  | { type: "hide"; spot: HidingSpot }
  | { type: "unhide" }
  | { type: "exitcar" }
  | { type: "garage"; building: Building }
  | { type: "dealer"; dealer: Dealer }
  | { type: "building"; building: Building }
  | { type: "trash"; bin: TrashBin }
  | { type: "curb"; curb: Curb }
  | { type: "ped"; npc: Npc }
  | { type: "car"; car: Car }
  | { type: "chop"; building: Building }
  | { type: "bribe"; npc: Npc }
  | null;

export type ModalReq = { type: "dealer"; dealer: Dealer } | { type: "building"; building: Building };

export interface EngineCallbacks {
  searchedTrash?: () => void;
  sound?: (effect: "horn" | "bell" | "shot" | "shotgun" | "taser") => void;
  heist: (h: Heist) => void;
  toast: (msg: string, kind?: "good" | "bad" | "info") => void;
  modal: (m: ModalReq) => void;
  died: (reason: string) => void;
  busted: () => void;
}

const SKINS = ["#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#ffdbac"];
const SHIRTS = ["#e63946", "#457b9d", "#2a9d8f", "#e9c46a", "#f4a261", "#8338ec", "#ff006e", "#06d6a0", "#adb5bd"];

const BREAKIN_COOLDOWN = 300;

function dist(ax: number, ay: number, bx: number, by: number) {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}
function randInt(a: number, b: number) {
  return Math.floor(a + Math.random() * (b - a + 1));
}
function pickOne<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function fentChance(loyalty: number) {
  return Math.max(0.03, 0.35 - Math.min(10, loyalty) * 0.032);
}
export function dealerUnitPrice(d: Dealer, loyalty: number) {
  return Math.max(5, Math.round(d.price * (1 - Math.min(10, loyalty) * 0.03)));
}
export function productSellPrice(loyalty: number) {
  return 30 + Math.floor(Math.min(10, loyalty)) * 2;
}

export class Engine {
  saves!: import("./player-saves").PlayerSaves;
  world: World = getWorld();
  navigation = new HomeNavigation();
  state: PlayerState;
  myId: number;
  x: number;
  y: number;
  angle = 0;
  car: Car | null = null;
  npcs: Npc[] = [];
  cars: Car[] = [];
  input = { x: 0, y: 0 };
  vehicleControls: VehicleControls | null = null;
  keys = new Set<string>();
  private trashPruneAt = 0;
  curbTaken = new Set<string>();
  breakCd = new Map<number, number>();
  curbs: Curb[] = [];
  curbWindow = -1;
  owned = new Map<number, Owned>();
  others = new Map<number, Remote>();
  /** Rookie bots holding down the block. Persisted in the runtime like NPCs. */
  bots: Bot[] = [];
  floats: { x: number; y: number; text: string; color: string; t: number }[] = [];
  heat = 0;
  hiding: HidingSpot | null = null;
  activeMissionId: string | null = null;
  missionWaypointEnabled = true;
  private missionStage = "";
  private lastTutorialShieldToastAt = -100;
  private lastPolicePosition: { x: number; y: number } | null = null;
  arrest = 0;
  chaseMax = 0;
  pursuitSeen = false;
  time = 0;
  nextId = 1;
  target: Target = null;
  paused = false;
  savingProperty = false;
  hurt = 0;
  attackCd = 0;
  swing = 0;
  lastStrike: { serial: number; at: number; weapon: WeaponId; x: number; y: number; angle: number } | null = null;
  /** Presentation-only scavenging signal read by Renderer3D (not replayed). */
  lastDig: { serial: number; at: number; binId: number; kind: "can" | "dumpster"; x: number; y: number } | null = null;
  /** Presentation-only action signal for interaction animations (not replayed). */
  lastAction: { serial: number; kind: ActionKind; at: number } | null = null;
  private lastWrapToastAt = -100;
  regen = 0;
  /** 1 in daylight, lower at night (fewer witnesses can see you) */
  vision = 1;
  highUntil = 0;
  look: Look = defaultLook();
  breaking: { b: Building; t: number; need: number; sx: number; sy: number; pins?: number; required?: number; lastAttempt?: number } | null = null;
  heist: Heist | null = null;
  streetEvent: StreetEvent | null = null;
  streetEventCd = 120;
  streetEventKind: StreetEventKind | null = null;
  worldEvent: WorldEvent | null = null;
  nextEventAt = 240;
  fx: FxEvent[] = [];
  cb: EngineCallbacks;
  private minimapBases = new Map<number, HTMLCanvasElement>();

  constructor(myId: number, state: PlayerState, x: number, y: number, cb: EngineCallbacks, simulation?: Simulation) {
    this.myId = myId;
    this.state = state;
    if (this.inTutorial) this.world = getTrainingWorld();
    this.state.skills = sanitizeSkills(state.skills);
    Object.assign(this.state, sanitizeTrashProgress(state));
    this.x = x;
    this.y = y;
    this.cb = cb;
    if (collidesBuilding(this.world, x, y, 10)) {
      this.x = this.world.spawn.x;
      this.y = this.world.spawn.y;
    }
    if (simulation) initializeSimulation(this, simulation);
    else this.seedCars();
    if (!simulation) this.ensureTrainingLocation();
  }

  /** Migrate a pre-yard in-progress save, or place a new player in the yard. */
  ensureTrainingLocation() {
    if (!this.inTutorial || (this.x >= TRAINING_BOUNDS.minX && this.x <= TRAINING_BOUNDS.maxX && this.y >= TRAINING_BOUNDS.minY && this.y <= TRAINING_BOUNDS.maxY)) return;
    this.x = this.world.spawn.x; this.y = this.world.spawn.y;
    this.car = null; this.state.vehicleModel = null; this.state.activeVehicleCustom = null;
    this.cars = []; this.npcs = []; this.bots = []; this.hiding = null; this.heist = null; this.breaking = null; this.paused = false;
    this.seedCars();
  }

  get district(): DistrictId {
    return districtAt(this.x, this.y);
  }

  // ---------------- helpers ----------------
  trainSkill(id: SkillId, xp: number) {
    if (!Number.isFinite(xp) || xp <= 0) return;
    const before = skillLevel(this.state.skills[id]);
    this.state.skills[id] = Math.min(SKILL_XP_CAP, this.state.skills[id] + xp);
    const after = skillLevel(this.state.skills[id]);
    if (after > before) this.cb.toast(`${SKILLS[id].name} reached level ${after}${after === 10 ? " · MAX" : ""}`, "good");
  }

  trashCooldownRemaining(bin: TrashBin): number {
    return Math.max(0, (this.state.trashCooldowns[trashBinKey(bin)] ?? 0) - this.state.trashClock);
  }

  applyTrashSync(progress: unknown) {
    Object.assign(this.state, mergeTrashProgress(this.state, progress));
  }

  float(text: string, color = "#fff", x = this.x, y = this.y - 24) {
    this.floats.push({ x, y, text, color, t: 0 });
  }

  /** True while the player is still working through the starting street-training missions. */
  get inTutorial(): boolean {
    return (this.state.trainingStep ?? TOTAL_INTERACTIVE_STEPS) < TOTAL_INTERACTIVE_STEPS;
  }

  addStars(n: number, reason: string) {
    if (this.inTutorial) {
      if (this.time - this.lastTutorialShieldToastAt >= 10) {
        this.lastTutorialShieldToastAt = this.time;
        this.cb.toast("🛡️ Training protection: cops won't arrest or flag you until training finishes.", "info");
      }
      return;
    }
    this.hiding = null;
    const before = this.state.stars;
    this.state.stars = Math.min(5, this.state.stars + n);
    this.chaseMax = Math.max(this.chaseMax, this.state.stars);
    this.heat = 0;
    if (this.state.stars > before) this.cb.toast(`${"★".repeat(this.state.stars)} Wanted: ${reason}`, "bad");
  }

  ensureStars(n: number, reason: string) {
    if (this.state.stars < n) this.addStars(n - this.state.stars, reason);
  }

  /** Presentation signal for renderer interaction animations (not replayed). */
  private markAction(kind: ActionKind) {
    this.lastAction = { serial: (this.lastAction?.serial ?? 0) + 1, kind, at: this.time };
  }

  /** Cash cost to bribe away the current wanted level. */
  bribeCost(): number {
    return 60 + 90 * Math.max(1, this.state.stars);
  }

  /** Bribe the nearest cop: clears the wanted level when you can afford it. */
  bribeCop(n: Npc): boolean {
    const s = this.state;
    if (s.stars <= 0 || this.car || n.kind !== "cop" || n.mode === "dead") return false;
    if (dist(this.x, this.y, n.x, n.y) > 48) return false;
    const cost = this.bribeCost();
    if (s.cash < cost) {
      this.cb.toast(`💵 That cop wants $${cost} and you're short.`, "bad");
      return false;
    }
    s.cash -= cost;
    s.stars = 0;
    this.arrest = 0;
    this.heat = 0;
    this.chaseMax = 0;
    this.pursuitSeen = false;
    for (const c of this.npcs) {
      if (c.kind === "cop" && c.mode === "chase" && dist(this.x, this.y, c.x, c.y) < 500) {
        c.mode = "walk";
        c.timer = 2 + Math.random() * 3;
      }
    }
    for (const c of this.cars) {
      if (c.police && c.mode === "chase" && dist(this.x, this.y, c.x, c.y) < 500) c.mode = "traffic";
    }
    this.markAction("bribe");
    this.float(`-$${cost} 🤝`, "#4ade80");
    this.cb.toast(`🤝 The cop pocketed $${cost}. "I saw nothing."`, "good");
    this.computeTarget();
    return true;
  }

  /**
   * Wrap around the world edge instead of hitting an invisible wall.
   * Applies the delta (and the driven car) when the arrival is reachable.
   */
  private tryWrap(dx: number, dy: number): boolean {
    if (!dx && !dy) return false;
    const nx = this.x + dx, ny = this.y + dy;
    const rad = this.car ? 20 : 10;
    const free = (x: number, y: number) => !collidesBuilding(this.world, x, y, rad);
    let fx = nx, fy = ny;
    if (!free(fx, fy)) {
      const nudges = [[30, 0], [-30, 0], [0, 30], [0, -30], [60, 0], [-60, 0], [0, 60], [0, -60]];
      let found = false;
      for (const [ox, oy] of nudges) {
        if (free(fx + ox, fy + oy)) { fx += ox; fy += oy; found = true; break; }
      }
      if (!found) return false;
    }
    this.x = fx; this.y = fy;
    if (this.car) { this.car.x = fx; this.car.y = fy; }
    this.markAction("wrap");
    this.fx.push({ kind: "dust", x: fx, y: fy });
    if (this.time - this.lastWrapToastAt > 6) {
      this.lastWrapToastAt = this.time;
      this.cb.toast("🌐 You slipped around to the other side of the city!", "info");
    }
    return true;
  }

  witnessed(loudness = 1): boolean {
    const stealth = this.car ? vehicleStatMultipliers(this.car.custom).stealthMul : 1;
    const vis = this.vision * loudness * stealth;
    for (const n of this.npcs) {
      if (n.mode === "dead") continue;
      const d = dist(n.x, n.y, this.x, this.y);
      if (n.kind === "cop" && d < 340 * vis) return true;
      if (n.kind === "ped" && d < 200 * vis && Math.random() < 0.55) return true;
    }
    for (const b of this.bots) {
      if (b.mode === "down") continue;
      if (dist(b.x, b.y, this.x, this.y) < 200 * vis && Math.random() < 0.55) return true;
    }
    return false;
  }

  emit(type: GameEventType, dealerId?: string) {
    if (this.inTutorial) return;
    const d = this.district;
    for (const m of MISSIONS) {
      if (m.type !== type || this.state.done.includes(m.id)) continue;
      // Loyalty errands count anywhere in the city, but only once the dealer trusts you.
      if (m.minLoyalty) { if (!missionUnlocked(m, this.state)) continue; }
      else if ((!m.multiplayer && !m.dealerId && m.district !== d) || (m.dealerId && m.dealerId !== dealerId)) continue;
      const p = (this.state.missions[m.id] ?? 0) + 1;
      this.state.missions[m.id] = p;
      if (p >= m.count) {
        this.state.done.push(m.id);
        this.state.cash += m.reward;
        this.state.xp += m.xp;
        this.cb.toast(`✅ Mission complete: ${m.title} (+$${m.reward})`, "good");
      }
    }
  }

  /** Updates dealer loyalty and announces any errands it unlocks. */
  private setLoyalty(dealerId: string, value: number) {
    const before = { loyalty: { ...this.state.loyalty } };
    this.state.loyalty[dealerId] = value;
    for (const m of MISSIONS) {
      if (m.dealerId !== dealerId || !m.minLoyalty || this.state.done.includes(m.id)) continue;
      if (!missionUnlocked(m, before) && missionUnlocked(m, this.state)) this.cb.toast(`🔓 New job unlocked: ${m.title}. Check Missions.`, "good");
    }
  }

  get activeMission() {
    return MISSIONS.find(m => m.id === this.activeMissionId) ?? null;
  }

  selectMission(id: string): boolean {
    const def = MISSIONS.find(m => m.id === id);
    if (!def || !missionUnlocked(def, this.state) || this.state.done.includes(id)) return false;
    this.activeMissionId = id;
    this.missionStage = "";
    this.updateMissionGuidance();
    return true;
  }

  setMissionWaypoint(enabled: boolean) {
    this.missionWaypointEnabled = enabled;
    this.missionStage = "";
    if (!enabled && this.navigation.label.startsWith("Mission:")) this.navigation.cancel();
    if (enabled) this.updateMissionGuidance();
  }

  cancelMission() {
    if (this.navigation.label.startsWith("Mission:")) this.navigation.cancel();
    this.activeMissionId = null;
    this.missionStage = "";
  }

  missionInstruction(): string {
    const m = this.activeMission;
    if (!m) return "";
    if (m.dealerId && !m.minLoyalty) return `${m.desc}. Follow the waypoint to the dealer.`;
    if (m.multiplayer) return `${m.desc}. Open Menu > Street Rivals to meet real players. These contracts count city-wide.`;
    if (m.type === "mod_car") return "Visit a 🔧 Mechanic shop or your Garage, open the bay and buy a modification.";
    if (m.type === "chop") return !this.car || this.car.model === "bicycle"
      ? "Find and steal a car. The chop-shop route appears once you’re driving."
      : this.state.stars > 0 ? "Lose the police, then deliver this car to the marked chop shop."
      : "Drive to the marked chop shop and choose Chop it.";
    if (m.minLoyalty) return `${m.desc}. Counts anywhere in the city.`;
    return `${m.desc}. Follow the waypoint to ${DISTRICTS[m.district].name}.`;
  }

  updateMissionGuidance() {
    const m = this.activeMission;
    if (!m) return;
    if (this.state.done.includes(m.id)) { this.cancelMission(); return; }
    if (!this.missionWaypointEnabled) return;
    if (m.multiplayer) {
      if (this.navigation.label.startsWith("Mission:")) this.navigation.cancel();
      return;
    }
    const hasCar = this.car && this.car.model !== "bicycle";
    const stage = `${m.id}:${this.state.missions[m.id] ?? 0}:${m.type === "chop" ? Boolean(hasCar) : "objective"}`;
    if (this.missionStage === stage) return;
    this.missionStage = stage;
    if (m.type === "chop" && !hasCar) {
      if (this.navigation.label.startsWith("Mission:")) this.navigation.cancel();
      return;
    }
    const nearest = <T extends {x:number;y:number}>(points: T[]) =>
      points.sort((a,b) => dist(a.x,a.y,this.x,this.y) - dist(b.x,b.y,this.x,this.y))[0];
    const buildings = this.world.buildings.filter(b => b.district === m.district);
    let goal: {x:number;y:number} | undefined;
    if (m.dealerId && !m.minLoyalty) {
      goal = this.world.dealers.find(d => d.id === m.dealerId);
    } else if (m.type === "mod_car") {
      const b = nearest(this.world.buildings.filter(b => b.kind === "mechanic"));
      if (b) goal = { x: b.doorX, y: b.doorY + (b.doorSide === "bottom" ? 18 : -18) };
    } else if (m.type === "chop" || m.type === "sell") {
      const b = nearest(buildings.filter(b => b.kind === "pawn"));
      if (b) goal = { x: b.doorX, y: b.doorY + (b.doorSide === "bottom" ? 18 : -18) };
    } else if (m.type === "trash") {
      goal = nearest(this.world.trash.filter(b => districtAt(b.x,b.y) === m.district && this.trashCooldownRemaining(b) === 0));
    } else if (m.type === "buy") {
      goal = nearest(this.world.dealers.filter(d => d.district === m.district));
    } else if (m.type === "breakin") {
      const b = nearest(buildings.filter(b => m.district === "industrial" ? b.kind === "warehouse" : m.district === "uptown" ? b.kind === "mansion" : b.purchasable));
      if (b) goal = {x:b.doorX,y:b.doorY + (b.doorSide === "bottom" ? 18 : -18)};
    } else if (m.type === "curb") {
      goal = nearest(this.curbs.filter(c => !this.curbTaken.has(c.id) && districtAt(c.x,c.y) === m.district));
    }
    if (!goal) {
      const b = buildings[0];
      if (b) goal = {x: b.bx * BLOCK_PX + 32, y: b.by * BLOCK_PX + 32};
    }
    if (goal) this.navigation.start(this.world, this, goal, `Mission: ${m.title}`, m.type === "chop" ? 65 : 30);
  }

  policeCanSee(): boolean {
    const visible = (p: {x:number;y:number}, range: number) =>
      dist(p.x,p.y,this.x,this.y) < range * this.vision && clearPoliceSight(this.world,p,this);
    return this.npcs.some(n => n.kind === "cop" && n.mode !== "dead" && visible(n,340)) ||
      this.cars.some(c => c.police && c.mode !== "wreck" && visible(c,480));
  }

  tryHide(spot: HidingSpot): boolean {
    if (this.car || this.breaking || this.heist || dist(this.x,this.y,spot.x,spot.y) > 40) return false;
    if (this.state.stars > 0 && this.policeCanSee()) {
      this.cb.toast("Break police line of sight before hiding.", "bad");
      return false;
    }
    this.hiding = spot;
    this.heat = 0;
    const place = spot.kind === "bush" ? "a bush" : spot.kind === "can" ? "a trash can" : "a dumpster";
    this.cb.toast(
      this.state.stars > 0
        ? `Hidden in ${place}. Stay still to lose the police.`
        : `Hidden in ${place}. Move or tap Leave to pop back out.`,
      "info",
    );
    return true;
  }

  get capacity() {
    return capacityOf(this.state);
  }
  get carried() {
    return weightOf(this.state.inventory);
  }
  freeSpace() {
    return this.capacity - this.carried;
  }

  /** Adds items if there's room in your bag. Returns false if it's full. */
  addItem(key: string, n = 1, quiet = false): boolean {
    if (!Number.isSafeInteger(n) || n <= 0 ||
      ["__proto__", "prototype", "constructor", "__laced"].includes(key)) return false;
    const w = (ITEMS[key]?.w ?? 1) * n;
    if (w > this.freeSpace()) {
      if (!quiet) this.cb.toast("🎒 Bag full! Stash stuff at Casper's or pawn it.", "bad");
      return false;
    }
    this.state.inventory[key] = (this.state.inventory[key] ?? 0) + n;
    return true;
  }

  get high() {
    return this.highUntil > this.time;
  }


  // ---------------- curb alerts ----------------
  refreshCurbs() {
    const win = Math.floor(gameNow() / 150000);
    if (win === this.curbWindow) return;
    this.curbWindow = win;
    const r = rng(win * 7919 + 13);
    const homes = this.world.buildings.filter((b) => b.kind === "house" || b.kind === "mansion" || b.kind === "apartment" || b.kind === "traphouse");
    const curbs: Curb[] = [];
    const used = new Set<number>();
    const furniture = ["couch", "fridge", "tv", "lamp", "chair", "treadmill", "toys", "clothes", "toaster", "speaker", "xbox", "screwdriver", "jiggler"];
    for (let i = 0; i < 70; i++) {
      const b = homes[Math.floor(r() * homes.length)];
      if (used.has(b.id)) continue;
      used.add(b.id);
      const charity = r() < 0.22;
      const count = 1 + Math.floor(r() * 3);
      const items: string[] = [];
      for (let k = 0; k < count; k++) {
        items.push(charity ? (r() < 0.5 ? "toys" : "clothes") : furniture[Math.floor(r() * furniture.length)]);
      }
      const x = b.doorX + (r() < 0.5 ? -30 : 30);
      const y = b.doorSide === "top" ? b.y - 22 : b.y + b.h + 22;
      curbs.push({ id: `${win}-${b.id}`, x, y, charity, items });
    }
    const flash = this.curbs.find(c => c.id === this.streetEvent?.curbId && !this.curbTaken.has(c.id));
    if (flash) curbs.push(flash);
    this.curbs = curbs;
  }

  // ---------------- spawning ----------------
  spawnPoint(minD: number, maxD: number, road = false) {
    const { bx, by } = blockOf(this.x, this.y);
    for (let i = 0; i < 12; i++) {
      const tbx = Math.max(0, Math.min(NB - 1, bx + randInt(-2, 2)));
      const tby = Math.max(0, Math.min(NB - 1, by + randInt(-2, 2)));
      const p = road ? randomRoadPoint(tbx, tby) : randomSidewalkPoint(tbx, tby);
      const d = dist(p.x, p.y, this.x, this.y);
      if (d >= minD && d <= maxD && !collidesBuilding(this.world, p.x, p.y, 10)) return p;
    }
    return null;
  }

  spawnNpc(kind: "ped" | "cop", minD = 520, maxD = 900) {
    if (this.inTutorial) return;
    const p = this.spawnPoint(minD, maxD);
    if (!p) return;
    this.npcs.push({
      id: this.nextId++,
      kind,
      x: p.x,
      y: p.y,
      dir: (Math.floor(Math.random() * 4) * Math.PI) / 2,
      hp: kind === "cop" ? 50 : 30,
      color: kind === "cop" ? "#1d4ed8" : pickOne(SHIRTS),
      skin: pickOne(SKINS),
      mode: kind === "cop" && this.state.stars > 0 ? "chase" : "walk",
      timer: 1 + Math.random() * 3,
      deadAt: 0,
      atkCd: 1,
      robbed: false,
    });
  }

  newCar(model: CarModelId, x: number, y: number, angle: number, mode: CarMode): Car {
    const m = CAR_MODELS[model];
    return {
      id: this.nextId++,
      x,
      y,
      angle,
      model,
      color: pickOne(m.colors),
      speed: 0,
      police: model === "police",
      mode,
      hp: m.hp,
      maxHp: m.hp,
      disabledUntil: 0,
      turnTimer: Math.random() * 3,
      traffic: null,
      fireAt: 0,
      wreckedAt: 0,
      alarmUntil: 0,
      stolen: false,
      hasDriver: mode === "traffic" || mode === "chase",
      steer: 0,
      braking: false,
    };
  }

  clearOfCars(x: number, y: number, r: number) {
    for (const c of this.cars) if (dist(c.x, c.y, x, y) < r) return false;
    return true;
  }

  spawnParked() {
    if (this.inTutorial) return;
    const { bx, by } = blockOf(this.x, this.y);
    for (let i = 0; i < 6; i++) {
      const tbx = Math.max(0, Math.min(NB - 1, bx + randInt(-2, 2)));
      const tby = Math.max(0, Math.min(NB - 1, by + randInt(-2, 2)));
      const p = randomParkingSpot(tbx, tby);
      const d = dist(p.x, p.y, this.x, this.y);
      if (d < 420 || d > 1000) continue;
      if (collidesBuilding(this.world, p.x, p.y, 12) || !this.clearOfCars(p.x, p.y, 60)) continue;
      this.cars.push(this.newCar(Math.random() < 0.25 ? "bicycle" : pickModel(tbx, tby), p.x, p.y, p.angle, "parked"));
      return;
    }
  }

  spawnTraffic(police: boolean, chase = false) {
    if (this.inTutorial) return;
    const { bx, by } = blockOf(this.x, this.y);
    for (let i = 0; i < 6; i++) {
      const tbx = Math.max(0, Math.min(NB - 1, bx + randInt(-2, 2)));
      const tby = Math.max(0, Math.min(NB - 1, by + randInt(-2, 2)));
      const p = randomLaneSpawn(tbx, tby);
      const d = dist(p.x, p.y, this.x, this.y);
      if (d < (chase ? 600 : 480) || d > 1000 || !this.clearOfCars(p.x, p.y, 70)) continue;
      const c = this.newCar(police ? "police" : pickModel(tbx, tby), p.x, p.y, headingAngle(p.heading), chase ? "chase" : "traffic");
      if (!chase) c.traffic = { heading: p.heading, x: p.x, y: p.y, lastNode: "", pending: null };
      c.speed = chase ? 200 : 90;
      this.cars.push(c);
      return;
    }
  }

  /** Put a car back into lane-following traffic from wherever it is. */
  snapToTraffic(c: Car) {
    const h = ((Math.round(c.angle / (Math.PI / 2)) % 4) + 4) % 4;
    const horiz = h === 0 || h === 2;
    const idx = Math.max(0, Math.min(NB, Math.round(((horiz ? c.y : c.x) - 32) / BLOCK_PX)));
    const perp = laneCoord(h, idx);
    if (horiz) c.y = perp;
    else c.x = perp;
    c.traffic = { heading: h, x: c.x, y: c.y, lastNode: "", pending: null };
    c.mode = "traffic";
  }

  // ---------------- main update ----------------
  update(dt: number) {
    if (this.paused) return;
    // A first animation-frame timestamp can precede renderer initialization.
    // Active cooldown time must never run backwards.
    dt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.05)) : 0;
    this.time += dt;
    const s = this.state;
    s.trashClock += dt;
    if (s.trashClock >= this.trashPruneAt) {
      this.trashPruneAt = s.trashClock + 1;
      s.trashCooldowns = sanitizeTrashProgress(s).trashCooldowns;
    }
    if (!this.inTutorial) this.refreshCurbs();

    // tweak meter
    s.tweak = Math.max(0, s.tweak - dt * 0.33);
    if (s.tweak <= 0) {
      s.health -= dt * 0.6;
      if (Math.random() < dt * 0.05) this.cb.toast("😖 You're fiending hard. Find a dealer!", "bad");
    } else {
      this.regen += dt;
      if (this.regen > 3 && s.health < 100) {
        s.health = Math.min(100, s.health + 1);
        this.regen = 0;
      }
    }
    // Smooth energy curve: speed drains continuously as tweak falls, so low
    // energy visibly slows you down instead of flipping between tiers.
    const mult = this.high ? 1.75 : 0.55 + 0.6 * Math.min(1, Math.max(0, s.tweak / 100));

    // input
    let ix = this.input.x;
    let iy = this.input.y;
    if (this.keys.has("a") || this.keys.has("arrowleft")) ix -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) ix += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) iy -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) iy += 1;
    const mag = Math.min(1, Math.hypot(ix, iy));
    if (mag > 0.05) this.hiding = null;

    const startX = this.x, startY = this.y;
    const onFoot = !this.car;
    let walkedOnFoot = 0;
    if (this.car) {
      const pedals = this.vehicleControls;
      this.drivePlayer(dt, ix, iy, pedals ? Math.max(Math.abs(pedals.steer),pedals.gas,pedals.brake) : mag);
    } else if (mag > 0.05) {
      const sp = 125 * mult * (1 + skillBonus(s.skills, "fitness"));
      const vx = (ix / Math.max(1, Math.hypot(ix, iy))) * sp;
      const vy = (iy / Math.max(1, Math.hypot(ix, iy))) * sp;
      this.angle = Math.atan2(vy, vx);
      const wantX = this.x + vx * dt;
      if (!collidesBuilding(this.world, wantX, this.y, 10)) this.x = wantX;
      const wantY = this.y + vy * dt;
      if (!collidesBuilding(this.world, this.x, wantY, 10)) this.y = wantY;
      // Fitness counts the real step, never the teleport across the city edge.
      walkedOnFoot = Math.min(40, dist(startX, startY, this.x, this.y));
      // Reaching the city limit folds you around to the far side instead of a wall.
      const ME = 12;
      let wrapDx = 0, wrapDy = 0;
      if (wantX < ME) wrapDx = WORLD_PX - ME * 2;
      else if (wantX > WORLD_PX - ME) wrapDx = -(WORLD_PX - ME * 2);
      if (wantY < ME) wrapDy = WORLD_PX - ME * 2;
      else if (wantY > WORLD_PX - ME) wrapDy = -(WORLD_PX - ME * 2);
      if ((wrapDx || wrapDy) && !this.tryWrap(wrapDx, wrapDy)) {
        this.x = Math.max(10, Math.min(WORLD_PX - 10, this.x));
        this.y = Math.max(10, Math.min(WORLD_PX - 10, this.y));
      }
    }

    if (this.inTutorial) {
      this.x = Math.max(TRAINING_BOUNDS.minX, Math.min(TRAINING_BOUNDS.maxX, this.x));
      this.y = Math.max(TRAINING_BOUNDS.minY, Math.min(TRAINING_BOUNDS.maxY, this.y));
      if (this.car) { this.car.x = this.x; this.car.y = this.y; }
    }
    // Only controlled, collision-resolved displacement, before NPC impacts or
    // respawns. Coasting without input and bicycle travel grant no driving XP.
    if (onFoot && mag > 0.05 && dt > 0) {
      this.trainSkill("fitness", walkedOnFoot * TRAINING.fitness);
      this.trainStreet(0, walkedOnFoot / 12);
    }
    if (!onFoot && this.car && dt > 0) this.trainStreet(4, dist(startX, startY, this.x, this.y) / 10);
    this.updateHotwire(dt);
    this.updateBreaking(dt);
    if (!this.inTutorial) this.updateNpcs(dt);
    if (!this.inTutorial) updateBots(this, dt);
    this.updateCars(dt);
    this.updateWanted(dt);
    this.updateWorldEvent();
    tickStreetEvents(this, dt);
    this.updateMissionGuidance();

    // remote players lerp
    for (const o of this.others.values()) {
      o.x += (o.tx - o.x) * Math.min(1, dt * 4);
      o.y += (o.ty - o.y) * Math.min(1, dt * 4);
    }
    for (const f of this.floats) {
      f.t += dt;
      f.y -= dt * 30;
    }
    this.floats = this.floats.filter((f) => f.t < 1.6);
    this.hurt = Math.max(0, this.hurt - dt * 2);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.swing = Math.max(0, this.swing - dt * 4);

    this.computeTarget();

    if (s.health <= 0) this.die("You died. The streets won.");
  }

  updateNpcs(dt: number) {
    const s = this.state;
    const kind = DISTRICTS[this.district].kind;
    const pedTarget = kind === "city" ? 26 : kind === "slum" ? 18 : kind === "industrial" ? 8 : 12;
    const ev = this.worldEvent;
    const crackdown = ev?.kind === "crackdown" && dist(ev.x, ev.y, this.x, this.y) < 650;
    const copTarget = 2 + s.stars * 2 + (crackdown ? 4 : 0);
    let peds = 0;
    let cops = 0;
    for (const n of this.npcs) {
      if (n.mode === "dead") continue;
      if (n.kind === "ped") peds++;
      else cops++;
    }
    if (peds < pedTarget && Math.random() < 0.3) this.spawnNpc("ped");
    if (cops < copTarget && Math.random() < (s.stars > 0 ? 0.06 : 0.02)) this.spawnNpc("cop", s.stars > 0 ? 450 : 520, 800);

    for (const n of this.npcs) {
      if (n.mode === "dead") continue;
      if ((n.stunUntil ?? 0) > this.time) {
        continue;
      }
      n.atkCd -= dt;
      const dp = dist(n.x, n.y, this.x, this.y);
      if (n.kind === "cop" && !this.inTutorial && s.stars > 0) n.mode = "chase";
      if (n.kind === "cop" && (this.inTutorial || s.stars === 0) && n.mode === "chase") n.mode = "walk";

      let speed = 40;
      if (n.mode === "walk") {
        n.timer -= dt;
        if (n.timer <= 0) {
          n.dir = (Math.floor(Math.random() * 4) * Math.PI) / 2;
          n.timer = 2 + Math.random() * 4;
        }
      } else if (n.mode === "flee") {
        speed = 105;
        n.dir = Math.atan2(n.y - this.y, n.x - this.x);
        n.timer -= dt;
        if (n.timer <= 0) n.mode = "walk";
      } else if (n.mode === "chase") {
        speed = this.car ? 148 : 106 + s.stars * 7;
        const target = this.hiding ? this.lastPolicePosition : this;
        n.dir = target ? Math.atan2(target.y - n.y, target.x - n.x) : n.dir;
        if (this.hiding && (!target || dist(n.x,n.y,target.x,target.y) < 35)) speed = 0;
        if (n.timer > 0) {
          n.timer -= dt;
          n.dir += Math.PI / 2;
        }
        if (dp < 18) speed = 0;
        // shooting / tasing
        if (!this.hiding && s.stars >= 2 && dp < 200 && n.atkCd <= 0 && clearPoliceSight(this.world,n,this)) {
          n.atkCd = 1.7;
          if (Math.random() < 0.45) {
            s.health -= 5;
            this.hurt = 1;
            this.float("💥 -5", "#ff4d4d");
          } else {
            this.float("pew", "#9ca3af", n.x, n.y - 16);
          }
        }
      }
      const nx = n.x + Math.cos(n.dir) * speed * dt;
      const ny = n.y + Math.sin(n.dir) * speed * dt;
      const blocked = collidesBuilding(this.world, nx, ny, 9) || nx < 8 || ny < 8 || nx > WORLD_PX - 8 || ny > WORLD_PX - 8;
      if (!blocked) {
        n.x = nx;
        n.y = ny;
      } else if (n.mode === "chase") {
        // try sliding
        if (!collidesBuilding(this.world, nx, n.y, 9)) n.x = nx;
        else if (!collidesBuilding(this.world, n.x, ny, 9)) n.y = ny;
        else n.timer = 0.6;
      } else {
        n.dir += Math.PI / 2;
        n.timer = 1 + Math.random() * 2;
      }
    }
    // despawn
    this.npcs = this.npcs.filter((n) => {
      if (n.mode === "dead") return this.time - n.deadAt < 12;
      const d = dist(n.x, n.y, this.x, this.y);
      return d < 1300;
    });
  }

  drivePlayer(dt: number, ix: number, iy: number, mag: number) {
    const c = this.car!;
    const m = CAR_MODELS[c.model];
    const mods = vehicleStatMultipliers(c.custom);
    const dmgMul = c.hp < c.maxHp * 0.3 ? 0.6 : 1;
    const maxSp = m.maxSpeed * mods.speedMul * dmgMul * (c.fireAt > 0 ? 0.5 : 1);
    const accelRate = m.accel * mods.accelMul;
    const grip = m.grip * mods.gripMul * (c.model === "bicycle" ? 1 : 1 + skillBonus(this.state.skills, "driving"));
    c.braking = false;
    if (this.vehicleControls) {
      const {steer,gas,brake,reverse}=this.vehicleControls;
      // A stationary steering stick never acts as a throttle or spins the car.
      const rolling = Math.min(1,Math.abs(c.speed)/60);
      c.angle += steer * grip * dt * rolling * Math.sign(c.speed);
      c.steer = steer*.5;
      if (brake > 0) {
        // Brake wins if both pedals are held. Stop at zero; never auto-reverse.
        const remaining = Math.max(0,Math.abs(c.speed)-maxSp*2.5*brake*dt);
        c.speed = Math.sign(c.speed)*remaining;
        c.braking = true;
      } else if (gas > 0) {
        const target = (reverse ? -.3 : 1)*maxSp*gas;
        const speedingUp = target*c.speed >= 0 && Math.abs(target)>Math.abs(c.speed);
        const accel = speedingUp ? drivingAcceleration(this.state.tweak) : 1;
        c.braking = !speedingUp && Math.abs(c.speed)>20;
        c.speed += (target-c.speed)*Math.min(1,dt*accelRate*accel);
      } else {
        c.speed *= Math.pow(.2,dt);
      }
    } else if (mag > 0.15) {
      const ta = Math.atan2(iy, ix);
      let da = ta - c.angle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const facing = Math.cos(da);
      if (facing < -0.6 && c.speed < 40) {
        // reverse
        const reverseTarget = -maxSp * 0.3 * mag;
        const acceleration = c.speed <= 0 && reverseTarget < c.speed ? drivingAcceleration(this.state.tweak) : 1;
        c.speed += (reverseTarget - c.speed) * Math.min(1, dt * 2 * mods.accelMul * acceleration);
        const turn = grip * 0.5 * dt;
        const rda = da > 0 ? da - Math.PI : da + Math.PI;
        c.angle += Math.abs(rda) < turn ? rda : Math.sign(rda) * turn;
        c.steer = -Math.sign(rda) * 0.4;
      } else {
        const speedFactor = Math.min(1, Math.abs(c.speed) / 60 + 0.25);
        const turn = grip * dt * speedFactor;
        c.angle += Math.abs(da) < turn ? da : Math.sign(da) * turn;
        c.steer = Math.max(-0.5, Math.min(0.5, da));
        const target = maxSp * mag * Math.max(0.25, facing);
        if (target < c.speed - 20) c.braking = true;
        const acceleration = c.speed >= 0 && target > c.speed ? drivingAcceleration(this.state.tweak) : 1;
        c.speed += (target - c.speed) * Math.min(1, dt * accelRate * (target < c.speed ? 1.8 : 1) * acceleration);
      }
    } else {
      c.speed *= Math.pow(0.2, dt);
      c.steer *= 0.8;
      c.braking = Math.abs(c.speed) > 20;
    }
    const startX = c.x, startY = c.y;
    const nx = c.x + Math.cos(c.angle) * c.speed * dt;
    const ny = c.y + Math.sin(c.angle) * c.speed * dt;
    const rad = m.wid + 4;
    // Driving off the city limit folds you around to the far side, no crash.
    const ME = 12;
    if (nx < ME || ny < ME || nx > WORLD_PX - ME || ny > WORLD_PX - ME) {
      const wx = nx < ME ? WORLD_PX - ME - 2 : nx > WORLD_PX - ME ? ME + 2 : nx;
      const wy = ny < ME ? WORLD_PX - ME - 2 : ny > WORLD_PX - ME ? ME + 2 : ny;
      if (this.tryWrap(wx - this.x, wy - this.y)) {
        this.angle = c.angle;
        if (c.model !== "bicycle" && dt > 0) this.trainSkill("driving", Math.min(40, dist(startX, startY, c.x, c.y)) * TRAINING.driving);
        return;
      }
      // No room on the far side: stop at the limit instead of crashing through.
      c.speed *= 0.5;
      this.x = Math.max(10, Math.min(WORLD_PX - 10, this.x));
      this.y = Math.max(10, Math.min(WORLD_PX - 10, this.y));
      c.x = this.x; c.y = this.y;
      this.angle = c.angle;
      return;
    }
    if (collidesBuilding(this.world, nx, ny, rad) || nx < 10 || ny < 10 || nx > WORLD_PX - 10 || ny > WORLD_PX - 10) {
      const impact = Math.abs(c.speed);
      if (impact > 120) {
        this.damageCar(c, (impact - 100) * 0.12);
        this.fx.push({ kind: "spark", x: c.x + Math.cos(c.angle) * m.len, y: c.y + Math.sin(c.angle) * m.len });
        if (impact > 220) this.fx.push({ kind: "glass", x: c.x, y: c.y });
        this.hurt = Math.min(1, impact / 500);
      }
      // try sliding along the wall
      if (!collidesBuilding(this.world, nx, c.y, rad)) c.x = nx;
      else if (!collidesBuilding(this.world, c.x, ny, rad)) c.y = ny;
      c.speed *= impact > 120 ? -0.25 : 0.5;
    } else {
      c.x = nx;
      c.y = ny;
    }
    this.x = c.x;
    this.y = c.y;
    this.angle = c.angle;
    if (c.model !== "bicycle" && mag > 0.15 && dt > 0) {
      this.trainSkill("driving", Math.min(40, dist(startX, startY, c.x, c.y)) * TRAINING.driving);
    }
    // run over peds
    if (Math.abs(c.speed) > 80) {
      for (const n of this.npcs) {
        if (n.mode === "dead") continue;
        if (dist(n.x, n.y, c.x, c.y) < m.len) {
          this.killNpc(n, true);
          c.speed *= 0.85;
          this.damageCar(c, 3);
        }
      }
      for (const b of this.bots) {
        if (b.mode === "down") continue;
        if (dist(b.x, b.y, c.x, c.y) < m.len) {
          this.knockOutBot(b, true, false);
          c.speed *= 0.85;
          this.damageCar(c, 3);
        }
      }
    }
    // hit other cars
    for (const o of this.cars) {
      if (o === c) continue;
      const om = CAR_MODELS[o.model];
      const d = dist(o.x, o.y, c.x, c.y);
      const minD = (m.len + om.len) * 0.62;
      if (d < minD && d > 0.01) {
        const nxv = (o.x - c.x) / d;
        const nyv = (o.y - c.y) / d;
        const rel = Math.abs(c.speed - (o.mode === "traffic" ? o.speed : 0) * Math.cos(o.angle - c.angle));
        const push = minD - d;
        o.x += nxv * push * 0.7;
        o.y += nyv * push * 0.7;
        c.x -= nxv * push * 0.3;
        c.y -= nyv * push * 0.3;
        if (rel > 70) {
          const dmg = rel * 0.09;
          this.damageCar(o, dmg * 1.3 * mods.ramMul);
          this.damageCar(c, (dmg * 0.7) / mods.hpMul);
          this.fx.push({ kind: "spark", x: (o.x + c.x) / 2, y: (o.y + c.y) / 2 });
          this.hurt = Math.min(1, rel / 600);
          if (o.mode === "traffic") o.speed = 0;
          if (o.police && o.mode !== "wreck") this.ensureStars(Math.min(5, this.state.stars + 1), "Rammed a police cruiser");
          else if (o.hasDriver && rel > 160 && this.state.stars === 0 && Math.random() < 0.5) this.addStars(1, "Hit and run");
        }
        c.speed *= 0.7;
        o.alarmUntil = Math.max(o.alarmUntil, o.mode === "parked" && Math.random() < CAR_MODELS[o.model].alarm ? this.time + 6 : 0);
      }
    }
  }

  damageCar(c: Car, amount: number) {
    if (c.mode === "wreck" || amount <= 0) return;
    c.hp -= amount * (c === this.car && this.state.crewPerks.includes("convoy") ? 0.75 : 1);
    if (c.model === "bicycle" && c.hp <= 0) {
      if (this.car === c) this.exitCar(true);
      c.mode = "wreck";
      c.wreckedAt = this.time;
      c.hp = 0;
      c.speed = 0;
      c.hasDriver = false;
      return;
    }
    if (c.hp <= 0 && c.fireAt === 0) {
      c.hp = 0;
      c.fireAt = this.time + 4.5;
      if (c === this.car) this.cb.toast("🔥 Your ride is on fire! GET OUT!", "bad");
    }
  }

  explode(c: Car) {
    c.mode = "wreck";
    c.wreckedAt = this.time;
    c.speed = 0;
    c.hasDriver = false;
    c.traffic = null;
    this.fx.push({ kind: "boom", x: c.x, y: c.y });
    if (this.car === c) {
      this.exitCar(true);
      this.state.health -= 60;
      this.hurt = 1;
      this.cb.toast("💥 KABOOM. You were still inside.", "bad");
    } else if (dist(this.x, this.y, c.x, c.y) < 80) {
      this.state.health -= 30;
      this.hurt = 1;
      this.float("💥 -30", "#ff4d4d");
    }
    for (const n of this.npcs) if (n.mode !== "dead" && dist(n.x, n.y, c.x, c.y) < 70) this.killNpc(n, true);
    for (const o of this.cars) if (o !== c && dist(o.x, o.y, c.x, c.y) < 65) this.damageCar(o, 70);
    if (dist(this.x, this.y, c.x, c.y) < 500 && this.witnessed()) this.ensureStars(1, "Explosion");
  }

  driveTraffic(c: Car, dt: number) {
    const t = c.traffic!;
    const m = CAR_MODELS[c.model];
    const ax = Math.cos(headingAngle(t.heading));
    const ay = Math.sin(headingAngle(t.heading));
    const ahead = (ox: number, oy: number, range: number) => {
      const dx = ox - c.x;
      const dy = oy - c.y;
      const f = dx * ax + dy * ay;
      const side = Math.abs(-dx * ay + dy * ax);
      return f > 0 && f < range && side < 15;
    };
    let blocked = false;
    let byPlayer = false;
    if (ahead(this.x, this.y, m.len + 36)) {
      blocked = true;
      byPlayer = !this.car || this.car.speed < 30;
    }
    if (!blocked)
      for (const o of this.cars) {
        if (o !== c && o !== this.car && ahead(o.x, o.y, m.len + 38)) {
          blocked = true;
          break;
        }
      }
    if (!blocked)
      for (const n of this.npcs) {
        if (n.mode !== "dead" && ahead(n.x, n.y, m.len + 18)) {
          blocked = true;
          break;
        }
      }
    const cruise = Math.min(170, m.maxSpeed * 0.45) * (t.pending ? 0.6 : 1);
    const target = blocked ? 0 : cruise;
    c.braking = blocked || !!t.pending;
    c.speed += (target - c.speed) * Math.min(1, dt * (blocked ? 7 : 1.4));
    c.turnTimer -= dt;
    if (byPlayer && c.turnTimer <= 0 && c.speed < 10) {
      c.turnTimer = 3 + Math.random() * 3;
      this.float(pickOne(["📯 HONK!", "📯 MOVE!", "📯 BEEEP", "📯 Get outta the road!"]), "#fde68a", c.x, c.y - 20);
    }
    t.x = c.x + ax * c.speed * dt;
    t.y = c.y + ay * c.speed * dt;
    trafficStep(t);
    c.x = t.x;
    c.y = t.y;
    const ta = headingAngle(t.heading);
    let da = ta - c.angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    c.angle += da * Math.min(1, dt * 9);
    c.steer = Math.max(-0.5, Math.min(0.5, da));
  }

  driveChase(c: Car, dt: number) {
    const s = this.state;
    const m = CAR_MODELS[c.model];
    if (c.disabledUntil > this.time) {
      c.speed *= Math.pow(0.2, dt);
    } else {
      const target = this.hiding ? this.lastPolicePosition ?? c : this;
      const ta = Math.atan2(target.y - c.y, target.x - c.x) + (c.turnTimer > 0 ? Math.PI / 2 : 0);
      c.turnTimer -= dt;
      let da = ta - c.angle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const turn = 3 * dt;
      c.angle += Math.abs(da) < turn ? da : Math.sign(da) * turn;
      c.steer = Math.max(-0.5, Math.min(0.5, da));
      const want = this.hiding && dist(c.x,c.y,target.x,target.y) < 80 ? 0 : Math.min(m.maxSpeed * 0.85, 290 + s.stars * 18);
      c.speed += (want - c.speed) * Math.min(1, dt);
    }
    const nx = c.x + Math.cos(c.angle) * c.speed * dt;
    const ny = c.y + Math.sin(c.angle) * c.speed * dt;
    if (collidesBuilding(this.world, nx, ny, m.wid + 4)) {
      c.speed *= 0.3;
      c.turnTimer = 0.7;
    } else {
      c.x = nx;
      c.y = ny;
    }
    // ram player
    if (s.stars >= 3 && dist(c.x, c.y, this.x, this.y) < 34) {
      if (this.car && c.speed > 80) {
        const pc = this.car;
        this.damageCar(pc, 15);
        this.fx.push({ kind: "spark", x: (pc.x + c.x) / 2, y: (pc.y + c.y) / 2 });
        if (Math.random() < 0.35) {
          this.exitCar();
          pc.disabledUntil = this.time + 30;
          this.cb.toast("🚓 PIT maneuver! You got knocked out of your ride.", "bad");
        }
        c.speed = 0;
        c.disabledUntil = this.time + 2;
      } else if (!this.car && c.speed > 120) {
        s.health -= 15;
        this.hurt = 1;
        this.float("🚓 -15", "#ff4d4d");
        c.speed = 0;
        c.disabledUntil = this.time + 2;
      }
    }
  }

  updateCars(dt: number) {
    const s = this.state;
    let parked = 0;
    let traffic = 0;
    let chasers = 0;
    for (const c of this.cars) {
      if (c.mode === "parked" || c.mode === "abandoned") parked++;
      else if (c.mode === "traffic") traffic++;
      else if (c.mode === "chase") chasers++;
    }
    const kind = DISTRICTS[this.district].kind;
    const wantTraffic = kind === "city" ? 13 : kind === "industrial" ? 7 : kind === "slum" ? 6 : 8;
    if (parked < 10 && Math.random() < 0.08) this.spawnParked();
    if (traffic < wantTraffic && Math.random() < 0.08) this.spawnTraffic(Math.random() < 0.08);
    const wantChase = s.stars >= 3 ? s.stars - 1 : 0;
    if (chasers < wantChase && Math.random() < 0.02) this.spawnTraffic(true, true);

    for (const c of this.cars) {
      if (c.fireAt > 0 && c.mode !== "wreck" && this.time >= c.fireAt) {
        this.explode(c);
        continue;
      }
      if (c === this.car) continue;
      if (c.mode === "traffic") {
        if (c.police && s.stars >= 2 && dist(c.x, c.y, this.x, this.y) < 520) {
          c.mode = "chase";
          c.traffic = null;
        } else if (c.fireAt > 0) {
          c.mode = "abandoned";
          c.hasDriver = false;
          c.traffic = null;
        } else {
          this.driveTraffic(c, dt);
          continue;
        }
      }
      if (c.mode === "chase") {
        if (s.stars < 2) {
          this.snapToTraffic(c);
          continue;
        }
        this.driveChase(c, dt);
        continue;
      }
      // parked / abandoned / wreck: coast to a stop
      if (Math.abs(c.speed) > 1) {
        const nx = c.x + Math.cos(c.angle) * c.speed * dt;
        const ny = c.y + Math.sin(c.angle) * c.speed * dt;
        if (!collidesBuilding(this.world, nx, ny, 12)) {
          c.x = nx;
          c.y = ny;
        }
        c.speed *= Math.pow(0.05, dt);
      }
      if (c.alarmUntil > this.time && Math.random() < dt * 0.5) this.float("🚨", "#f87171", c.x, c.y - 20);
    }
    this.cars = this.cars.filter((c) => {
      if (c === this.car) return true;
      if (c.mode === "wreck" && this.time - c.wreckedAt > 40) return false;
      return dist(c.x, c.y, this.x, this.y) < 1400;
    });
  }

  // ---------------- hotwiring ----------------
  hotwire: { car: Car; t: number; need: number; sx: number; sy: number; tool: string; item: string } | null = null;

  updateHotwire(dt: number) {
    const h = this.hotwire;
    if (!h) return;
    if (this.car || !this.cars.includes(h.car) || h.car.mode !== "parked" || !(this.state.inventory[h.item] > 0) || dist(this.x, this.y, h.sx, h.sy) > 14) {
      this.hotwire = null;
      this.float("Hotwire interrupted", "#9ca3af");
      return;
    }
    h.t += dt;
    if (Math.random() < dt * 3) this.fx.push({ kind: "spark", x: h.car.x, y: h.car.y });
    if (h.t >= h.need) {
      this.hotwire = null;
      if (h.car.model !== "bicycle" && !h.car.stolen) this.trainSkill("hotwiring", TRAINING.hotwire);
      this.markAction("hotwireDone");
      this.float("🔑 Ready to drive!", "#4ade80");
      this.enterCar(h.car);
    }
  }

  enterCar(c: Car) {
    const s = this.state;
    if (!c.stolen) {
      s.stats.cars++;
      this.emit("steal");
    }
    c.stolen = true;
    c.mode = "player";
    c.traffic = null;
    c.hasDriver = true;
    c.speed = 0;
    this.car = c;
    this.markAction("enterCar");
    this.state.vehicleModel = c.model;
    this.state.activeVehicleCustom = c.custom ? sanitizeVehicleCustom(c.custom) : null;
    this.cb.toast(`🚗 ${CAR_MODELS[c.model].name}${c.model === "police" ? " — the radio is going crazy" : ""}`, "info");
  }

  updateWanted(dt: number) {
    const s = this.state;
    if (this.inTutorial) {
      if (s.stars > 0) s.stars = 0;
      this.arrest = 0;
      this.heat = 0;
      this.chaseMax = 0;
      this.pursuitSeen = false;
      return;
    }
    const seen = this.policeCanSee();
    if (s.stars > 0 && seen && !this.hiding) this.pursuitSeen = true;
    if (!this.hiding && seen) this.lastPolicePosition = {x:this.x,y:this.y};
    // Concealment works until an officer searches within arm's reach.
    if (this.hiding && (this.npcs.some(n => n.kind === "cop" && n.mode !== "dead" &&
      dist(n.x,n.y,this.x,this.y) < 35 && clearPoliceSight(this.world,n,this)) ||
      this.cars.some(c => c.police && c.mode !== "wreck" &&
        dist(c.x,c.y,this.x,this.y) < 45 && clearPoliceSight(this.world,c,this)))) {
      this.hiding = null;
      this.heat = 0;
      this.cb.toast("Police found your hiding place! Run!", "bad");
    }
    if (s.stars <= 0) {
      this.pursuitSeen = false;
      this.arrest = Math.max(0, this.arrest - dt);
      return;
    }
    let nearest = Infinity;
    let touching = false;
    for (const n of this.npcs) {
      if (n.kind !== "cop" || n.mode === "dead") continue;
      const d = dist(n.x, n.y, this.x, this.y);
      nearest = Math.min(nearest, d);
      if (d < 24) touching = true;
    }
    for (const c of this.cars) {
      if (c.mode === "chase") nearest = Math.min(nearest, dist(c.x, c.y, this.x, this.y));
    }
    if (touching && (!this.car || Math.abs(this.car.speed) < 25)) {
      this.arrest += dt * 0.5;
      if (this.arrest >= 1) {
        if (this.car) this.exitCar();
        this.bust();
        return;
      }
    } else {
      this.arrest = Math.max(0, this.arrest - dt * 0.5);
    }
    if (this.hiding || (!seen && nearest > 480)) {
      this.heat += dt;
      if (this.heat > 7.5 * (1 - skillBonus(s.skills, "stealth"))) {
        this.heat = 0;
        s.stars -= 1;
        if (s.stars <= 0) {
          s.stars = 0;
          this.cb.toast("😮‍💨 You lost the cops.", "good");
          if (this.chaseMax >= 2) this.emit("escape");
          if (this.pursuitSeen) this.trainSkill("stealth", TRAINING.escape);
          this.pursuitSeen = false;
          this.chaseMax = 0;
        } else {
          this.cb.toast(`Wanted level dropped to ${"★".repeat(s.stars)}`, "info");
        }
      }
    } else {
      this.heat = 0;
    }
  }

  computeTarget() {
    if (this.hiding) { this.target = {type:"unhide"}; return; }
    if (this.car) {
      const garage = this.nearbyGarage();
      if (garage) {
        this.target = { type: "garage", building: garage };
        return;
      }
      let chop: Building | null = null;
      for (const b of this.world.buildings) {
        if (b.kind === "pawn" && dist(b.doorX, b.doorY, this.x, this.y) < 90) chop = b;
      }
      this.target = chop ? { type: "chop", building: chop } : { type: "exitcar" };
      return;
    }
    let best: Target = null;
    let bestD = Infinity;
    const consider = (t: Target, d: number, range: number, bias = 0) => {
      if (d < range && d - bias < bestD) {
        best = t;
        bestD = d - bias;
      }
    };
    if (this.state.stars > 0) {
      for (const spot of hidingSpots(this.world))
        consider({type:"hide",spot},dist(this.x,this.y,spot.x,spot.y),40,30);
      // Flashing cash at the nearest cop can make the whole problem go away.
      if (!this.car) {
        for (const n of this.npcs) {
          if (n.kind !== "cop" || n.mode === "dead") continue;
          const d = dist(this.x, this.y, n.x, n.y);
          if (d < 42 && this.state.cash >= this.bribeCost()) consider({ type: "bribe", npc: n }, d, 42, 26);
        }
      }
    } else {
      // Bushes are always hideable when on foot.
      for (const spot of hidingSpots(this.world)) {
        if (spot.kind !== "bush") continue;
        consider({ type: "hide", spot }, dist(this.x, this.y, spot.x, spot.y), 38, -2);
      }
    }
    for (const d of this.world.dealers) consider({ type: "dealer", dealer: d }, dist(d.x, d.y, this.x, this.y), 46, 20);
    for (const c of this.curbs) {
      if (this.curbTaken.has(c.id)) continue;
      const d = dist(c.x, c.y, this.x, this.y);
      if (d < 60) consider({ type: "curb", curb: c }, d, 40, 5);
    }
    for (const b of this.world.trash) {
      const md = Math.abs(b.x - this.x) + Math.abs(b.y - this.y);
      if (md >= 60) continue;
      const dd = dist(b.x, b.y, this.x, this.y);
      if (this.trashCooldownRemaining(b) > 0 && this.state.stars === 0) {
        // Already looted: let the player duck inside while waiting for it to refill.
        consider({ type: "hide", spot: { x: b.x, y: b.y, kind: b.kind === "dumpster" ? "dumpster" : "can" } }, dd, 34);
      } else {
        consider({ type: "trash", bin: b }, dd, 34);
      }
    }
    const { bx, by } = blockOf(this.x, this.y);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.world.blockIndex.get(`${bx + dx},${by + dy}`);
        if (!list) continue;
        if (!this.inTutorial) for (const b of list) consider({ type: "building", building: b }, dist(b.doorX, b.doorY, this.x, this.y), 34);
      }
    for (const n of this.npcs) {
      if (n.kind === "ped" && n.mode !== "dead" && !n.robbed) consider({ type: "ped", npc: n }, dist(n.x, n.y, this.x, this.y), 32);
    }
    for (const c of this.cars) {
      if (c.mode === "wreck" || c.mode === "chase" || c.fireAt > 0) continue;
      if (c.mode === "traffic" && c.speed > 70) continue;
      consider({ type: "car", car: c }, dist(c.x, c.y, this.x, this.y), CAR_MODELS[c.model].len + 26, 6);
    }
    this.target = best;
  }

  actionLabel(): string {
    const t = this.target;
    if (!t) return "";
    switch (t.type) {
      case "hide":
        return t.spot.kind === "can" ? "Hide in trash can" : `Hide in ${t.spot.kind}`;
      case "unhide":
        return "Leave hiding place";
      case "exitcar":
        return this.car?.model === "bicycle" ? "Dismount bicycle" : "Exit Car";
      case "garage":
        return "Store vehicle in garage";
      case "dealer":
        return `Meet ${t.dealer.name}`;
      case "building":
        if (t.building.kind === "hotdog") return "🌭 Casper's (Home)";
        return this.owned.get(t.building.id)?.ownerId === this.myId ? "🏠 Enter Property" : t.building.kind === "pawn" ? "💰 Pawn Shop" : t.building.kind === "gunshop" ? "🔫 Gun Shop" : t.building.kind === "mechanic" ? "🛠️ Mechanic Shop" : `🚪 ${t.building.name}`;
      case "trash": {
        const seconds = Math.ceil(this.trashCooldownRemaining(t.bin));
        if (seconds > 0) {
          return `Refills in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
        }
        return t.bin.kind === "dumpster" ? "Dumpster Dive" : "Dig Trash";
      }
      case "curb":
        return t.curb.charity ? "Take Charity Pile" : "Grab Curb Alert";
      case "ped":
        return "Pickpocket";
      case "car": {
        const name = CAR_MODELS[t.car.model].name;
        if (t.car.model === "bicycle") return t.car.stolen ? "Ride bicycle" : "Steal bicycle";
        if (t.car.mode === "abandoned") return `Get in ${name}`;
        if (t.car.mode === "traffic") return `🚗 Carjack ${name}`;
        return t.car.police ? "🚓 Hotwire Cop Car" : `🔧 Hotwire ${name}`;
      }
      case "chop":
        return `💰 Chop it ($${this.chopValue(this.car)})`;
      case "bribe":
        return `💵 Bribe Cop $${this.bribeCost()}`;
    }
  }

  // ---------------- actions ----------------
  interact() {
    const t = this.target;
    if (!t) return;
    const s = this.state;
    switch (t.type) {
      case "hide":
        this.tryHide(t.spot);
        this.computeTarget();
        break;
      case "unhide":
        this.hiding = null;
        this.heat = 0;
        this.computeTarget();
        break;
      case "garage":
        this.cb.toast(this.storeVehicle(t.building.id), "info");
        break;
      case "exitcar":
        this.exitCar();
        break;
      case "dealer":
        this.markAction("talk");
        this.cb.modal({ type: "dealer", dealer: t.dealer });
        break;
      case "building":
        this.markAction("talk");
        this.cb.modal({ type: "building", building: t.building });
        break;
      case "trash": {
        if (this.trashCooldownRemaining(t.bin) > 0) {
          this.float(this.actionLabel(), "#9ca3af");
          return;
        }
        s.trashCooldowns = sanitizeTrashProgress(s).trashCooldowns;
        s.trashCooldowns[trashBinKey(t.bin)] = s.trashClock + TRASH_COOLDOWN;
        s.stats.trash++;
        this.lastDig = {
          serial: (this.lastDig?.serial ?? 0) + 1,
          at: this.time,
          binId: t.bin.id,
          kind: t.bin.kind,
          x: t.bin.x,
          y: t.bin.y,
        };
        this.trainSkill("scavenging", TRAINING.trash);
        const rolls = t.bin.kind === "dumpster" ? 2 : 1;
        for (let i = 0; i < rolls; i++) this.trashLoot();
        this.emit("trash");
        this.trainStreet(2, 1);
        this.cb.searchedTrash?.();
        break;
      }
      case "curb": {
        const c = t.curb;
        if (this.curbTaken.has(c.id)) return;
        const need = c.items.reduce((a, it) => a + (ITEMS[it]?.w ?? 1), 0);
        if (need > this.freeSpace()) {
          this.cb.toast(`🎒 Too heavy! Needs ${need} space, you have ${this.freeSpace()}. Stash stuff at Casper's or pawn it.`, "bad");
          return;
        }
        this.curbTaken.add(c.id);
        this.markAction("curb");
        for (const it of c.items) this.addItem(it, 1, true);
        s.stats.curbs++;
        this.trainSkill("scavenging", TRAINING.curb);
        this.float(c.items.map((i) => ITEMS[i]?.emoji ?? "📦").join(" "), "#fde68a");
        this.cb.toast(`Scored: ${c.items.map((i) => ITEMS[i]?.name ?? i).join(", ")}`, "good");
        if (c.charity) {
          if (this.witnessed()) this.addStars(2, "Stole from a charity drive");
          else this.cb.toast("Nobody saw you rob the orphans... this time.", "info");
          this.emit("charity");
        }
        this.emit("curb");
        break;
      }
      case "ped":
        this.pickpocket(t.npc);
        break;
      case "car":
        this.stealCar(t.car);
        break;
      case "chop":
        this.chopCar(t.building);
        break;
      case "bribe":
        this.bribeCop(t.npc);
        break;
    }
  }

  trashLoot() {
    const s = this.state;
    const r = Math.random();
    if (r < TRASH_KEY_CHANCE) {
      const key = pickOne(Object.keys(ITEMS).filter(k => k.startsWith("keys_")));
      if (this.addItem(key)) this.float(`Rare find: ${ITEMS[key].name}`, "#fde68a");
    } else if (r < 0.25) {
      this.float(pickOne(["Just garbage", "Wet napkins", "A dead rat", "Smells like regret"]), "#9ca3af");
    } else if (r < 0.36) {
      const c = randInt(2, 25);
      s.cash += c;
      this.float(`+$${c}`, "#4ade80");
    } else if (r < 0.41) {
      s.health -= 8;
      this.hurt = 1;
      this.float("💉 Ouch! -8", "#f87171");
    } else if (r < 0.46) {
      s.health = Math.min(100, s.health + 15);
      this.float("🌯 Half a burrito +15hp", "#fbbf24");
    } else if (r < 0.48) {
      s.meth++;
      if (Math.random() < 0.4) s.laced++;
      this.float("🧊 Found a baggie!", "#93c5fd");
    } else if (r < 0.51) {
      if (Math.random() < 0.12) {
        s.cash += 100;
        this.float("🎟️ Scratcher WON $100!", "#4ade80");
      } else this.float("🎟️ Scratcher... loser", "#9ca3af");
    } else {
      const pool = ["cans", "cans", "copper", "copper", "phone", "bikeparts", "shoes", "toaster", "speaker", "xbox", "screwdriver", "screwdriver", "jiggler"];
      const it = pickOne(pool);
      if (this.addItem(it)) this.float(`${ITEMS[it].emoji} ${ITEMS[it].name}`, "#fde68a");
    }
  }

  pickpocket(n: Npc) {
    const s = this.state;
    const chance = s.tweak > 60 ? 0.8 : s.tweak < 15 ? 0.5 : 0.68;
    n.robbed = true;
    this.markAction("pickpocket");
    if (Math.random() < chance) {
      const rich = this.district === "downtown" || this.district === "uptown";
      const c = rich ? randInt(20, 120) : randInt(5, 55);
      s.cash += c;
      s.stats.pickpockets++;
      this.float(`👛 +$${c}`, "#4ade80");
      if (Math.random() < 0.15) this.addItem(Math.random() < 0.5 ? "wallet" : "phone");
      if (Math.random() < PICKPOCKET_KEY_CHANCE) {
        const nearby = this.cars.find(c => c.model !== "bicycle" && dist(c.x, c.y, n.x, n.y) < 800);
        if (nearby) this.addItem(`keys_${nearby.model}`);
      }
      this.emit("pickpocket");
      if (this.witnessed()) this.addStars(1, "Pickpocketing");
    } else {
      n.mode = "flee";
      n.timer = 5;
      this.float("HEY! THIEF!", "#f87171", n.x, n.y - 16);
      this.addStars(1, "Botched pickpocket");
    }
  }

  stealCar(c: Car) {
    const s = this.state;
    const m = CAR_MODELS[c.model];
    if (c.model === "bicycle") {
      const firstTheft = !c.stolen;
      this.enterCar(c);
      if (firstTheft && this.witnessed()) this.addStars(1, "Bicycle theft");
      return;
    }
    if (c.mode === "abandoned") {
      this.enterCar(c);
      return;
    }
    if (c.mode === "traffic") {
      // carjack: yank the driver out
      c.speed = 0;
      const n: Npc = {
        id: this.nextId++,
        kind: "ped",
        x: c.x + Math.cos(c.angle + Math.PI / 2) * 22,
        y: c.y + Math.sin(c.angle + Math.PI / 2) * 22,
        dir: c.angle + Math.PI / 2,
        hp: 30,
        color: pickOne(SHIRTS),
        skin: pickOne(SKINS),
        mode: "flee",
        timer: 6,
        deadAt: 0,
        atkCd: 1,
        robbed: true,
      };
      if (c.police) {
        n.kind = "cop";
        n.color = "#1d4ed8";
        n.hp = 50;
        n.mode = "chase";
      }
      this.npcs.push(n);
      this.float(pickOne(["GET OUT!", "MY CAR!", "Not again!!", "HELP! CARJACKER!"]), "#f87171", n.x, n.y - 16);
      this.fx.push({ kind: "glass", x: c.x, y: c.y });
      this.enterCar(c);
      this.addStars(c.police ? 2 : 1, c.police ? "Carjacked a cop" : "Carjacking");
      return;
    }
    // Parked cars require a found tool. Automatically use the best matching one.
    const tool = theftTool(s.inventory, c.model);
    if (!tool) {
      this.cb.toast("Find a screwdriver, car jiggler, or matching model keys first. Search trash, curb piles, or pickpockets.", "bad");
      return;
    }
    const need = tool.duration * (s.tweak > 60 ? 0.8 : s.tweak < 15 ? 1.25 : 1) * (1 - skillBonus(s.skills, "hotwiring"));
    this.hotwire = { car: c, t: 0, need, sx: this.x, sy: this.y, tool: tool.label, item: tool.item };
    this.markAction("hotwireStart");
    if (tool.alarmMultiplier === 0) return;
    if (Math.random() < m.alarm * tool.alarmMultiplier) {
      c.alarmUntil = this.time + 10;
      this.float("🚨 WEE-OO! Car alarm!", "#f87171", c.x, c.y - 20);
      for (const n of this.npcs) {
        if (n.kind === "ped" && n.mode === "walk" && dist(n.x, n.y, c.x, c.y) < 260) {
          n.mode = "flee";
          n.timer = 5;
        }
      }
      this.addStars(c.police ? 2 : 1, c.police ? "Stealing a police cruiser" : "Grand theft auto");
    } else if (c.police) {
      this.addStars(2, "Stealing a police cruiser");
    } else if (this.witnessed()) {
      this.addStars(1, "Grand theft auto");
    }
  }

  chopValue(c: Car | null) {
    if (!c) return 0;
    const m = CAR_MODELS[c.model];
    const base = (c.model === "police" ? 1800 : m.value) + vehicleModValue(c.custom);
    return Math.round(base * (0.35 + 0.65 * Math.min(1, c.hp / Math.max(1, c.maxHp))));
  }

  canUseGarage(buildingId: number) {
    if (this.inTutorial) return false;
    return buildingId === this.world.home.id || this.owned.get(buildingId)?.ownerId === this.myId;
  }

  nearbyGarage() {
    return this.world.buildings.find(b => this.canUseGarage(b.id) && dist(this.x, this.y, b.doorX, b.doorY) < 110) ?? null;
  }

  nearbyModShop() {
    // Vehicle work happens at 🔧 mechanic shops or your own garage — not pawn shops.
    return this.world.buildings.find(b => (this.canUseGarage(b.id) || b.kind === "mechanic") && dist(this.x, this.y, b.doorX, b.doorY) <= 125) ?? null;
  }

  nearbyCustomizableCar(): Car | null {
    if (this.car) return this.car;
    let best: Car | null = null;
    let bestD = 75;
    for (const c of this.cars) {
      if (c.mode !== "abandoned" || c.fireAt > 0 || c.hp <= 0) continue;
      const d = dist(c.x, c.y, this.x, this.y);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  customizeVehicle(targetId: string, nextColor: string, rawCustom: VehicleCustomization): string {
    const shop = this.nearbyModShop();
    if (!shop) return "Drive or walk up to a 🔧 Mechanic shop or your Garage to customize vehicles.";
    if (this.state.stars > 0) return "Lose the cops before pulling into the mod bay.";
    if (!/^#[0-9a-f]{6}$/i.test(nextColor)) return "Invalid paint color.";
    const next = sanitizeVehicleCustom(rawCustom);
    const s = this.state;

    if (targetId === "active") {
      const c = this.nearbyCustomizableCar();
      if (!c) return "Bring a car or bicycle to the shop first.";
      const cost = customizationQuote(c.color, c.custom, nextColor, next, c.model === "bicycle");
      if (s.cash < cost) return `Need $${cost.toLocaleString()} for those mods.`;
      s.cash -= cost;
      const oldMax = c.maxHp;
      const newMax = Math.round(CAR_MODELS[c.model].hp * vehicleStatMultipliers(next).hpMul);
      c.color = nextColor.toLowerCase();
      c.custom = next;
      c.maxHp = newMax;
      c.hp = Math.min(newMax, Math.max(c.hp, c.hp + (newMax - oldMax)));
      if (this.car === c) s.activeVehicleCustom = next;
      if (cost > 0) { s.stats.mods++; this.emit("mod_car"); }
      this.fx.push({ kind: "spark", x: c.x, y: c.y });
      this.markAction("modCar");
    return `🎨 ${CAR_MODELS[c.model].name} customized${cost > 0 ? ` (-$${cost})` : ""}!`;
    }

    const stored = s.garage.find(v => v.id === targetId);
    if (!stored) return "Vehicle not found in your garage.";
    const cost = customizationQuote(stored.color, stored.custom, nextColor, next, stored.model === "bicycle");
    if (s.cash < cost) return `Need $${cost.toLocaleString()} for those mods.`;
    s.cash -= cost;
    const oldMax = Math.round(CAR_MODELS[stored.model].hp * vehicleStatMultipliers(stored.custom).hpMul);
    const newMax = Math.round(CAR_MODELS[stored.model].hp * vehicleStatMultipliers(next).hpMul);
    stored.color = nextColor.toLowerCase();
    stored.custom = next;
    stored.hp = Math.min(newMax, Math.max(stored.hp, stored.hp + (newMax - oldMax)));
    if (cost > 0) { s.stats.mods++; this.emit("mod_car"); }
    this.markAction("modCar");
    return `🎨 Stored ${CAR_MODELS[stored.model].name} customized${cost > 0 ? ` (-$${cost})` : ""}!`;
  }

  repairCostFor(hp: number, maxHp: number): number {
    if (hp >= maxHp) return 0;
    return Math.max(20, Math.round((maxHp - hp) * 1.4));
  }

  repairVehicle(targetId: string): string {
    if (!this.nearbyModShop()) return "Visit a 🔧 Mechanic shop or your Garage to repair vehicles.";
    const s = this.state;
    if (targetId === "active") {
      const c = this.nearbyCustomizableCar();
      if (!c) return "No nearby vehicle to repair.";
      if (c.hp >= c.maxHp) return "Already at 100% condition.";
      const cost = this.repairCostFor(c.hp, c.maxHp);
      if (s.cash < cost) return `Repair costs $${cost}.`;
      s.cash -= cost;
      c.hp = c.maxHp;
      c.fireAt = 0;
      this.fx.push({ kind: "spark", x: c.x, y: c.y });
      this.markAction("modCar");
      return `🔧 Repaired ${CAR_MODELS[c.model].name} to 100% (-$${cost}).`;
    }
    const stored = s.garage.find(v => v.id === targetId);
    if (!stored) return "Vehicle not found in garage.";
    const maxHp = Math.round(CAR_MODELS[stored.model].hp * vehicleStatMultipliers(stored.custom).hpMul);
    if (stored.hp >= maxHp) return "Already at 100% condition.";
    const cost = this.repairCostFor(stored.hp, maxHp);
    if (s.cash < cost) return `Repair costs $${cost}.`;
    s.cash -= cost;
    stored.hp = maxHp;
    this.markAction("modCar");
    return `🔧 Repaired ${CAR_MODELS[stored.model].name} to 100% (-$${cost}).`;
  }

  storeVehicle(buildingId: number) {
    const b = this.world.buildings[buildingId];
    const c = this.car;
    if (!b || !this.canUseGarage(buildingId) || dist(this.x, this.y, b.doorX, b.doorY) > 110) return "Drive up to a property you own or Casper’s garage.";
    if (!c) return "Bring a car or bicycle to the garage.";
    if (this.state.stars > 0) return "Lose the cops before storing your vehicle.";
    if (Math.abs(c.speed) > 20) return "Stop before storing your vehicle.";
    if (c.fireAt > 0 || c.hp <= 0) return "That vehicle is too damaged to store.";
    if (this.state.garage.filter(v => v.buildingId === buildingId).length >= 4) return "This garage is full (4 vehicles).";
    const custom = c.custom ? sanitizeVehicleCustom(c.custom) : undefined;
    this.state.garage.push({ id: gameUuid(), buildingId, model: c.model, color: c.color, hp: c.hp, ...(custom ? { custom } : {}) });
    this.exitCar();
    this.cars = this.cars.filter(v => v !== c);
    this.markAction("storeVehicle");
    return `${CAR_MODELS[c.model].name} stored at ${b.name}. Return to this property's Garage to retrieve it.`;
  }

  retrieveVehicle(id: string) {
    const stored = this.state.garage.find(v => v.id === id);
    const b = stored && this.world.buildings[stored.buildingId];
    if (!stored || !b || !this.canUseGarage(b.id)) return "You no longer own this garage.";
    if (dist(this.x, this.y, b.doorX, b.doorY) > 110) return "Visit this property's garage to retrieve your vehicle.";
    if (this.car) return "Exit or store your current vehicle first.";
    if (this.state.stars > 0) return "Lose the cops first.";
    const ring = blockRing(b.bx, b.by);
    const curbY = b.doorSide === "bottom" ? ring.y + ring.s - 15 : ring.y + 15;
    const spots = [
      ...[0, -60, 60, -120, 120].map(offset => ({
        x: Math.max(ring.x + 40, Math.min(ring.x + ring.s - 40, b.doorX + offset)),
        y: curbY, angle: b.doorSide === "bottom" ? Math.PI : 0,
      })),
      ...Array.from({ length: 24 }, () => randomParkingSpot(b.bx, b.by)),
    ].sort((a, c) => dist(a.x, a.y, b.doorX, b.doorY) - dist(c.x, c.y, b.doorX, b.doorY));
    for (const spot of spots) {
      if (collidesBuilding(this.world, spot.x, spot.y, 16) || !this.clearOfCars(spot.x, spot.y, 60)) continue;
      const c = this.newCar(stored.model, spot.x, spot.y, spot.angle, "abandoned");
      c.stolen = true;
      c.color = stored.color;
      if (stored.custom) {
        c.custom = sanitizeVehicleCustom(stored.custom);
        c.maxHp = Math.round(CAR_MODELS[stored.model].hp * vehicleStatMultipliers(c.custom).hpMul);
      }
      c.hp = Math.min(c.maxHp, stored.hp);
      this.cars.push(c);
      this.state.garage = this.state.garage.filter(v => v.id !== id);
      this.markAction("storeVehicle");
      return `${CAR_MODELS[c.model].name} retrieved: parked at the curb on this block.`;
    }
    return "The curb is blocked. Make room and try again; your vehicle is still stored.";
  }

  chopCar(b: Building) {
    const c = this.car;
    if (!c) return;
    if (this.state.stars > 0) {
      this.cb.toast("🔧 \"Lose the cops first, you idiot.\" — Chop shop", "bad");
      return;
    }
    const v = Math.floor(this.chopValue(c) * (this.state.crewPerks.includes("chop") ? 1.15 : 1));
    this.state.cash += v;
    this.state.stats.chops++;
    this.exitCar();
    this.cars = this.cars.filter((x) => x !== c);
    this.markAction("chop");
    this.x = b.doorX;
    this.y = b.doorY + (b.doorSide === "top" ? -16 : 16);
    this.cb.toast(`💰 ${b.name} chopped your ${CAR_MODELS[c.model].name} for $${v}`, "good");
    if (c.model !== "bicycle") this.emit("chop");
  }

  exitCar(blown = false) {
    this.state.vehicleModel = null;
    this.state.activeVehicleCustom = null;
    const c = this.car;
    if (!c) return;
    c.mode = blown ? "wreck" : "abandoned";
    c.hasDriver = false;
    c.speed *= 0.3;
    this.car = null;
    this.markAction("exitCar");
    // find free spot near car
    const offsets = [
      [Math.cos(c.angle - Math.PI / 2) * 26, Math.sin(c.angle - Math.PI / 2) * 26],
      [Math.cos(c.angle + Math.PI / 2) * 26, Math.sin(c.angle + Math.PI / 2) * 26],
      [0, -30],
      [0, 30],
      [-30, 0],
      [30, 0],
    ];
    for (const [ox, oy] of offsets) {
      if (!collidesBuilding(this.world, c.x + ox, c.y + oy, 10)) {
        this.x = c.x + ox;
        this.y = c.y + oy;
        break;
      }
    }
  }

  private rayLimit(ox: number, oy: number, dir: number, maxRange: number): number {
    const step = 12;
    for (let r = step; r <= maxRange; r += step) {
      const px = ox + Math.cos(dir) * r;
      const py = oy + Math.sin(dir) * r;
      if (px < 8 || py < 8 || px > WORLD_PX - 8 || py > WORLD_PX - 8 || collidesBuilding(this.world, px, py, 3)) {
        return Math.max(8, r - 6);
      }
    }
    return maxRange;
  }

  private fireRangedWeapon(w: typeof WEAPONS[WeaponId]) {
    const s = this.state;
    if (s.ammo < w.ammoPerShot) {
      this.attackCd = 0.28;
      this.float("CLICK! Out of ammo", "#f87171");
      this.cb.toast(`Out of ammo for ${w.name}. Buy rounds at a Gun Shop or Pawn Shop, or tap switch weapon.`, "bad");
      return;
    }
    s.ammo -= w.ammoPerShot;
    this.attackCd = w.cooldown;
    this.swing = 1;
    this.trainStreet(3, 1);
    this.lastStrike = { serial: (this.lastStrike?.serial ?? 0) + 1, at: this.time, weapon: w.id, x: this.x, y: this.y, angle: this.car?.angle ?? this.angle };
    this.cb.sound?.(w.id === "shotgun" ? "shotgun" : w.id === "taser" ? "taser" : "shot");

    // Soft forward cone auto-aim toward closest hostile/target so mobile firing feels crisp
    let aim = this.car ? this.car.angle : this.angle;
    let bestScore = Infinity;
    const considerAim = (tx: number, ty: number, priority: number) => {
      const d = dist(tx, ty, this.x, this.y);
      if (d > w.range || d < 4) return;
      const a = Math.atan2(ty - this.y, tx - this.x);
      const diff = Math.abs(Math.atan2(Math.sin(a - aim), Math.cos(a - aim)));
      if (diff > 0.95) return;
      if (!clearPoliceSight(this.world, this, { x: tx, y: ty })) return;
      const score = d * priority + diff * 90;
      if (score < bestScore) {
        bestScore = score;
        aim = a;
      }
    };
    for (const n of this.npcs) {
      if (n.mode === "dead") continue;
      considerAim(n.x, n.y, n.kind === "cop" ? 0.75 : 1.15);
    }
    for (const b of this.bots) {
      if (b.mode === "down") continue;
      considerAim(b.x, b.y, 1.15);
    }
    if (!this.car) this.angle = aim;
    let crimeCommitted = false;
    for (let i = 0; i < w.pellets; i++) {
      const offset = w.pellets === 1
        ? (i === 0 ? 0 : 0)
        : ((i / (w.pellets - 1)) - 0.5) * w.spread * 2;
      const rayAngle = aim + offset;
      const maxDist = this.rayLimit(this.x, this.y, rayAngle, w.range);
      let hitDist = maxDist;
      let hitNpc: Npc | null = null;
      let hitBot: Bot | null = null;
      let hitCar: Car | null = null;

      for (const n of this.npcs) {
        if (n.mode === "dead") continue;
        const dx = n.x - this.x, dy = n.y - this.y;
        const along = dx * Math.cos(rayAngle) + dy * Math.sin(rayAngle);
        if (along < 4 || along > hitDist) continue;
        const perp = Math.abs(-dx * Math.sin(rayAngle) + dy * Math.cos(rayAngle));
        if (perp < 16) {
          hitDist = along;
          hitNpc = n;
          hitCar = null;
        }
      }
      for (const b of this.bots) {
        if (b.mode === "down") continue;
        const bx = b.x - this.x, by = b.y - this.y;
        const along = bx * Math.cos(rayAngle) + by * Math.sin(rayAngle);
        if (along < 4 || along > hitDist) continue;
        const perp = Math.abs(-bx * Math.sin(rayAngle) + by * Math.cos(rayAngle));
        if (perp < 16) {
          hitDist = along;
          hitNpc = null;
          hitBot = b;
          hitCar = null;
        }
      }
      for (const c of this.cars) {
        if (c === this.car || c.mode === "wreck") continue;
        const cm = CAR_MODELS[c.model];
        const dx = c.x - this.x, dy = c.y - this.y;
        const along = dx * Math.cos(rayAngle) + dy * Math.sin(rayAngle);
        if (along < 8 || along > hitDist) continue;
        const perp = Math.abs(-dx * Math.sin(rayAngle) + dy * Math.cos(rayAngle));
        if (perp < cm.wid + 6) {
          hitDist = along;
          hitCar = c;
          hitNpc = null;
          hitBot = null;
        }
      }

      const endX = this.x + Math.cos(rayAngle) * hitDist;
      const endY = this.y + Math.sin(rayAngle) * hitDist;
      this.fx.push({ kind: "shot", x: this.x, y: this.y, tx: endX, ty: endY, color: w.tracerColor });

      if (hitNpc) {
        const dmg = w.damage + (s.tweak > 60 ? 5 : 0);
        hitNpc.hp -= dmg;
        if (w.stunSec > 0) {
          hitNpc.stunUntil = Math.max(hitNpc.stunUntil ?? 0, this.time + w.stunSec);
          this.float(`⚡ ZAPPED -${dmg}`, "#38bdf8", hitNpc.x, hitNpc.y - 16);
        } else {
          this.float(`-${dmg}`, "#fca5a5", hitNpc.x, hitNpc.y - 14);
        }
        this.fx.push({ kind: w.id === "taser" ? "spark" : "dust", x: hitNpc.x, y: hitNpc.y });
        crimeCommitted = true;
        if (hitNpc.kind === "cop") {
          this.emit("cop");
          if (hitNpc.hp <= 0) this.killNpc(hitNpc, false, true);
          else this.ensureStars(w.id === "taser" ? 2 : 3, "Shot at police");
        } else {
          this.emit("attack");
          if (hitNpc.hp <= 0) this.killNpc(hitNpc, false, true);
          else {
            hitNpc.mode = "flee";
            hitNpc.timer = 6;
          }
        }
      } else if (hitBot) {
        const dmg = w.damage + (s.tweak > 60 ? 5 : 0);
        if (w.stunSec > 0) {
          hitBot.stunUntil = Math.max(hitBot.stunUntil ?? 0, this.time + w.stunSec);
          this.float(`\u{26A1} ZAPPED -${dmg}`, "#38bdf8", hitBot.x, hitBot.y - 16);
        } else {
          this.float(`-${dmg}`, "#fca5a5", hitBot.x, hitBot.y - 14);
        }
        this.fx.push({ kind: w.id === "taser" ? "spark" : "dust", x: hitBot.x, y: hitBot.y });
        crimeCommitted = true;
        this.emit("attack");
        hitBot.hp -= dmg;
        if (hitBot.hp <= 0) this.knockOutBot(hitBot, false, true);
        else {
          hitBot.mode = "flee";
          hitBot.timer = 3;
        }
      } else if (hitCar) {
        this.damageCar(hitCar, w.damage * 0.85);
        this.fx.push({ kind: "spark", x: endX, y: endY });
        crimeCommitted = true;
        if (hitCar.police) this.ensureStars(2, "Shot a police cruiser");
      }

    }

    if ((crimeCommitted || w.loudness > 1.3) && this.witnessed(w.loudness)) {
      this.ensureStars(w.loudness > 1.5 ? 2 : 1, w.loudness > 1.5 ? "Shots fired" : "Armed assault");
    }
  }

  driveByAttack() {
    this.hiding = null;
    if (!this.car || this.attackCd > 0) return;
    const w = WEAPONS[this.state.equippedWeapon] ?? WEAPONS.fists;
    if (w.kind !== "ranged" || !w.oneHanded) {
      this.cb.toast("Equip a 9mm, SMG, or Stun Gun to fire from a vehicle.", "info");
      return;
    }
    this.fireRangedWeapon(w);
  }

  attack() {
    this.hiding = null;
    if (this.car) {
      this.cb.sound?.(this.car.model === "bicycle" ? "bell" : "horn");
      this.float(this.car.model === "bicycle" ? "RING RING!" : "📯 HONK HONK", "#fde68a");
      return;
    }
    if (this.attackCd > 0) return;
    const s = this.state;
    const w = WEAPONS[s.equippedWeapon] ?? WEAPONS.fists;
    if (w.kind === "ranged") {
      this.fireRangedWeapon(w);
      return;
    }

    this.attackCd = w.cooldown;
    this.swing = 1;
    this.trainStreet(3, 1);
    this.lastStrike = { serial: (this.lastStrike?.serial ?? 0) + 1, at: this.time, weapon: w.id, x: this.x, y: this.y, angle: this.angle };
    let best: Npc | Bot | null = null;
    let bd = w.range;
    for (const n of this.npcs) {
      if (n.mode === "dead") continue;
      const d = dist(n.x, n.y, this.x, this.y);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    for (const b of this.bots) {
      if (b.mode === "down") continue;
      const d = dist(b.x, b.y, this.x, this.y);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }

    if (!best) {
      this.float(w.id === "bat" ? "*whoosh!*" : w.id === "knife" ? "*slash!*" : "*swings at nothing*", "#9ca3af");
      return;
    }

    const armed = w.id !== "fists";
    const dmg = w.damage + (s.tweak > 60 ? 8 : 0) + randInt(0, 5);

    if (!best) return;
    this.angle = Math.atan2(best.y - this.y, best.x - this.x);
    best.hp -= dmg;
    if (w.stunSec > 0) best.stunUntil = Math.max(best.stunUntil ?? 0, this.time + w.stunSec);
    if (w.id === "bat") {
      const kx = best.x + Math.cos(this.angle) * 12;
      const ky = best.y + Math.sin(this.angle) * 12;
      if (!collidesBuilding(this.world, kx, ky, 9)) { best.x = kx; best.y = ky; }
    }
    this.fx.push({ kind: "dust", x: best.x, y: best.y });
    this.float(`-${dmg}`, "#fca5a5", best.x, best.y - 14);
    if (best.kind === "cop") {
      this.emit("cop");
      if (best.hp <= 0) this.killNpc(best, false, armed);
      else this.ensureStars(2, "Assaulting an officer");
    } else if (isBot(best)) {
      this.emit("attack");
      if (best.hp <= 0) this.knockOutBot(best, false, armed);
      else {
        best.mode = "flee";
        best.timer = 2.5;
        if (s.stars === 0 && this.witnessed(w.loudness)) this.addStars(1, "Assault");
      }
    } else {
      this.emit("attack");
      if (best.hp <= 0) this.killNpc(best, false, armed);
      else {
        best.mode = "flee";
        best.timer = 5;
        if (s.stars === 0 && this.witnessed(w.loudness)) this.addStars(1, "Assault");
      }
    }
  }

  /** Knock out a rookie bot: they drop cash, stay down a while, then get back up elsewhere. */
  knockOutBot(b: Bot, byCar: boolean, armed: boolean) {
    if (b.mode === "down") return;
    b.hp = Math.max(0, b.hp);
    b.mode = "down";
    b.timer = 8;
    b.deadAt = this.time;
    const s = this.state;
    if (armed) this.emit("weapon_ko");
    s.stats.kills++;
    const c = randInt(15, 70);
    s.cash += c;
    this.float(`\u{1F635} ${b.name} is out cold!`, "#fca5a5", b.x, b.y - 16);
    this.float(`+$${c}`, "#4ade80", b.x, b.y);
    if (byCar) this.emit("attack");
    this.addStars(1, byCar ? "Vehicular mayhem" : "Knocked out a rookie");
    for (const o of this.npcs) {
      if (o.kind === "ped" && o.mode === "walk" && dist(o.x, o.y, b.x, b.y) < 250) {
        o.mode = "flee";
        o.timer = 5;
      }
    }
  }

  killNpc(n: Npc, byCar: boolean, withWeapon = false) {
    if (n.mode === "dead") return;
    n.mode = "dead";
    n.deadAt = this.time;
    const s = this.state;
    if (withWeapon) this.emit("weapon_ko");
    if (n.kind === "cop") {
      s.stats.cops++;
      this.addStars(1, byCar ? "Ran over a cop" : "Took down a cop");
    } else {
      s.stats.kills++;
      const c = randInt(0, 30);
      if (c > 0) {
        s.cash += c;
        this.float(`+$${c}`, "#4ade80", n.x, n.y);
      }
      if (byCar) this.emit("attack");
      this.addStars(1, byCar ? "Vehicular mayhem" : "Knocked out a pedestrian");
    }
    for (const o of this.npcs) {
      if (o.kind === "ped" && o.mode === "walk" && dist(o.x, o.y, n.x, n.y) < 250) {
        o.mode = "flee";
        o.timer = 5;
      }
    }
  }

  useMeth() {
    const s = this.state;
    if (s.product > 0) {
      s.product--;
      s.tweak = Math.min(100, s.tweak + 50);
      s.health = Math.min(100, s.health + 5);
      this.highUntil = Math.max(this.highUntil, this.time) + 90;
      this.float("⚡ Pure homemade. ZOOM.", "#93c5fd");
      return;
    }
    if (s.meth <= 0) {
      this.cb.toast("You're out. Go see a dealer or cook your own.", "info");
      return;
    }
    const isLaced = s.laced > 0 && Math.random() < s.laced / s.meth;
    s.meth--;
    this.markAction("useMeth");
    if (isLaced) {
      s.laced--;
      if (Math.random() < 0.4) {
        if (s.narcan > 0) {
          s.narcan--;
          s.health = 10;
          s.tweak = 20;
          this.cb.toast("☠️ That was laced with fentanyl! Narcan brought you back.", "bad");
        } else {
          s.stats.ods++;
          this.die("☠️ Overdosed. That batch was laced with fentanyl.");
        }
        return;
      }
      s.health -= 30;
      s.tweak = Math.min(100, s.tweak + 55);
      this.highUntil = Math.max(this.highUntil, this.time) + 40;
      this.hurt = 1;
      this.cb.toast("😵 That hit different... fentanyl. You barely survived.", "bad");
      return;
    }
    s.tweak = Math.min(100, s.tweak + 45);
    s.health = Math.min(100, s.health + 3);
    this.highUntil = Math.max(this.highUntil, this.time) + 60;
    this.float("⚡ Tweakin'! Speed boost!", "#93c5fd");
  }

  buyFromDealer(d: Dealer, qty: number): string {
    if (!Number.isSafeInteger(qty) || qty <= 0 || qty > 100) return "Invalid quantity.";
    const s = this.state;
    const loy = s.loyalty[d.id] ?? 0;
    const unit = dealerUnitPrice(d, loy);
    const cost = unit * qty;
    if (s.cash < cost) return "Not enough cash, homie.";
    s.cash -= cost;
    const fc = fentChance(loy);
    let laced = 0;
    for (let i = 0; i < qty; i++) if (Math.random() < fc) laced++;
    s.meth += qty;
    s.laced += laced;
    this.setLoyalty(d.id, Math.min(10, loy + 0.35 * qty + 0.3));
    this.emit("buy", d.id);
    this.markAction("buy");
    return `Bought ${qty} for $${cost}.`;
  }

  buyNarcan(cost: number): string {
    if (cost !== 60 && cost !== 75) return "Invalid price.";
    const s = this.state;
    if (s.cash < cost) return "Not enough cash.";
    s.cash -= cost;
    s.narcan++;
    return "Got a Narcan kit. Could save your life.";
  }

  sellProduct(d: Dealer): string {
    const s = this.state;
    if (s.product <= 0) return "You don't have any product. Build a lab.";
    const loy = s.loyalty[d.id] ?? 0;
    const each = productSellPrice(loy);
    const total = each * s.product;
    const n = s.product;
    s.cash += total;
    s.product = 0;
    this.setLoyalty(d.id, Math.min(10, loy + 0.5));
    this.emit("sell");
    this.emit("dealer_product", d.id);
    this.markAction("buy");
    return `Sold ${n} of your product for $${total}.`;
  }

  heal(cost: number): string {
    if (cost !== 80) return "Invalid price.";
    const s = this.state;
    if (s.cash < cost) return "Not enough cash.";
    s.cash -= cost;
    s.health = 100;
    this.markAction("heal");
    return "Patched up. Good as new-ish.";
  }

  // ---------------- dealer trades ----------------
  /** How many bags a dealer pays for one of an item (0 = too low value). */
  methBagsFor(key: string) {
    if (isFood(key)) return 0;
    const v = ITEMS[key]?.value ?? 0;
    if (v < 30) return 0;
    return Math.max(1, Math.floor(v / 45));
  }

  tradeItemForMeth(d: Dealer, key: string, n = 1): string {
    if (!Number.isSafeInteger(n) || n <= 0) return "Invalid quantity.";
    const s = this.state;
    const have = s.inventory[key] ?? 0;
    const k = Math.min(n, have);
    if (k <= 0) return "You don't have that.";
    const per = this.methBagsFor(key);
    if (!per) return "They won't pay in meth for that — take it to a pawn shop for cash.";
    const bags = per * k;
    s.inventory[key] = have - k;
    if (s.inventory[key] <= 0) delete s.inventory[key];
    s.meth += bags;
    const loy = s.loyalty[d.id] ?? 0;
    this.setLoyalty(d.id, Math.min(10, loy + 0.15 * k));
    this.float(`+${bags} 🧊`, "#93c5fd");
    this.emit("dealer_trade", d.id);
    return `Traded ${k}× ${ITEMS[key]?.name ?? key} for ${bags}× 🧊 meth!`;
  }

  tradeAllForMeth(d: Dealer): string {
    const s = this.state;
    let items = 0;
    let bags = 0;
    for (const [k, n] of Object.entries(s.inventory)) {
      const per = this.methBagsFor(k);
      if (!per) continue;
      s.inventory[k] = n; // keep
      items += n;
      bags += per * n;
    }
    if (!items) return "Nothing worth trading — they only pay meth for good stuff.";
    const loy = s.loyalty[d.id] ?? 0;
    this.setLoyalty(d.id, Math.min(10, loy + 0.3));
    s.meth += bags;
    for (const [k, n] of Object.entries(s.inventory)) if (this.methBagsFor(k) > 0) delete s.inventory[k];
    this.float(`+${bags} 🧊`, "#93c5fd");
    this.emit("dealer_trade", d.id);
    return `Traded ${items} items for ${bags}× 🧊 meth!`;
  }

  // ---------------- pawn shop ----------------
  pawnPrice(key: string) {
    return ITEMS[key]?.value ?? 1;
  }

  sellItem(key: string, n = 1): string {
    if (isFood(key)) return "Food is for eating, not pawning.";
    if (!Number.isSafeInteger(n) || n <= 0) return "Invalid quantity.";
    const s = this.state;
    const have = s.inventory[key] ?? 0;
    const k = Math.min(n, have);
    if (k <= 0) return "You don't have that.";
    const total = this.pawnPrice(key) * k;
    s.inventory[key] = have - k;
    if (s.inventory[key] <= 0) delete s.inventory[key];
    s.cash += total;
    this.emit("sell");
    this.markAction("buy");
    return `Sold ${k}× ${ITEMS[key]?.name ?? key} for $${total}`;
  }

  sellJunk(): string {
    const s = this.state;
    let total = 0;
    let count = 0;
    for (const [k, n] of Object.entries(s.inventory)) {
      if (isFood(k)) continue;
      total += this.pawnPrice(k) * n;
      count += n;
    }
    if (!count) return "You got nothing to pawn.";
    s.inventory = Object.fromEntries(Object.entries(s.inventory).filter(([k]) => isFood(k)));
    s.cash += total;
    this.emit("sell");
    this.markAction("buy");
    return `Pawned ${count} items for $${total}. No questions asked.`;
  }

  buyUpgrade(id: string): string {
    const s = this.state;
    const u = Object.hasOwn(UPGRADES, id) ? UPGRADES[id] : undefined;
    if (!u) return "Unknown item.";
    if (s.upgrades.includes(id)) return "You already have that.";
    if (s.cash < u.price) return "Not enough cash.";
    s.cash -= u.price;
    s.upgrades.push(id);
    if (id === "cart") s.cartEquipped = true;
    this.markAction("buy");
    return `Bought ${u.emoji} ${u.name}!`;
  }

  buyWeapon(id: WeaponId): string {
    if (!isWeaponId(id) || id === "fists") return "Unknown weapon.";
    const w = WEAPONS[id];
    const s = this.state;
    if (s.weapons.includes(id)) {
      s.equippedWeapon = id;
      this.markAction("buy");
      return `Equipped ${w.emoji} ${w.name}.`;
    }
    if (s.cash < w.price) return "Not enough cash.";
    s.cash -= w.price;
    s.weapons.push(id);
    s.equippedWeapon = id;
    if (w.kind === "ranged") s.ammo += 16;
    this.markAction("buy");
    return `Bought ${w.emoji} ${w.name}${w.kind === "ranged" ? " (+16 starter rounds)" : ""}!`;
  }

  equipWeapon(id: WeaponId): string {
    if (!isWeaponId(id)) return "Unknown weapon.";
    const s = this.state;
    if (!s.weapons.includes(id)) return "Buy that weapon at a Pawn & Chop shop first.";
    s.equippedWeapon = id;
    this.markAction("buy");
    return `Equipped ${WEAPONS[id].emoji} ${WEAPONS[id].name}.`;
  }

  cycleWeapon(): string {
    const s = this.state;
    if (s.weapons.length <= 1) return "Visit a Pawn & Chop shop to buy weapons.";
    const idx = s.weapons.indexOf(s.equippedWeapon);
    const next = s.weapons[(idx + 1) % s.weapons.length];
    s.equippedWeapon = next;
    const w = WEAPONS[next];
    this.float(`${w.emoji} ${w.shortName}`, "#fde047");
    return `Equipped ${w.emoji} ${w.name}`;
  }

  buyAmmo(packId: "small" | "large"): string {
    const pack = Object.hasOwn(AMMO_PACKS, packId) ? AMMO_PACKS[packId] : undefined;
    if (!pack) return "Unknown ammo pack.";
    const s = this.state;
    if (s.cash < pack.price) return "Not enough cash.";
    s.cash -= pack.price;
    s.ammo += pack.rounds;
    this.float(`+${pack.rounds} 🔫`, "#fde047");
    this.markAction("buy");
    return `Bought ${pack.name} (+${pack.rounds} rounds)!`;
  }

  equipCart(equipped: boolean): string {
    const s = this.state;
    if (typeof equipped !== "boolean" || !s.upgrades.includes("cart")) return "Buy a shopping cart at a pawn shop first.";
    if (!equipped && this.carried > capacityOf({ ...s, cartEquipped: false })) {
      return "Your bag cannot hold everything. Sell or store items before putting the cart away.";
    }
    s.cartEquipped = equipped;
    return equipped ? "Shopping cart equipped. Your carried items use its extra space." : "Shopping cart put away. No items were moved.";
  }

  // ---------------- Casper's ----------------
  eatFood(key: string, n = 1): string {
    const food = carriedFood(key);
    const s = this.state;
    if (!food || !Number.isSafeInteger(n) || n <= 0) return "Invalid food or quantity.";
    if (!Object.hasOwn(s.inventory, key) || s.inventory[key] < n) return "You don't have that much food.";
    if (s.health >= 100) return "Your health is already full.";
    const healed = Math.min(100 - s.health, food.heal * n);
    s.inventory[key] -= n;
    if (s.inventory[key] === 0) delete s.inventory[key];
    s.health += healed;
    this.markAction("eat");
    return `Ate ${n}× ${food.name}. +${healed} HP`;
  }

  eatHotdog(): string {
    const s = this.state;
    if (!Object.hasOwn(s.inventory, "hotdog") || s.inventory.hotdog <= 0) return "You don't have a hot dog.";
    s.inventory.hotdog--;
    if (s.inventory.hotdog <= 0) delete s.inventory.hotdog;
    s.health = Math.min(100, s.health + 25);
    this.markAction("eat");
    return "🌭 Mmm. +25 HP";
  }

  dropItem(key: string, n = 1): string {
    const s = this.state;
    if (!Number.isSafeInteger(n) || n <= 0 ||
      ["__proto__", "prototype", "constructor", "__laced"].includes(key)) return "Invalid quantity or item.";
    const have = Object.hasOwn(s.inventory, key) ? s.inventory[key] : 0;
    const count = Math.min(n, have);
    if (count <= 0) return "You don't have that.";
    s.inventory[key] -= count;
    if (s.inventory[key] <= 0) delete s.inventory[key];
    return `Dropped ${ITEMS[key]?.name ?? key}`;
  }

  buyHotdog(): string {
    const s = this.state;
    if (s.cash < 5) return "A Casper's dog is $5. You're broke.";
    s.cash -= 5;
    s.health = Math.min(100, s.health + 25);
    this.markAction("buy");
    return "🌭 Casper's special. +25 HP. Don't ask what's in it.";
  }

  // ---------------- separate storage boxes for each owned property ----------------
  private ownHouseAtDoor(buildingId: number) {
    const b = this.world.buildings[buildingId];
    return !!b && !this.inTutorial && this.owned.get(buildingId)?.ownerId === this.myId && !this.car && dist(this.x, this.y, b.doorX, b.doorY) < 110;
  }

  placeHouseBox(buildingId: number, boxId: number, x: number, y: number): string {
    if (!this.ownHouseAtDoor(buildingId)) return "Visit a property you own.";
    if (!Number.isSafeInteger(boxId) || boxId < 0 || boxId >= HOUSE_BOX_LIMIT || !Number.isFinite(x) || !Number.isFinite(y) || x < 5 || x > 95 || y < 10 || y > 90) return "Invalid box location.";
    const key = String(buildingId), boxes = this.state.houseBoxes[key] ?? [];
    let box = boxes.find(b => b.id === boxId);
    if (!box) { box = { id: boxId, x, y, items: {} }; boxes.push(box); this.state.houseBoxes[key] = boxes; }
    else { box.x = x; box.y = y; }
    return "Box placed.";
  }

  transferHouseItem(buildingId: number, boxId: number, key: string, amount: number, deposit: boolean): string {
    if (!this.ownHouseAtDoor(buildingId)) return "Visit a property you own.";
    if (!Object.hasOwn(ITEMS, key) || !Number.isSafeInteger(amount) || amount <= 0 || typeof deposit !== "boolean") return "Invalid transfer.";
    const box = this.state.houseBoxes[String(buildingId)]?.find(b => b.id === boxId);
    if (!box) return "Box not found.";
    const source = deposit ? this.state.inventory : box.items;
    const destination = deposit ? box.items : this.state.inventory;
    const count = Math.min(amount, source[key] ?? 0);
    if (count <= 0) return "Nothing to transfer.";
    const size = (ITEMS[key]?.w ?? 1) * count;
    if (deposit && weightOf(box.items) + size > HOUSE_BOX_CAPACITY) return "That box is full.";
    if (!deposit && size > this.freeSpace()) return "Not enough room in your bag.";
    source[key] -= count; if (!source[key]) delete source[key];
    destination[key] = (destination[key] ?? 0) + count;
    return `${deposit ? "Stored" : "Took"} ${count} × ${ITEMS[key].name}.`;
  }

  // ---------------- home storage ----------------
  storeItem(key: string, n = 1) {
    if (!Number.isSafeInteger(n) || n <= 0) return;
    const s = this.state;
    const k = Math.min(n, s.inventory[key] ?? 0);
    if (k <= 0) return;
    s.inventory[key] -= k;
    if (s.inventory[key] <= 0) delete s.inventory[key];
    s.storage.items[key] = (s.storage.items[key] ?? 0) + k;
  }

  takeItem(key: string, n = 1): string | null {
    if (!Number.isSafeInteger(n) || n <= 0) return "Invalid quantity.";
    const s = this.state;
    const k = Math.min(n, s.storage.items[key] ?? 0);
    if (k <= 0) return null;
    if (!this.addItem(key, k, true)) return "🎒 Not enough room in your bag.";
    s.storage.items[key] -= k;
    if (s.storage.items[key] <= 0) delete s.storage.items[key];
    return null;
  }

  storeAll() {
    for (const [k, n] of Object.entries({ ...this.state.inventory })) this.storeItem(k, n);
  }

  moveCash(toStorage: boolean, amount: number) {
    if (!Number.isSafeInteger(amount) || amount < 0) return;
    const s = this.state;
    if (toStorage) {
      const a = Math.min(amount, s.cash);
      s.cash -= a;
      s.storage.cash += a;
    } else {
      const a = Math.min(amount, s.storage.cash);
      s.storage.cash -= a;
      s.cash += a;
    }
  }

  moveDrugs(toStorage: boolean, what: "meth" | "product", n: number) {
    if (!Number.isSafeInteger(n) || n < 0) return;
    const s = this.state;
    if (what === "product") {
      if (toStorage) {
        const a = Math.min(n, s.product);
        s.product -= a;
        s.storage.product += a;
      } else {
        const a = Math.min(n, s.storage.product);
        s.storage.product -= a;
        s.product += a;
      }
      return;
    }
    if (toStorage) {
      const a = Math.min(n, s.meth);
      if (a <= 0) return;
      const lacedMoved = Math.round((s.laced * a) / s.meth);
      s.meth -= a;
      s.laced -= lacedMoved;
      s.storage.meth += a;
      s.storage.items.__laced = (s.storage.items.__laced ?? 0) + lacedMoved;
    } else {
      const a = Math.min(n, s.storage.meth);
      if (a <= 0) return;
      const sl = s.storage.items.__laced ?? 0;
      const lacedMoved = Math.round((sl * a) / s.storage.meth);
      s.storage.meth -= a;
      s.storage.items.__laced = sl - lacedMoved;
      if (s.storage.items.__laced <= 0) delete s.storage.items.__laced;
      s.meth += a;
      s.laced += lacedMoved;
    }
  }

  moveAmmo(toStorage: boolean, amount: number) {
    if (!Number.isSafeInteger(amount) || amount < 0) return;
    const s = this.state;
    if (toStorage) {
      const a = Math.min(amount, s.ammo);
      s.ammo -= a;
      s.storage.ammo += a;
    } else {
      const a = Math.min(amount, s.storage.ammo);
      s.storage.ammo -= a;
      s.ammo += a;
    }
  }

  goToStreetEvent() { trackStreetEvent(this); }

  trainStreet(step: number, amount: number) {
    const s = this.state, def = INTERACTIVE_STEPS[step];
    if (!def || s.trainingStep !== step || !Number.isFinite(amount) || amount <= 0) return;
    s.trainingProgress = Math.min(def.targetCount, s.trainingProgress + amount);
    if (s.trainingProgress + 1e-6 < def.targetCount) return;
    s.trainingStep++; s.trainingProgress = 0;
    s.cash += def.rewardCash; s.xp += def.rewardXp;
    if (s.trainingStep === 4 && !this.cars.some(c => c.model === "bicycle" && c.mode !== "wreck" && dist(c.x, c.y, this.x, this.y) < 800)) {
      const block = blockOf(this.x, this.y), spot = randomParkingSpot(block.bx, block.by);
      this.cars.push(this.newCar("bicycle", spot.x, spot.y, spot.angle, "parked"));
    }
    if (s.trainingStep >= TOTAL_INTERACTIVE_STEPS) {
      // The yard has its own dynamic actors; leave them behind and enter the city.
      this.car = null; s.vehicleModel = null; s.activeVehicleCustom = null;
      this.world = getWorld(); this.x = this.world.spawn.x; this.y = this.world.spawn.y;
      this.cars = []; this.npcs = []; this.bots = []; this.curbs = []; this.curbTaken.clear();
      this.curbWindow = -1; this.hiding = null; this.target = null; this.others.clear();
      this.navigation.cancel(); this.missionStage = ""; this.seedCars();
      // Starting missions done: unlock live events on a relaxed pace instead of spamming immediately.
      this.streetEventCd = 45;
      this.nextEventAt = this.time + 210;
      this.cb.toast(`${def.title} complete! +$${def.rewardCash} · +${def.rewardXp} XP — Starting missions finished! Live city events unlocked & jail protection ended.`, "good");
    } else {
      this.cb.toast(`${def.title} complete! +$${def.rewardCash} · +${def.rewardXp} XP`, "good");
    }
  }

  trainingLook(degrees: number) { this.trainStreet(1, Math.min(180, Math.max(0, degrees))); }
  trainingMenu() { this.trainStreet(5, 1); }

  trackTraining() {
    const points = this.state.trainingStep === 2
      ? this.world.trash.filter(b => this.trashCooldownRemaining(b) === 0)
      : this.state.trainingStep === 4 ? this.cars.filter(c => c.model === "bicycle" && c.mode !== "wreck") : [];
    const goal = [...points].sort((a, b) => dist(a.x, a.y, this.x, this.y) - dist(b.x, b.y, this.x, this.y))[0];
    if (goal) this.navigation.start(this.world, this, goal, "Street training", 25);
  }

  // ---------------- random world events ----------------
  private spawnWorldEvent() {
    const roll = Math.random();
    const kind: WorldEventKind = roll < 0.32 ? "cash_drop" : roll < 0.6 ? "supply_crate" : roll < 0.82 ? "free_ride" : "crackdown";
    const p = kind === "crackdown" ? { x: this.x, y: this.y } : this.spawnPoint(380, 900, kind === "free_ride");
    if (!p) { this.nextEventAt = this.time + 15; return; }
    const ev: WorldEvent = { id: this.nextId++, kind, x: p.x, y: p.y, endsAt: this.time + 60, reward: 0 };
    if (kind === "cash_drop") ev.reward = randInt(150, 420);
    if (kind === "supply_crate") { ev.reward = randInt(20, 45); ev.endsAt = this.time + 75; }
    if (kind === "free_ride") {
      const car = this.newCar(Math.random() < 0.5 ? "sports" : "muscle", p.x, p.y, (Math.floor(Math.random() * 4) * Math.PI) / 2, "abandoned");
      car.custom = { ...defaultVehicleCustom(), finish: "metallic", rims: "chrome", underglow: "#22d3ee", engineStage: 1 };
      this.cars.push(car);
      ev.carId = car.id;
      ev.endsAt = this.time + 90;
    }
    // The HUD shows the event name up top and routes a minimap waypoint; no pop-up.
    this.worldEvent = ev;
  }

  updateWorldEvent() {
    if (this.heist) return;
    const ev = this.worldEvent;
    if (!ev) {
      if (this.inTutorial) {
        if (this.nextEventAt < this.time + 210) this.nextEventAt = this.time + 210;
        return;
      }
      // Wait for any active street event to finish so events don't stack.
      if (this.streetEvent) return;
      if (this.time >= this.nextEventAt) this.spawnWorldEvent();
      return;
    }
    const finish = () => {
      this.worldEvent = null;
      this.nextEventAt = this.time + 270 + Math.random() * 170;
      // Breathing room before the next street event spawns.
      if (this.streetEventCd < 90) this.streetEventCd = 90;
    };
    if (this.time > ev.endsAt) {
      if (ev.kind === "crackdown") this.cb.toast("Crackdown over. The extra patrols left.", "info");
      else this.cb.toast(`${WORLD_EVENT_INFO[ev.kind].emoji} Someone else got to the ${WORLD_EVENT_INFO[ev.kind].title.toLowerCase()} first.`, "info");
      finish();
      return;
    }
    const d = dist(ev.x, ev.y, this.x, this.y);
    if (ev.kind === "cash_drop" && d < 40) {
      this.state.cash += ev.reward;
      this.float(`💵 +$${ev.reward}`, "#4ade80");
      this.cb.toast(`💵 Grabbed $${ev.reward} from the armored truck spill!`, "good");
      if (this.witnessed()) this.addStars(1, "Looting a cash spill");
      finish();
    } else if (ev.kind === "supply_crate" && d < 40 && !this.car) {
      this.state.ammo += ev.reward;
      const loot = Math.random() < 0.5 ? "powertools" : Math.random() < 0.5 ? "laptop" : "drone";
      const gotItem = this.addItem(loot, 1, true);
      this.cb.toast(`📦 Crate cracked: +${ev.reward} rounds${gotItem ? ` and a ${ITEMS[loot].name}` : ""}!`, "good");
      finish();
    } else if (ev.kind === "free_ride") {
      if (this.car && this.car.id === ev.carId) {
        this.cb.toast("🔑 Keys were in it. Enjoy the tuned ride!", "good");
        finish();
      } else if (!this.cars.some(c => c.id === ev.carId)) finish();
    }
  }

  // ---------------- break-ins (interior heists) ----------------
  /** Starts picking the lock / kicking the door. Returns an error message, or null when started. */
  beginBreakIn(b: Building): string | null {
    if (b.kind === "police") return "Breaking into Police HQ? Bold. No.";
    if (b.kind === "hotdog") return "That's Casper's. You live here.";
    if (this.owned.get(b.id)?.ownerId === this.myId) return "That's your own place.";
    if (this.car) return "Get out of the car first.";
    const cd = this.breakCd.get(b.id) ?? 0;
    if (cd > this.time) return `Already cleaned this place out. Come back in ${Math.ceil(cd - this.time)}s.`;
    const s = this.state;
    const security = this.owned.get(b.id)?.security ?? 0;
    const need = breakInTime(b.kind) * (this.high ? 0.3 : 1) * (s.upgrades.includes("crowbar") ? 0.6 : 1) * (security >= 3 ? 4 : security >= 1 ? 2 : 1) * (1 - skillBonus(s.skills, "lockpicking"));
    this.breaking = { b, t: 0, need, sx: this.x, sy: this.y, pins: 0, required: 3 + security, lastAttempt: -1 };
    this.markAction("breakinStart");
    if (b.kind === "mansion" || this.owned.get(b.id)?.cameras) this.addStars(1, "Security camera reported a break-in");
    else if (this.witnessed()) this.addStars(1, "Breaking & entering");
    return null;
  }

  /** The pick sweeps continuously; the same simulation clock is replayed on the server. */
  lockpickPosition() {
    const br = this.breaking;
    return br ? (Math.sin(br.t * 2.5 + (br.pins ?? 0) * 1.8) + 1) / 2 : 0;
  }

  pickLock(): string {
    const br = this.breaking;
    if (!br) return "No lock is being picked.";
    if (br.t - (br.lastAttempt ?? -1) < 0.35) return "Wait for the pick to move.";
    br.lastAttempt = br.t;
    const position = this.lockpickPosition();
    if (position >= 0.32 && position <= 0.68) {
      br.pins = Math.min(br.required ?? 3, (br.pins ?? 0) + 1);
      return `Pin set: ${br.pins}/${br.required ?? 3}.`;
    }
    if (Math.random() < 0.45) this.addStars(1, "A neighbor reported a noisy break-in");
    return "Pick slipped. Try again before the police arrive.";
  }

  updateBreaking(dt: number) {
    const br = this.breaking;
    if (!br) return;
    if (this.car || dist(this.x, this.y, br.sx, br.sy) > 16) {
      this.breaking = null;
      this.float("Break-in interrupted", "#9ca3af");
      return;
    }
    br.t += dt;
    if (Math.random() < dt * 4) this.fx.push({ kind: Math.random() < 0.5 ? "spark" : "dust", x: br.b.doorX, y: br.b.doorY });
    if (br.t >= br.need && (br.pins ?? 0) >= (br.required ?? 3)) {
      this.breaking = null;
      const s = this.state;
      const alarmRoll = Math.random();
      const alarm = (this.owned.get(br.b.id)?.security ?? 0) >= 2 || alarmRoll < Math.max(0.02, alarmChance(br.b.kind) - (s.upgrades.includes("crowbar") ? 0.15 : 0));
      const timeLimit = (alarm ? 14 : 30) + (s.upgrades.includes("gloves") ? 6 : 0);
      this.heist = rollHeist(br.b, { alarm, timeLimit });
      this.trainSkill("lockpicking", TRAINING.breakin);
      this.paused = true;
      this.input = { x: 0, y: 0 };
      this.keys.clear();
      this.cb.heist(this.heist);
    }
  }

  moveHeist(dx: number, dy: number) {
    const h = this.heist;
    if (!h || !Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) > 1 || Math.abs(dy) > 1) return;
    const now = gameNow();
    const dt = Math.max(0, Math.min(0.2, (now - (h.lastMoveAt ?? h.startedAt)) / 1000));
    h.lastMoveAt = now;
    const magnitude = Math.hypot(dx, dy);
    if (!magnitude || now > h.startedAt + h.timeLimit * 1000) return;
    h.playerX = Math.max(4, Math.min(96, (h.playerX ?? 50) + dx / Math.max(1, magnitude) * dt * 40));
    h.playerY = Math.max(30, Math.min(90, (h.playerY ?? 84) + dy / Math.max(1, magnitude) * dt * 40));
  }

  lootInReach(spot: LootSpot) {
    const h = this.heist;
    return !!h && Math.hypot((h.playerX ?? 50) - spot.x, (h.playerY ?? 84) - spot.y) <= 13;
  }

  lootGrabTime(spot: LootSpot) {
    const w = spot.key === "cash" || spot.key === "meth" || spot.key === "narcan" ? 1 : ITEMS[spot.key]?.w ?? 1;
    return (0.45 + w * 0.16) * (this.high ? 0.45 : 1) * (this.state.upgrades.includes("gloves") ? 0.7 : 1);
  }

  lootLabel(spot: LootSpot) {
    if (spot.key === "cash") return { emoji: "💵", name: `$${spot.qty} Cash`, value: spot.qty, w: 0 };
    if (spot.key === "meth") return { emoji: "🧊", name: `${spot.qty} Baggie${spot.qty > 1 ? "s" : ""} (sketchy)`, value: 0, w: 0 };
    if (spot.key === "narcan") return { emoji: "💉", name: `${spot.qty} Narcan`, value: 0, w: 0 };
    const it = ITEMS[spot.key];
    return { emoji: it?.emoji ?? "📦", name: `${spot.qty > 1 ? spot.qty + "× " : ""}${it?.name ?? spot.key}`, value: (it?.value ?? 1) * spot.qty, w: (it?.w ?? 1) * spot.qty };
  }

  /** Take an item during a heist. Returns an error string or null on success. */
  takeLoot(spot: LootSpot): string | null {
    if (spot.taken) return null;
    if (!this.lootInReach(spot)) return "Move closer to search that spot.";
    const s = this.state;
    if (spot.key === "cash") s.cash += spot.qty;
    else if (spot.key === "meth") {
      s.meth += spot.qty;
      for (let i = 0; i < spot.qty; i++) if (Math.random() < 0.5) s.laced++;
    } else if (spot.key === "narcan") s.narcan += spot.qty;
    else if (!this.addItem(spot.key, spot.qty, true)) return "🎒 Bag full!";
    this.markAction("heistLoot");
    spot.taken = true;
    return null;
  }

  endHeist(timedOut: boolean): string {
    const h = this.heist;
    if (!h) return "";
    timedOut ||= gameNow() >= h.startedAt + h.timeLimit * 1000;
    const b = h.building;
    this.heist = null;
    this.paused = false;
    this.breakCd.set(b.id, this.time + BREAKIN_COOLDOWN);
    const took = h.loot.filter((l) => l.taken).length;
    this.state.stats.breakins++;
    this.emit("breakin");
    const owner = this.owned.get(h.building.id)?.ownerId;
    if (owner && owner !== this.myId && took > 0) this.emit("player_breakin");
    const deed = this.owned.get(b.id);
    if (took > 0 && deed && deed.ownerId !== this.myId) {
      this.cb.toast(`🏴‍☠️ Raided ${deed.ownerName}'s property!`, "good");
    }
    this.x = b.doorX;
    this.y = b.doorY + (b.doorSide === "top" ? -14 : 14);
    if (timedOut) {
      this.addStars(h.alarm ? 2 : 1, h.alarm ? `Cops responded to the alarm at ${b.name}` : "A neighbor called the cops");
      return `🚨 You got flushed out of ${b.name} with ${took} item${took === 1 ? "" : "s"}!`;
    }
    if (h.alarm) this.ensureStars(1, `Alarm tripped at ${b.name}`);
    return `🏃 Slipped out of ${b.name} with ${took} item${took === 1 ? "" : "s"}.`;
  }

  // ---------------- starter cars ----------------
  seedCars() {
    if (this.inTutorial) {
      this.cars.push(this.newCar("bicycle", this.world.spawn.x + 100, this.world.spawn.y, Math.PI, "parked"));
      return;
    }
    const home = this.world.home;
    // A findable bicycle near the player, plus random bicycles on neighborhood curbs.
    const local = blockOf(this.x, this.y);
    for (let i = 0; i < 12; i++) {
      const p = randomParkingSpot(local.bx, local.by);
      if (!collidesBuilding(this.world, p.x, p.y, 12) && this.clearOfCars(p.x, p.y, 40)) {
        this.cars.push(this.newCar("bicycle", p.x, p.y, p.angle, "parked"));
        break;
      }
    }
    if (dist(this.x, this.y, home.doorX, home.doorY) < 500) {
      const ring = blockRing(home.bx, home.by);
      const cy = home.doorSide === "bottom" ? ring.y + ring.s - 15 : ring.y + 15;
      const starter = this.newCar("beater", home.doorX + 90, cy, Math.PI, "parked");
      starter.color = "#8b5a2b";
      this.cars.push(starter);
      const sedan = this.newCar("sedan", home.doorX - 110, cy, Math.PI, "parked");
      this.cars.push(sedan);
    }
    for (let i = 0; i < 8; i++) {
      const { bx, by } = blockOf(this.x, this.y);
      const tbx = Math.max(0, Math.min(NB - 1, bx + randInt(-1, 1)));
      const tby = Math.max(0, Math.min(NB - 1, by + randInt(-1, 1)));
      const p = randomParkingSpot(tbx, tby);
      const d = dist(p.x, p.y, this.x, this.y);
      if (d < 120 || collidesBuilding(this.world, p.x, p.y, 12) || !this.clearOfCars(p.x, p.y, 60)) continue;
      this.cars.push(this.newCar(pickModel(tbx, tby), p.x, p.y, p.angle, "parked"));
    }
  }

  // ---------------- death / bust ----------------
  respawnAt(b: Building) {
    this.hiding = null;
    if (this.car) this.exitCar();
    this.x = b.doorX;
    this.y = b.doorY + 20;
    this.npcs = this.npcs.filter((n) => n.kind === "ped");
    this.cars = this.cars.filter((c) => c.mode !== "chase");
    this.hotwire = null;
    this.breaking = null;
    this.highUntil = 0;
    this.arrest = 0;
    this.heat = 0;
    this.chaseMax = 0;
    this.pursuitSeen = false;
  }

  die(reason: string) {
    const s = this.state;
    s.cash = Math.floor(s.cash * 0.5);
    s.meth = 0;
    s.laced = 0;
    s.product = 0;
    s.stars = 0;
    s.health = 100;
    s.tweak = 35;
    s.stats.deaths++;
    this.respawnAt(this.world.hospital);
    this.cb.died(reason);
  }

  bust() {
    const s = this.state;
    if (this.inTutorial) {
      s.stars = 0;
      this.arrest = 0;
      this.heat = 0;
      this.cb.toast("🛡️ Training protection: you can't go to jail during the tutorial.", "info");
      return;
    }
    s.cash = Math.floor(s.cash * 0.7);
    s.meth = 0;
    s.laced = 0;
    s.product = 0;
    s.ammo = 0;
    s.inventory = {};
    s.stars = 0;
    s.stats.busts++;
    this.respawnAt(this.world.police);
    this.cb.busted();
  }

  // ---------------- network ----------------
  applySync(data: {
    others: {
      id: number;
      name: string;
      x: number;
      y: number;
      angle: number;
      inCar: boolean;
      vehicleModel?: CarModelId | null;
      vehicleColor?: string | null;
      vehicleCustom?: unknown;
      weapon?: unknown;
      crewTag?: string | null;
      crewColor?: string | null;
      stars: number;
      friend: boolean;
      look?: unknown;
    }[];
    owned: Owned[];
  }) {
    const seen = new Set<number>();
    for (const o of this.inTutorial ? [] : data.others) {
      seen.add(o.id);
      const cur = this.others.get(o.id);
      const vCustom = o.vehicleCustom && typeof o.vehicleCustom === "object" ? sanitizeVehicleCustom(o.vehicleCustom) : null;
      const weapon = isWeaponId(o.weapon) ? o.weapon : null;
      if (cur) {
        cur.tx = o.x;
        cur.ty = o.y;
        cur.angle = o.angle;
        cur.inCar = o.inCar;
        cur.vehicleModel = o.vehicleModel;
        cur.vehicleColor = typeof o.vehicleColor === "string" ? o.vehicleColor : null;
        cur.vehicleCustom = vCustom;
        cur.weapon = weapon;
        cur.crewTag = o.crewTag;
        cur.crewColor = o.crewColor;
        cur.stars = o.stars;
        cur.friend = o.friend;
        cur.name = o.name;
        cur.look = sanitizeLook(o.look);
      } else {
        this.others.set(o.id, {
          ...o,
          vehicleColor: typeof o.vehicleColor === "string" ? o.vehicleColor : null,
          vehicleCustom: vCustom,
          weapon,
          look: sanitizeLook(o.look),
          tx: o.x,
          ty: o.y,
        });
      }
    }
    for (const id of [...this.others.keys()]) if (!seen.has(id)) this.others.delete(id);
    this.owned = new Map(data.owned.map((o) => [o.buildingId, o]));
  }

  // ---------------- minimap ----------------
  renderMinimap(ctx: CanvasRenderingContext2D, size: number, zoom = 1, center = { x: this.x, y: this.y }, centered = false) {
    zoom = Math.max(1, Math.min(8, zoom));
    const span = WORLD_PX / zoom;
    // The round HUD must keep the player centered, including near world edges,
    // where square-map bounds would otherwise push their marker out of the circle.
    // Expanded/pannable maps retain their existing bounded square viewport.
    const left = centered ? center.x - span / 2 : Math.max(0, Math.min(WORLD_PX - span, center.x - span / 2));
    const top = centered ? center.y - span / 2 : Math.max(0, Math.min(WORLD_PX - span, center.y - span / 2));
    ctx.save();
    ctx.clearRect(0, 0, size, size);
    ctx.scale(zoom, zoom);
    ctx.translate(-left * size / WORLD_PX, -top * size / WORLD_PX);
    const sc = size / WORLD_PX;
    if (!this.minimapBases.has(size)) {
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const g = c.getContext("2d");
      if (g) {
        g.fillStyle = "#1f2023";
        g.fillRect(0, 0, size, size);
        for (let by = 0; by < NB; by++)
          for (let bx = 0; bx < NB; bx++) {
            const ring = blockRing(bx, by);
            g.fillStyle = DISTRICTS[districtOfBlock(bx, by)].map;
            g.fillRect(ring.x * sc, ring.y * sc, ring.s * sc, ring.s * sc);
          }
        g.fillStyle = "rgba(0,0,0,0.35)";
        for (const b of this.world.buildings) g.fillRect(b.x * sc, b.y * sc, Math.max(1, b.w * sc), Math.max(1, b.h * sc));
      }
      this.minimapBases.set(size, c);
    }
    ctx.drawImage(this.minimapBases.get(size)!, 0, 0);
    const route = this.navigation.route;
    if (this.navigation.active && route) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      route.points.forEach((p, i) => i === 0 ? ctx.moveTo(p.x * sc, p.y * sc) : ctx.lineTo(p.x * sc, p.y * sc));
      ctx.strokeStyle = "#082f49";
      ctx.lineWidth = (size > 200 ? 6 : 4) / zoom;
      ctx.stroke();
      ctx.strokeStyle = "#67e8f9";
      ctx.lineWidth = (size > 200 ? 3 : 2) / zoom;
      ctx.stroke();
      ctx.restore();
    }
    for (const o of this.owned.values()) {
      const b = this.world.buildings[o.buildingId];
      if (!b) continue;
      ctx.fillStyle = o.ownerId === this.myId ? "#facc15" : "rgba(249,115,22,0.8)";
      ctx.fillRect(b.x * sc, b.y * sc, Math.max(2, b.w * sc), Math.max(2, b.h * sc));
    }
    const dot = (x: number, y: number, c: string, r: number) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x * sc, y * sc, r / zoom, 0, Math.PI * 2);
      ctx.fill();
    };
    if (this.navigation.active && this.navigation.destination) {
      const goal = this.navigation.destination;
      dot(goal.x, goal.y, "#083344", 7);
      dot(goal.x, goal.y, "#67e8f9", 4.5);
      ctx.fillStyle = "#fff";
      ctx.font = `bold ${11 / zoom}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText("GO", goal.x * sc, goal.y * sc - 9 / zoom);
    }
    for (const d of this.world.dealers) dot(d.x, d.y, "#c084fc", 2.5);
    for (const b of [this.world.hospital, this.world.police]) dot(b.doorX, b.doorY, b.kind === "police" ? "#3b82f6" : "#f8fafc", 2.5);
    for (const b of this.world.buildings) {
      const shop = shopKind(b);
      if (shop && zoom >= 2) {
        dot(b.doorX, b.doorY, shop === "grocery" ? "#a3e635" : "#2dd4bf", 2.5);
        if (size > 200 && zoom >= 3) {
          ctx.fillStyle = "#fff";
          ctx.font = `bold ${10 / zoom}px sans-serif`;
          ctx.fillText(shop === "grocery" ? "FOOD" : "CLOTHES", b.doorX * sc, b.doorY * sc - 6 / zoom);
        }
      }
      if (b.kind === "pawn") {
        ctx.save();
        ctx.translate(b.doorX * sc, b.doorY * sc);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = "#fb923c";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 0.9 / zoom;
        ctx.fillRect(-3.2 / zoom, -3.2 / zoom, 6.4 / zoom, 6.4 / zoom);
        ctx.strokeRect(-3.2 / zoom, -3.2 / zoom, 6.4 / zoom, 6.4 / zoom);
        ctx.restore();
      }
    }
    dot(this.world.home.doorX, this.world.home.doorY, "#facc15", 4);
    ctx.font = `${(size > 200 ? 17 : 9) / zoom}px sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText("🌭", this.world.home.doorX * sc, this.world.home.doorY * sc - 5 / zoom);
    for (const n of this.npcs) if (n.kind === "cop" && n.mode !== "dead") dot(n.x, n.y, "#60a5fa", 1.5);
    for (const o of this.others.values()) {
      const wanted = o.stars > 0 && dist(o.x, o.y, this.x, this.y) <= 470 && clearPoliceSight(this.world, this, o);
      dot(o.x, o.y, o.friend ? "#22c55e" : wanted ? "#ef4444" : "#f472b6", 2.5);
    }
    for (const b of this.bots) {
      if (b.mode === "down") continue;
      dot(b.x, b.y, "#a78bfa", 2.5);
    }
    if (this.streetEvent) {
      const target = this.streetEvent.gates[this.streetEvent.gateIndex] ?? this.streetEvent;
      dot(target.x, target.y, "#083344", 7);
      dot(target.x, target.y, "#67e8f9", 5);
      ctx.fillStyle = "#083344";
      ctx.font = `bold ${8 / zoom}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("!", target.x * sc, target.y * sc + 0.5 / zoom);
      ctx.textBaseline = "alphabetic";
    }
    if (this.worldEvent) {
      const ev = this.worldEvent;
      dot(ev.x, ev.y, ev.kind === "crackdown" ? "#3b82f6" : "#facc15", 5);
      ctx.font = `bold ${11 / zoom}px sans-serif`;
      ctx.fillText(WORLD_EVENT_INFO[ev.kind].emoji, ev.x * sc, ev.y * sc - 7 / zoom);
    }
    dot(this.x, this.y, "#fff", 3.5);
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1 / zoom;
    ctx.beginPath();
    ctx.arc(this.x * sc, this.y * sc, 3.5 / zoom, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
