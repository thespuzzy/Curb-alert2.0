const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
require("./game-fixtures.cjs");
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState, sanitizeState, MISSIONS } = require("../src/lib/game/types.ts");
const { WEAPONS, AMMO_PACKS, sanitizeWeapons } = require("../src/lib/game/weapons.ts");
const {
  defaultVehicleCustom, customizationQuote, sanitizeVehicleCustom, savedVehicleColor,
} = require("../src/lib/game/vehicle-custom.ts");
const {
  simulationOf, pendingInputs, replayInputs, exportSimulation, canonical, COMMANDS,
} = require("../src/lib/game/simulation.ts");
const { REPLAY_VERSION, requireReplayVersion } = require("../src/lib/game/replay-version.ts");
const { CAR_MODELS } = require("../src/lib/game/vehicles.ts");
const { getWorld } = require("../src/lib/game/world.ts");
const cb = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
const world = getWorld();
const pawn = world.buildings.find(b => b.kind === "pawn");
const point = b => ({ x: b.doorX, y: b.doorY + (b.doorSide === "top" ? -24 : 24) });

function pair(building = pawn) {
  const position = point(building);
  const p = { id: 431, state: { ...defaultState(), cash: 10000 }, lastSeen: new Date() };
  const initial = simulationOf(p);
  const create = () => new Engine(p.id, structuredClone(p.state), position.x, position.y, cb, initial);
  return { p, initial, a: create(), b: create() };
}
function match(a, b, p, allowance = 1000) {
  replayInputs(b, pendingInputs(a), Date.now() + allowance, p.lastSeen.getTime());
  assert.equal(canonical(a.state), canonical(b.state), "verified economic state");
  const client = exportSimulation(a), server = exportSimulation(b);
  assert.equal(canonical(client.runtime), canonical(server.runtime), "verified dynamic world");
  assert.equal(client.seed, server.seed, "verified random stream");
}
function ride(e, model = "sedan") {
  const c = e.newCar(model, e.x, e.y, 0, "abandoned");
  c.color = "#334455";
  c.turnTimer = 1;
  e.cars = [c];
  e.npcs = [];
  e.enterCar(c);
  return c;
}

test("legacy characters gain safe weapon defaults without changing existing assets or missions", () => {
  const old = { ...defaultState(), cash: 712, garage: [
    { id: "existing", buildingId: world.home.id, model: "sedan", color: "#112233", hp: 65 },
  ], missions: { dt2: 3 }, done: ["sr1"] };
  delete old.weapons;
  delete old.equippedWeapon;
  delete old.ammo;
  delete old.activeVehicleCustom;
  delete old.storage.ammo;
  const clean = sanitizeState(old);
  assert.equal(clean.cash, old.cash);
  assert.deepEqual(clean.garage, old.garage);
  assert.deepEqual(clean.missions, old.missions);
  assert.deepEqual(clean.done, old.done);
  assert.deepEqual(clean.weapons, ["fists"]);
  assert.equal(clean.equippedWeapon, "fists");
  assert.equal(clean.ammo, 0);
  assert.equal(clean.storage.ammo, 0);
  assert.deepEqual(sanitizeWeapons(["pistol", "pistol", "__proto__", "bad"]), ["fists", "pistol"]);
  assert.equal(sanitizeState({ weapons: ["knife"], equippedWeapon: "smg" }).equippedWeapon, "fists");
});

test("pawn armory purchases, equipment and ammo replay with exact prices", () => {
  const { a, b, p } = pair();
  a.buyWeapon("pistol");
  const starterAmmo = a.state.ammo;
  a.buyAmmo("small");
  assert.equal(a.state.cash, 10000 - WEAPONS.pistol.price - AMMO_PACKS.small.price);
  assert.equal(a.state.ammo, starterAmmo + 24);
  assert.equal(a.state.equippedWeapon, "pistol");
  const paid = a.state.cash;
  a.buyWeapon("pistol");
  assert.equal(a.state.cash, paid, "owned weapons are equipped, not charged twice");
  a.cycleWeapon();
  assert.equal(a.state.equippedWeapon, "fists");
  a.equipWeapon("pistol");
  match(a, b, p);
});

