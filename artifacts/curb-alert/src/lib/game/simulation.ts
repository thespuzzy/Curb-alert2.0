import type { Engine } from "./engine";
import { inSimulation } from "./simulation-random";
import { ITEMS, UPGRADES, carriedFood, capacityOf, sanitizeState } from "./types";
import { REPLAY_VERSION, RUNTIME_VERSION, requireReplayVersion, incompatibleRuntime } from "./replay-version";
import { getWorld } from "./world";
import type { VehicleControls } from "./controls";
import { AMMO_PACKS, isWeaponId } from "./weapons";
import { sanitizeVehicleCustom } from "./vehicle-custom";

/** Only this input vocabulary crosses the trust boundary. In particular there
 * is no addItem, emit, enterCar, trashLoot, killNpc, or arbitrary method call. */
export const COMMANDS = [
  "interact", "attack", "driveByAttack", "useMeth", "exitCar", "beginBreakIn", "takeLoot", "endHeist",
  "buyFromDealer", "buyNarcan", "sellProduct", "heal", "tradeItemForMeth",
  "tradeAllForMeth", "sellItem", "sellJunk", "buyUpgrade", "buyHotdog", "eatHotdog", "dropItem",
  "storeItem", "takeItem", "storeAll", "moveCash", "moveDrugs", "moveAmmo",
  "storeVehicle", "retrieveVehicle", "eatFood", "equipCart",
  "buyWeapon", "equipWeapon", "cycleWeapon", "buyAmmo",
  "customizeVehicle", "repairVehicle",
  "trainingLook", "trainingMenu", "pickLock", "moveHeist", "placeHouseBox", "transferHouseItem",
] as const;
export type Command = typeof COMMANDS[number];
export interface GameInput {
  method: Command | "update";
  args: unknown[];
  at: number;
  controls?: { x: number; y: number; keys: string[]; vision: number; vehicle?: VehicleControls };
}
export interface Simulation {
  replayVersion: typeof REPLAY_VERSION;
  runtimeVersion: number;
  seed: number;
  at: number;
  runtime?: Record<string, unknown>;
  credit?: number;
  lootAt?: number;
}
interface Running extends Simulation {
  events: GameInput[];
  depth: number;
  replaying: boolean;
}
const running = new WeakMap<Engine, Running>();
// Rendering, remote interpolation and navigation are deliberately not replayed.
const FIELDS = [
  "x", "y", "angle", "npcs", "cars", "trashPruneAt", "curbs", "curbWindow",
  "heat", "arrest", "chaseMax", "time", "nextId", "attackCd", "regen", "highUntil",
  "breaking", "heist", "hiding", "lastPolicePosition", "pursuitSeen",
] as const;
type Dynamic = Record<string, unknown>;
type Methods = Record<string, (...args: unknown[]) => unknown>;

function migrateSkillRuntime(runtime: unknown): unknown {
  // Preserve invalid shapes so validation rejects them rather than turning a
  // corrupt runtime into a fresh world and losing vehicle/loot provenance.
  if (!runtime || typeof runtime !== "object" || Array.isArray(runtime)) return runtime;
  return { ...runtime, pursuitSeen: false };
}