test("failed purchases and unowned weapon equipment cannot grant free gear", () => {
  const { a, b, p } = pair();
  a.state.cash = b.state.cash = 0;
  a.buyWeapon("smg");
  a.buyAmmo("large");
  a.equipWeapon("smg");
  assert.deepEqual(a.state.weapons, ["fists"]);
  assert.equal(a.state.ammo, 0);
  assert.equal(a.state.equippedWeapon, "fists");
  match(a, b, p);
});

test("ranged fire consumes ammo once, respects cooldown, and replays NPC damage", () => {
  const { a, b, p } = pair();
  for (const e of [a, b]) {
    e.state.weapons = ["fists", "pistol"];
    e.state.equippedWeapon = "pistol";
    e.state.ammo = 2;
    const direction = pawn.doorSide === "top" ? -1 : 1;
    e.angle = direction * Math.PI / 2;
    e.cars = [];
    e.npcs = [{
      id: 981, kind: "ped", x: e.x, y: e.y + direction * 40, dir: 0, hp: 100,
      color: "#888888", skin: "#e0ac69", mode: "walk", timer: 5,
      deadAt: 0, atkCd: 1, robbed: true,
    }];
  }
  a.attack();
  const hp = a.npcs[0].hp;
  assert(hp < 100);
  assert.equal(a.state.ammo, 1);
  a.attack();
  assert.equal(a.state.ammo, 1);
  assert.equal(a.npcs[0].hp, hp);
  assert(a.fx.some(f => f.kind === "shot"));
  match(a, b, p);
});

test("drive-by requires a one-handed ranged weapon and consumes verified ammo", () => {
  const { a, b, p } = pair();
  for (const e of [a, b]) {
    ride(e);
    e.state.weapons = ["fists", "shotgun", "pistol"];
    e.state.equippedWeapon = "shotgun";
    e.state.ammo = 10;
  }
  a.driveByAttack();
  assert.equal(a.state.ammo, 10);
  a.equipWeapon("pistol");
  a.driveByAttack();
  assert.equal(a.state.ammo, 9);
  match(a, b, p);
});

test("empty weapons fail without negative ammunition or unverifiable rewards", () => {
  const { a, b, p } = pair();
  for (const e of [a, b]) {
    e.state.weapons = ["fists", "smg"];
    e.state.equippedWeapon = "smg";
    e.state.ammo = 0;
  }
  a.attack();
  assert.equal(a.state.ammo, 0);
  assert.equal(a.state.cash, 10000);
  match(a, b, p);
});

test("ammo storage moves only owned rounds at a verified home", () => {
  const { a, b, p } = pair(world.home);
  a.state.ammo = b.state.ammo = 24;
  a.moveAmmo(true, 20);
  assert.equal(a.state.ammo, 4);
  assert.equal(a.state.storage.ammo, 20);
  a.moveAmmo(false, 100);
  assert.equal(a.state.ammo, 24);
  assert.equal(a.state.storage.ammo, 0);
  match(a, b, p);
});

test("vehicle customization charges once and survives garage retrieval", () => {
  const { a, b, p } = pair(world.home);
  const ac = ride(a), bc = ride(b);
  const oldColor = ac.color;
  assert.equal(oldColor, bc.color);
  const custom = { ...defaultVehicleCustom(), finish: "metallic", rims: "gold", plate: "NEW 123", engineStage: 1, armorStage: 1 };
  const quote = customizationQuote(oldColor, undefined, "#123456", custom, false);
  a.customizeVehicle("active", "#123456", custom);
  assert.equal(a.state.cash, 10000 - quote);
  assert.equal(ac.color, "#123456");
  assert(ac.maxHp > CAR_MODELS.sedan.hp);
  const cash = a.state.cash;
  a.customizeVehicle("active", "#123456", custom);
  assert.equal(a.state.cash, cash, "same customization costs nothing");
  a.storeVehicle(world.home.id);
  const stored = a.state.garage[0];
  assert.deepEqual(stored.custom, custom);
  a.retrieveVehicle(stored.id);
  const recovered = a.cars.find(c => c.color === "#123456");
  assert(recovered);
  assert.deepEqual(recovered.custom, custom);
  assert.equal(a.state.garage.length, 0);
  match(a, b, p);
});

test("active and stored vehicle repairs charge the verified damage cost", () => {
  const { a, b, p } = pair(world.home);
  const ac = ride(a), bc = ride(b);
  ac.hp = bc.hp = ac.maxHp - 20;
  const activeCost = a.repairCostFor(ac.hp, ac.maxHp);
  a.repairVehicle("active");
  assert.equal(ac.hp, ac.maxHp);
  assert.equal(a.state.cash, 10000 - activeCost);
  a.repairVehicle("active");
  assert.equal(a.state.cash, 10000 - activeCost);
  match(a, b, p);

  const storedPair = pair(world.home);
  const stored = {
    id: "damaged", buildingId: world.home.id, model: "sedan", color: "#123456",
    hp: 110, custom: { ...defaultVehicleCustom(), armorStage: 2 },
  };
  storedPair.a.state.garage = [structuredClone(stored)];
  storedPair.b.state.garage = [structuredClone(stored)];
  const maximum = Math.round(CAR_MODELS.sedan.hp * 1.75);
  const cost = storedPair.a.repairCostFor(stored.hp, maximum);
  storedPair.a.repairVehicle(stored.id);
  assert.equal(storedPair.a.state.garage[0].hp, maximum);
  assert.equal(storedPair.a.state.cash, 10000 - cost);
  match(storedPair.a, storedPair.b, storedPair.p);
});

test("customization preserves upgraded armor when sanitized and rejects unaffordable changes", () => {
  const { a, b, p } = pair(world.home);
  const ac = ride(a);
  ride(b);
  const custom = { ...defaultVehicleCustom(), armorStage: 2 };
  a.state.cash = b.state.cash = 0;
  a.customizeVehicle("active", "#123456", custom);
  assert.equal(ac.custom, undefined);
  assert.equal(ac.maxHp, CAR_MODELS.sedan.hp);
  match(a, b, p);
  const state = sanitizeState({ garage: [{
    id: "armored", buildingId: world.home.id, model: "sedan", color: "#123456",
    hp: CAR_MODELS.sedan.hp * 1.75, custom,
  }] });
  assert.equal(state.garage[0].hp, CAR_MODELS.sedan.hp * 1.75);
  assert.equal(sanitizeVehicleCustom({ plate: "<x> abcdefg", engineStage: 999 }).plate, "X ABCDE");
  assert.equal(sanitizeVehicleCustom({ engineStage: 999 }).engineStage, 0);
});

test("random event generation remains deterministic after a runtime reload", () => {
  const { a, b, p } = pair(world.home);
  a.nextEventAt = b.nextEventAt = 0;
  a.update(0.05);
  match(a, b, p);
  assert(a.worldEvent || a.nextEventAt > 0, "event spawned or safely scheduled another attempt");
  const sim = exportSimulation(a);
  const restored = new Engine(p.id, structuredClone(a.state), a.x, a.y, cb, sim);
  assert.deepEqual(restored.worldEvent, a.worldEvent);
  assert.equal(restored.nextEventAt, a.nextEventAt);
  assert.equal(canonical(exportSimulation(restored)), canonical(sim));
});

test("event cash and supplies cannot be collected twice and replay exactly", () => {
  for (const kind of ["cash_drop", "supply_crate"]) {
    const { a, b, p } = pair(world.home);
    for (const e of [a, b]) {
      e.worldEvent = { id: 990, kind, x: e.x, y: e.y, endsAt: 60, reward: kind === "cash_drop" ? 200 : 24 };
      e.npcs = [];
      e.cars = [];
    }
    a.update(0.05);
    a.update(0.05);
    assert.equal(a.worldEvent, null);
    assert.equal(kind === "cash_drop" ? a.state.cash : a.state.ammo, kind === "cash_drop" ? 10200 : 24);
    match(a, b, p);
  }
});