export function simulationOf(p: { id: number; state: unknown; lastSeen: Date }): Simulation {
  const state = p.state as { _simulation?: unknown } | null;
  // This migration is only for trusted DB metadata, never a submitted snapshot.
  // Pre-replay saves have no dynamic world to restore. Do not reset their assets.
  if (!state || !Object.hasOwn(state, "_simulation")) return {
    replayVersion: REPLAY_VERSION, runtimeVersion: RUNTIME_VERSION,
    seed: (p.id ^ 0x6d2b79f5) >>> 0, at: p.lastSeen.getTime(), credit: 1,
  };
  const raw = state._simulation;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return incompatibleRuntime();
  let r = raw as Record<string, unknown>;
  // The oldest historical format is the unversioned runtime.
  // Partial/future version tags must not accidentally take that migration path.
  const legacy = !Object.hasOwn(r, "replayVersion") && !Object.hasOwn(r, "runtimeVersion");
  // Pin the historical identity, not the current constants: a future rules
  // bump must not silently relabel every unversioned save as the new rules.
  if (legacy) r = { ...r, replayVersion: { protocol: 1, rules: 1 }, runtimeVersion: 1 };
  // Commerce and carried food add economic items/commands only. Historical
  // runtimes have no grocery items; preserve every runtime field and RNG roll.
  const version = r.replayVersion as { protocol?: number; rules?: number } | undefined;
  if (r.runtimeVersion === 1 && version?.protocol === 1 && (version.rules === 1 || version.rules === 2)) {
    r = { ...r, replayVersion: REPLAY_VERSION, runtimeVersion: RUNTIME_VERSION,
      runtime: migrateSkillRuntime(r.runtime) };
  } else if (r.runtimeVersion === 1 && version?.protocol === 2 && version.rules === 3) {
    // Skills introduce only a pursuit-observed flag. Preserve active timers,
    // vehicle identities, heist loot, RNG, credit and input timestamps verbatim.
    // Historical pursuits cannot prove prior sight, so start that flag false.
    r = { ...r, replayVersion: REPLAY_VERSION, runtimeVersion: RUNTIME_VERSION,
      runtime: migrateSkillRuntime(r.runtime) };
  } else if (r.runtimeVersion === 2 && version?.protocol === 2 && version.rules === 4) {
    // Cart equipment adds a state flag and input, not a different world. Old
    // owned carts stay active via sanitizeState; runtime/RNG remain untouched.
    r = { ...r, replayVersion: REPLAY_VERSION };
  } else if (r.runtimeVersion === 2 && version?.protocol === 3 && version.rules === 5) {
    // Energy-dependent acceleration changes future ticks only. Preserve the
    // exact committed vehicle speeds, timers, RNG, heists and input timestamps.
    r = { ...r, replayVersion: REPLAY_VERSION };
  } else if (r.runtimeVersion === 2 && version?.protocol === 3 && version.rules === 6) {
    // Pedals are per-tick input only; every existing committed runtime field
    // remains valid, including cars moving when the player last disconnected.
    r = { ...r, replayVersion: REPLAY_VERSION };
  } else if (r.runtimeVersion === 2 && version?.protocol === 4 && version.rules === 7) {
    // Weapons and vehicle upgrades change future actions; the committed world,
    // vehicle identities, heists, RNG and balances must remain untouched.
    r = { ...r, replayVersion: REPLAY_VERSION };
  } else if (r.runtimeVersion === 2 && version?.protocol === 5 && version.rules === 8) {
    // New events begin only on future ticks. Preserve committed vehicles,
    // active events, loot, heists and RNG; established characters keep training complete.
    r = { ...r, replayVersion: REPLAY_VERSION };
  } else if (r.runtimeVersion === 2 && version?.protocol === 6 && (version.rules === 9 || version.rules === 10)) {
    // Slower non-overlapping event pacing, tutorial protection, and trash-can hiding apply
    // to future ticks only. Preserve every committed vehicle, event, loot, heist and RNG value.
    r = { ...r, replayVersion: REPLAY_VERSION };
  } else if (r.runtimeVersion === 2 && version?.protocol === 6 && version.rules === 11) {
    // Energy-scaled movement, gentler cops, bribes and map wrap affect future ticks only.
    // Preserve every committed vehicle, event, loot, heist and RNG value verbatim.
    r = { ...r, replayVersion: REPLAY_VERSION };
  } else if (r.runtimeVersion === 2 && version?.protocol === 6 && version.rules === 12) {
    // Rookie bots join the persisted runtime; older saves start with an empty
    // roster that fills in over the next few ticks. Everything else preserved.
    r = { ...r, replayVersion: REPLAY_VERSION };
  }
  if (r.runtimeVersion === 2 && version?.protocol === 6 && version.rules === 17) {
    // Rules 18 only adds loyalty-gated dealer errands; no runtime shape change.
    r = { ...r, replayVersion: REPLAY_VERSION };
  }
  if (r.runtimeVersion === 2 && version?.protocol === 6 && version.rules === 16) {
    r = { ...r, replayVersion: REPLAY_VERSION };
  }
  if (r.runtimeVersion === 2 && version?.protocol === 6 && version.rules === 15) {
    r = { ...r, replayVersion: REPLAY_VERSION };
  }
  if (r.runtimeVersion === 2 && version?.protocol === 6 && version.rules === 14) {
    r = { ...r, replayVersion: REPLAY_VERSION };
  }
  if (r.runtimeVersion === 2 && version?.protocol === 6 && version.rules === 13) {
    // Preserve committed state; incomplete trainees are moved into the yard by Engine.
    r = { ...r, replayVersion: REPLAY_VERSION };
  }
  if (r.runtimeVersion !== RUNTIME_VERSION ||
      !sameReplayVersion(r.replayVersion)) return incompatibleRuntime();
  // A pre-yard trainee may have been anywhere in the city, even at coordinates
  // that overlap the yard. Force one deterministic migration while preserving
  // their lesson, assets and earned rewards.
  if (sanitizeState(p.state).trainingStep < 6 && (legacy || (version && typeof version.rules === "number" && version.rules < 14)) && r.runtime && typeof r.runtime === "object") {
    const spawn = getWorld().spawn;
    r = { ...r, runtime: { ...(r.runtime as Record<string, unknown>), x: spawn.x, y: spawn.y } };
  }
  const migrated = { ...structuredClone(r), replayVersion: REPLAY_VERSION, runtimeVersion: RUNTIME_VERSION } as unknown as Simulation;
  validateSimulation(migrated);
  return migrated;
}

function sameReplayVersion(raw: unknown): boolean {
  try { requireReplayVersion(raw); return true; } catch { return false; }
}

/** Reject incomplete runtimes rather than silently reseeding vehicles, heists
 * or random rolls. Economic state and revisions are never part of a migration. */
function validateSimulation(s: Simulation) {
  if (!Number.isSafeInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff ||
      !Number.isFinite(s.at) || s.at < 0 ||
      (s.credit !== undefined && (!Number.isFinite(s.credit) || s.credit < 0 || s.credit > 300)) ||
      (s.lootAt !== undefined && (!Number.isFinite(s.lootAt) || s.lootAt < 0))) incompatibleRuntime();
  const r = s.runtime;
  if (r === undefined) return; // initial session, before a dynamic world exists
  if (!r || typeof r !== "object" || Array.isArray(r) ||
      ![...FIELDS, "curbTaken", "breakCd", "carId", "hotwire"].every(k => Object.hasOwn(r, k))) incompatibleRuntime();
  for (const key of ["x", "y", "angle", "trashPruneAt", "curbWindow", "heat", "arrest",
    "chaseMax", "time", "nextId", "attackCd", "regen", "highUntil"]) {
    if (typeof r[key] !== "number" || !Number.isFinite(r[key])) incompatibleRuntime();
  }
  for (const key of ["cars", "npcs", "curbs", "curbTaken", "breakCd"]) {
    if (!Array.isArray(r[key])) incompatibleRuntime();
  }
  if (!(r.curbTaken as unknown[]).every(k => typeof k === "string") ||
      !(r.breakCd as unknown[]).every(v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite))) incompatibleRuntime();
  const cars = r.cars as Engine["cars"];
  if (typeof r.pursuitSeen !== "boolean") incompatibleRuntime();
  if (!cars.every(c => c && Number.isSafeInteger(c.id) && Number.isFinite(c.x) && Number.isFinite(c.y)) ||
      (r.carId !== null && !cars.some(c => c.id === r.carId))) incompatibleRuntime();
  if (r.hotwire !== null && (!r.hotwire || typeof r.hotwire !== "object" ||
      !cars.some(c => c.id === (r.hotwire as { carId?: unknown }).carId))) incompatibleRuntime();
  if (r.heist !== null) {
    const h = r.heist as Engine["heist"];
    if (!h || !h.building || !Number.isInteger(h.building.id) || !Array.isArray(h.loot) ||
        !Number.isFinite(h.startedAt) || !Number.isFinite(h.timeLimit)) incompatibleRuntime();
  }
  if (r.nextEventAt !== undefined &&
      (typeof r.nextEventAt !== "number" || !Number.isFinite(r.nextEventAt) || r.nextEventAt < 0)) incompatibleRuntime();
  if (r.worldEvent !== undefined && r.worldEvent !== null) {
    const event = r.worldEvent as NonNullable<Engine["worldEvent"]>;
    if (typeof event !== "object" || Array.isArray(event) ||
        !Number.isSafeInteger(event.id) ||
        !["cash_drop", "supply_crate", "free_ride", "crackdown"].includes(event.kind) ||
        ![event.x, event.y, event.endsAt, event.reward].every(Number.isFinite) ||
        event.endsAt < 0 || !Number.isSafeInteger(event.reward) || event.reward < 0 || event.reward > 420 ||
        (event.carId !== undefined && !Number.isSafeInteger(event.carId))) incompatibleRuntime();
  }
  if (r.streetEventCd !== undefined && (typeof r.streetEventCd !== "number" || !Number.isFinite(r.streetEventCd) || r.streetEventCd < 0)) incompatibleRuntime();
  const kinds = ["curb_flash", "street_race", "mugging", "lost_wallet", "police_checkpoint", "dealer_flash"];
  if (r.streetEventKind !== undefined && r.streetEventKind !== null && !kinds.includes(String(r.streetEventKind))) incompatibleRuntime();
  if (r.streetEvent !== undefined && r.streetEvent !== null) {
    const event = r.streetEvent as NonNullable<Engine["streetEvent"]>;
    if (!event || typeof event !== "object" || !kinds.includes(event.kind) ||
        typeof event.id !== "string" || event.id.length > 80 ||
        ![event.x, event.y, event.startedAt, event.expiresAt, event.reward].every(Number.isFinite) ||
        event.reward < 0 || event.reward > 420 || event.expiresAt < event.startedAt ||
        !Array.isArray(event.gates) || event.gates.length > 3 ||
        !event.gates.every(g => g && Number.isFinite(g.x) && Number.isFinite(g.y)) ||
        !Number.isInteger(event.gateIndex) || event.gateIndex < 0 || event.gateIndex > event.gates.length ||
        (event.npcId !== null && !Number.isSafeInteger(event.npcId)) ||
        (event.dealerId !== null && typeof event.dealerId !== "string") ||
        (event.curbId !== null && typeof event.curbId !== "string")) incompatibleRuntime();
  }
  if (r.lastStrike !== undefined && r.lastStrike !== null) {
    const strike = r.lastStrike as NonNullable<Engine["lastStrike"]>;
    if (!strike || !Number.isSafeInteger(strike.serial) || strike.serial < 1 || !isWeaponId(strike.weapon) ||
        ![strike.at, strike.x, strike.y, strike.angle].every(Number.isFinite)) incompatibleRuntime();
  }
  if (r.lastAction !== undefined && r.lastAction !== null) {
    const action = r.lastAction as NonNullable<Engine["lastAction"]>;
    const kinds = ["pickpocket", "curb", "enterCar", "exitCar", "hotwireStart", "hotwireDone", "breakinStart", "heistLoot",
      "eat", "buy", "useMeth", "heal", "chop", "storeVehicle", "modCar", "bribe", "wrap", "talk"];
    if (!action || !Number.isSafeInteger(action.serial) || action.serial < 1 || !kinds.includes(action.kind) ||
        !Number.isFinite(action.at)) incompatibleRuntime();
  }
  if (r.bots !== undefined) {
    if (!Array.isArray(r.bots) || r.bots.length > 12) incompatibleRuntime();
    for (const b of r.bots as Engine["bots"]) {
      if (!b || typeof b !== "object" || !Number.isInteger(b.id) || b.id >= 0 ||
          b.bot !== true || typeof b.name !== "string" || b.name.length > 24 ||
          typeof b.look !== "object" ||
          ![b.x, b.y, b.dir, b.hp, b.tx, b.ty, b.timer, b.emoteCd, b.waveCd,
            b.waveT, b.actionT, b.atkCd, b.deadAt, b.stunUntil].every(Number.isFinite) ||
          b.hp < 0 || b.hp > 1000 || typeof b.digOnArrival !== "boolean") incompatibleRuntime();
      if (!["wander", "idle", "dig", "flee", "down"].includes(b.mode)) incompatibleRuntime();
    }
  }
}