test("the previous gameplay version migrates without resetting the committed runtime", () => {
  const { a, p } = pair(world.home);
  ride(a);
  const old = exportSimulation(a);
  delete old.runtime.worldEvent;
  delete old.runtime.nextEventAt;
  old.replayVersion = { protocol: 4, rules: 7 };
  const row = { ...p, state: { ...a.state, _simulation: old } };
  const migrated = simulationOf(row);
  assert.deepEqual(migrated.runtime, old.runtime);
  assert.equal(migrated.seed, old.seed);
  assert.equal(migrated.at, old.at);
  assert.deepEqual(migrated.replayVersion, REPLAY_VERSION);
  assert.throws(() => requireReplayVersion(old.replayVersion), /Refresh/);
  const restored = new Engine(p.id, structuredClone(a.state), a.x, a.y, cb, migrated);
  assert.equal(restored.car.id, a.car.id);
  assert.equal(restored.cars.length, a.cars.length);
});

test("corrupt persisted events fail closed rather than creating new rewards", () => {
  const { a, p } = pair();
  const sim = exportSimulation(a);
  sim.runtime.worldEvent = { id: 1, kind: "cash_drop", x: a.x, y: a.y, endsAt: 100, reward: 1e9 };
  assert.throws(() => simulationOf({ ...p, state: { ...a.state, _simulation: sim } }), err => err.code === "SAVE_RUNTIME_INCOMPATIBLE");
});

test("multiplayer rewards require server verification, never a client reward command", () => {
  assert(!COMMANDS.includes("playerOp"));
  assert(MISSIONS.some(m => m.multiplayer && m.id === "mp1"));
  const { a, p } = pair();
  assert.throws(() => replayInputs(a, [{
    method: "playerOp", args: ["race_win", 999], at: p.lastSeen.getTime(),
  }], Date.now(), p.lastSeen.getTime()), /Invalid gameplay input/);
  assert.equal(a.state.cash, 10000);
  const { a: solo, b: online, p: player } = pair();
  solo.state.weapons = online.state.weapons = ["fists", "pistol"];
  solo.state.equippedWeapon = online.state.equippedWeapon = "pistol";
  solo.state.ammo = online.state.ammo = 10;
  online.others.set(999, { id: 999, x: online.x + 5, y: online.y, tx: online.x + 5, ty: online.y, stars: 5 });
  solo.attack();
  replayInputs(online, pendingInputs(solo), Date.now(), player.lastSeen.getTime());
  assert.equal(canonical(solo.state), canonical(online.state));
});

test("shop and home proximity checks reject remote purchases and ammo transfers", () => {
  for (const [method, args] of [["buyWeapon", ["pistol"]], ["buyAmmo", ["large"]], ["moveAmmo", [false, 5]]]) {
    const { a, p } = pair();
    a.x = 32;
    a.y = 32;
    assert.throws(() => replayInputs(a, [{
      method, args, at: p.lastSeen.getTime(),
    }], Date.now(), p.lastSeen.getTime()), /Invalid gameplay input/);
  }
});

test("saved paint and online customization use the acknowledged runtime only", () => {
  assert.equal(savedVehicleColor({ vehicleColor: "#ffffff" }), null);
  assert.equal(savedVehicleColor({ _simulation: { runtime: { carId: 3, cars: [
    { id: 2, color: "#000000" }, { id: 3, color: "#AABBCC" },
  ] } } }), "#aabbcc");
  assert.equal(savedVehicleColor({ _simulation: { runtime: { carId: 3, cars: [{ id: 3, color: "red" }] } } }), null);
  const source = fs.readFileSync(require("node:path").join(__dirname, "../src/app/api/sync/route.ts"), "utf8");
  assert.match(source, /vehicleColor: savedVehicleColor\(o.state\)/);
  assert.match(source, /vehicleCustom: sanitizeState\(o.state\).activeVehicleCustom/);
  assert.match(source, /weapon: sanitizeState\(o.state\).equippedWeapon/);
});