export function initializeSimulation(e: Engine, simulation: Simulation) {
  // A stale bundle must not start running a session with newer replay rules.
  requireReplayVersion(simulation.replayVersion);
  if (simulation.runtimeVersion !== RUNTIME_VERSION) incompatibleRuntime();
  validateSimulation(simulation);
  const s: Running = { ...structuredClone(simulation), events: [], depth: 0, replaying: false };
  running.set(e, s);
  const random = () => {
    // Mulberry32: same uniform rolls on the browser and the server.
    s.seed = (s.seed + 0x6d2b79f5) >>> 0;
    let t = s.seed;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  if (s.runtime) {
    const r = s.runtime;
    const target = e as unknown as Dynamic;
    for (const key of FIELDS) if (Object.hasOwn(r, key)) target[key] = structuredClone(r[key]);
    e.curbTaken = new Set(r.curbTaken as string[]);
    e.breakCd = new Map(r.breakCd as [number, number][]);
    e.car = e.cars.find(c => c.id === r.carId) ?? null;
    if (r.worldEvent && typeof r.worldEvent === "object") e.worldEvent = structuredClone(r.worldEvent) as Engine["worldEvent"];
    if (typeof r.nextEventAt === "number" && Number.isFinite(r.nextEventAt)) e.nextEventAt = r.nextEventAt;
    if (r.streetEvent !== undefined) e.streetEvent = structuredClone(r.streetEvent) as Engine["streetEvent"];
    if (typeof r.streetEventCd === "number") e.streetEventCd = r.streetEventCd;
    if (r.streetEventKind !== undefined) e.streetEventKind = r.streetEventKind as Engine["streetEventKind"];
    if (r.lastStrike !== undefined) e.lastStrike = structuredClone(r.lastStrike) as Engine["lastStrike"];
    if (r.bots !== undefined) e.bots = structuredClone(r.bots) as Engine["bots"];
    if (r.lastAction !== undefined) e.lastAction = structuredClone(r.lastAction) as Engine["lastAction"];
    const hotwire = r.hotwire as (NonNullable<Engine["hotwire"]> & { carId: number }) | null;
    const car = hotwire && e.cars.find(c => c.id === hotwire.carId);
    e.hotwire = hotwire && car ? { ...hotwire, car } : null;
    e.paused = !!e.heist;
  } else {
    inSimulation(random, s.at, () => e.seedCars());
  }
  inSimulation(random, s.at, () => e.ensureTrainingLocation());
  e.computeTarget();
  const methods = e as unknown as Methods;
  for (const method of ["update", ...COMMANDS] as const) {
    const original = methods[method].bind(e);
    methods[method] = (...args) => {
      if (s.depth) return original(...args);
      if (!s.replaying && e.savingProperty && method !== "update") return "A property action is saving. Try again.";
      if (!s.replaying && e.heist && !["update", "takeLoot", "endHeist", "moveHeist"].includes(method)) {
        return "Leave the interior first.";
      }
      if (!s.replaying && method === "equipCart" &&
          (typeof args[0] !== "boolean" || !e.state.upgrades.includes("cart") ||
          (!args[0] && e.carried > capacityOf({ ...e.state, cartEquipped: false })))) {
        return original(...args);
      }
      // Failed local attempts are feedback, not consumptions to persist. The
      // server rejects forged/duplicate consumptions before invoking this method.
      if (!s.replaying && method === "eatFood") {
        const [key, n = 1] = args;
        if (typeof key !== "string" || !carriedFood(key) || typeof n !== "number" ||
            !Number.isSafeInteger(n) || n <= 0 || !Object.hasOwn(e.state.inventory, key) ||
            e.state.inventory[key] < n || e.state.health >= 100) return original(...args);
      }
      if (method === "update" && e.paused) return;
      const at = s.replaying ? s.at : Math.max(s.at, Date.now());
      const encoded = args.map(a => a && typeof a === "object" && "id" in a ? (a as { id: unknown }).id : a);
      if (["storeItem", "takeItem", "sellItem", "dropItem", "eatFood"].includes(method) && encoded.length === 1) encoded.push(1);
      if (method === "tradeItemForMeth" && encoded.length === 2) encoded.push(1);
      if (method === "update") {
        const dt = encoded[0];
        encoded[0] = typeof dt === "number" && Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.05)) : 0;
      }
      const event: GameInput = { method, args: structuredClone(encoded), at };
      if (method === "update") event.controls = {
        x: e.input.x, y: e.input.y, keys: [...e.keys], vision: e.vision,
        ...(e.vehicleControls ? {vehicle:structuredClone(e.vehicleControls)} : {}),
      };
      s.at = at;
      // Append before invoking callbacks: searching trash can synchronously
      // start a save, which must include this action.
      if (!s.replaying) s.events.push(event);
      s.depth++;
      try { return inSimulation(random, at, () => original(...args)); }
      finally { s.depth--; }
    };
  }
}

export function pendingInputs(e: Engine): GameInput[] {
  return structuredClone(running.get(e)?.events ?? []);
}
export function acknowledgeInputs(e: Engine, count: number) {
  running.get(e)?.events.splice(0, count);
}
export function exportSimulation(e: Engine): Simulation {
  const s = running.get(e);
  if (!s) throw new Error("Gameplay simulation is not initialized");
  const source = e as unknown as Dynamic;
  const runtime: Dynamic = {};
  for (const key of FIELDS) runtime[key] = source[key];
  runtime.curbTaken = [...e.curbTaken];
  runtime.breakCd = [...e.breakCd];
  runtime.carId = e.car?.id ?? null;
  runtime.worldEvent = e.worldEvent;
  runtime.nextEventAt = e.nextEventAt;
  runtime.streetEvent = e.streetEvent;
  runtime.streetEventCd = e.streetEventCd;
  runtime.streetEventKind = e.streetEventKind;
  runtime.lastStrike = e.lastStrike;
  runtime.bots = e.bots;
  runtime.lastAction = e.lastAction;
  runtime.hotwire = e.hotwire ? { ...e.hotwire, car: undefined, carId: e.hotwire.car.id } : null;
  return structuredClone({ replayVersion: REPLAY_VERSION, runtimeVersion: RUNTIME_VERSION,
    seed: s.seed, at: s.at, credit: s.credit, lootAt: s.lootAt, runtime });
}

export class InvalidGameplay extends Error {}
function requireInput(ok: unknown): asserts ok {
  if (!ok) throw new InvalidGameplay("Invalid gameplay input");
}
const quantity = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 1e12;
const near = (e: Engine, x: number, y: number, range = 110) => Math.hypot(e.x - x, e.y - y) <= range;
const noArgs = new Set<string>([
  "interact", "attack", "driveByAttack", "useMeth", "sellJunk", "buyHotdog", "eatHotdog", "storeAll", "cycleWeapon", "trainingMenu", "pickLock",
]);
const dealerCommands = new Set<string>(["buyFromDealer", "sellProduct", "tradeItemForMeth", "tradeAllForMeth"]);
const itemCommands = new Set<string>(["storeItem", "takeItem", "sellItem", "tradeItemForMeth", "dropItem"]);

/** Replay untrusted intent against server-owned world objects and state. */
export function replayInputs(e: Engine, raw: unknown, now: number, lastSeen: number): Simulation {
  requireInput(Array.isArray(raw) && raw.length <= 20000);
  const s = running.get(e)!;
  // A bounded carry-over allowance tolerates request jitter, not faster clocks.
  let credit = Math.min(300, (s.credit ?? 1) + Math.max(0, now - lastSeen) / 1000);
  s.replaying = true;
  try {
    for (const value of raw) {
      requireInput(value && typeof value === "object");
      const event = value as GameInput;
      try {
      requireInput(typeof event.at === "number" && Number.isFinite(event.at) &&
        event.at >= s.at && event.at <= now + 2000 && Array.isArray(event.args));
      requireInput(event.method === "update" || COMMANDS.includes(event.method));
      s.at = event.at;
      const args = [...event.args];
      if (event.method === "update") {
        requireInput(args.length === 1 && typeof args[0] === "number" && Number.isFinite(args[0]) && args[0] >= 0 && args[0] <= 0.05);
        requireInput(!e.heist);
        credit -= Math.max(args[0], 1 / 240);
        requireInput(credit >= -0.001);
        const c = event.controls;
        requireInput(c && Number.isFinite(c.x) && Number.isFinite(c.y) && Math.abs(c.x) <= 1 &&
          Math.abs(c.y) <= 1 && Array.isArray(c.keys) && c.keys.length <= 20 &&
          c.keys.every(k => typeof k === "string" && k.length <= 20) &&
          Number.isFinite(c.vision) && c.vision >= 0.6 && c.vision <= 1);
        e.input = { x: c.x, y: c.y };
        if (c.vehicle !== undefined) {
          const v=c.vehicle;
          requireInput(v && typeof v === "object" && !Array.isArray(v) &&
            Number.isFinite(v.steer) && Math.abs(v.steer)<=1 &&
            Number.isFinite(v.gas) && v.gas>=0 && v.gas<=1 &&
            Number.isFinite(v.brake) && v.brake>=0 && v.brake<=1 &&
            typeof v.reverse === "boolean");
          e.vehicleControls={steer:v.steer,gas:v.gas,brake:v.brake,reverse:v.reverse};
        } else e.vehicleControls=null;
        e.keys = new Set(c.keys);
        e.vision = c.vision;
        e.paused = false;
      } else {
        if (event.method === "trainingLook") requireInput(args.length === 1 && typeof args[0] === "number" && Number.isFinite(args[0]) && args[0] > 0 && args[0] <= 180);
        if (e.heist) requireInput(event.method === "takeLoot" || event.method === "endHeist" || event.method === "moveHeist");
        if (noArgs.has(event.method)) requireInput(args.length === 0);
        if (event.method === "eatFood") {
          requireInput(args.length === 2 && typeof args[0] === "string" && carriedFood(args[0]) &&
            quantity(args[1]) && (args[1] as number) > 0 &&
            Object.hasOwn(e.state.inventory, args[0]) &&
            e.state.inventory[args[0]] >= (args[1] as number) && e.state.health < 100);
        }
        if (event.method === "interact") {
          // Targets are resolved from simulation, never from submitted objects.
          e.computeTarget();
        }
        if (dealerCommands.has(event.method)) {
          const dealer = e.world.dealers.find(d => d.id === args[0]);
          requireInput(dealer && near(e, dealer.x, dealer.y));
          args[0] = dealer;
          const count = event.method === "buyFromDealer" ? 2 : event.method === "tradeItemForMeth" ? 3 : 1;
          requireInput(args.length === count);
          if (event.method === "buyFromDealer") requireInput(quantity(args[1]) && (args[1] as number) > 0 && (args[1] as number) <= 100);
        }
        if (itemCommands.has(event.method)) {
          const index = event.method === "tradeItemForMeth" ? 1 : 0;
          requireInput(typeof args[index] === "string" && (args[index] as string).length < 40 &&
            quantity(args[index + 1]) && args.length === index + 2);
          // __laced is bookkeeping, not an item to withdraw or sell.
          const key = args[index] as string;
          requireInput(!["__proto__", "prototype", "constructor", "__laced"].includes(key) &&
            (Object.hasOwn(ITEMS, key) || Object.hasOwn(e.state.inventory, key) || Object.hasOwn(e.state.storage.items, key)));
          if (event.method === "dropItem") requireInput((args[1] as number) > 0);
        }
        if (["storeItem", "takeItem", "storeAll", "moveCash", "moveDrugs", "moveAmmo"].includes(event.method)) {
          requireInput(!e.inTutorial && near(e, e.world.home.doorX, e.world.home.doorY));
        }
        if (event.method === "moveCash" || event.method === "moveDrugs" || event.method === "moveAmmo") {
          requireInput(typeof args[0] === "boolean");
          requireInput(args.length === (event.method === "moveDrugs" ? 3 : 2));
          if (event.method === "moveDrugs") requireInput(args[1] === "meth" || args[1] === "product");
          requireInput(quantity(args.at(-1)));
        }
        if (["sellItem", "sellJunk", "buyUpgrade", "buyWeapon", "buyAmmo"].includes(event.method)) {
          requireInput(e.world.buildings.some(b => b.kind === "pawn" && near(e, b.doorX, b.doorY)));
        }
        if (event.method === "buyUpgrade") requireInput(args.length === 1 &&
          typeof args[0] === "string" && Object.hasOwn(UPGRADES, args[0]));
        if (event.method === "buyWeapon") requireInput(args.length === 1 && isWeaponId(args[0]) && args[0] !== "fists");
        if (event.method === "equipWeapon") requireInput(args.length === 1 && isWeaponId(args[0]));
        if (event.method === "buyAmmo") requireInput(args.length === 1 && typeof args[0] === "string" && Object.hasOwn(AMMO_PACKS, args[0]));
        if (event.method === "customizeVehicle") {
          requireInput(args.length === 3 && typeof args[0] === "string" && args[0].length < 80 &&
            typeof args[1] === "string" && /^#[0-9a-f]{6}$/i.test(args[1]) &&
            args[2] && typeof args[2] === "object" && !Array.isArray(args[2]));
          requireInput(e.world.buildings.some(b =>
            (e.canUseGarage(b.id) || b.kind === "pawn") && near(e, b.doorX, b.doorY, 125)));
          args[2] = sanitizeVehicleCustom(args[2]);
        }
        if (event.method === "repairVehicle") {
          requireInput(args.length === 1 && typeof args[0] === "string" && args[0].length < 80);
          requireInput(e.world.buildings.some(b =>
            (e.canUseGarage(b.id) || b.kind === "pawn") && near(e, b.doorX, b.doorY, 125)));
        }
        if (event.method === "equipCart") requireInput(args.length === 1 &&
          typeof args[0] === "boolean" && e.state.upgrades.includes("cart") &&
          (args[0] || e.carried <= capacityOf({ ...e.state, cartEquipped: false })));
        if (event.method === "buyHotdog") requireInput(near(e, e.world.home.doorX, e.world.home.doorY));
        if (event.method === "heal") {
          requireInput(args.length === 1 && args[0] === 80 && near(e, e.world.hospital.doorX, e.world.hospital.doorY));
        }
        if (event.method === "buyNarcan") {
          requireInput(args.length === 1 && (
            args[0] === 60 && near(e, e.world.hospital.doorX, e.world.hospital.doorY) ||
            args[0] === 75 && e.world.dealers.some(d => near(e, d.x, d.y))));
        }
        if (event.method === "placeHouseBox" || event.method === "transferHouseItem") {
          const [buildingId, boxId] = args;
          requireInput(Number.isSafeInteger(buildingId) && Number.isSafeInteger(boxId));
          const building = e.world.buildings[buildingId as number];
          requireInput(building && !e.inTutorial && !e.car && e.owned.get(building.id)?.ownerId === e.myId && near(e, building.doorX, building.doorY));
          if (event.method === "placeHouseBox") requireInput(args.length === 4 && typeof args[2] === "number" && Number.isFinite(args[2]) && typeof args[3] === "number" && Number.isFinite(args[3]));
          else requireInput(args.length === 5 && typeof args[2] === "string" && Object.hasOwn(ITEMS, args[2]) && quantity(args[3]) && (args[3] as number) > 0 && typeof args[4] === "boolean");
        }
        if (event.method === "pickLock") requireInput(e.breaking && near(e, e.breaking.b.doorX, e.breaking.b.doorY, 50));
        if (event.method === "beginBreakIn") {
          const b = e.world.buildings.find(b => b.id === args[0]);
          requireInput(args.length === 1 && b && near(e, b.doorX, b.doorY, 50) && !e.breaking);
          args[0] = b;
        }
        if (event.method === "moveHeist") requireInput(e.heist && args.length === 2 && args.every(v => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1));
        if (event.method === "takeLoot") {
          const spot = e.heist?.loot.find(l => l.id === args[0]);
          requireInput(args.length === 1 && spot && !spot.taken && e.heist && e.lootInReach(spot));
          requireInput(event.at <= e.heist.startedAt + e.heist.timeLimit * 1000 + 250);
          requireInput(event.at + 100 >= (s.lootAt ?? e.heist.startedAt) + e.lootGrabTime(spot) * 1000);
          s.lootAt = event.at;
          args[0] = spot;
        }
        if (event.method === "endHeist") {
          requireInput(args.length === 1 && typeof args[0] === "boolean" && e.heist);
          s.lootAt = undefined;
        }
        if (event.method === "storeVehicle") requireInput(args.length === 1 && Number.isInteger(args[0]));
        if (event.method === "retrieveVehicle") requireInput(args.length === 1 && typeof args[0] === "string");
        if (event.method === "exitCar") requireInput(args.length === 0); // no client-supplied blown flag
      }
      (e as unknown as Methods)[event.method](...args);
      } catch (error) {
        if (error instanceof InvalidGameplay) console.warn("Rejected gameplay command:", event.method, "picking:", !!e.breaking, "inside:", !!e.heist);
        throw error;
      }
    }
  } finally { s.replaying = false; }
  s.credit = Math.max(0, credit);
  return exportSimulation(e);
}

/** Object key order differs after a JSONB round trip. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
