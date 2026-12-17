const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const ts = require("typescript");
const { Pool } = require("pg");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
const { Engine } = require("../src/lib/game/engine.ts");
const { getWorld } = require("../src/lib/game/world.ts");
const { defaultState, sanitizeState, LAB_INTERVAL_MS, LAB_CAP, LAB_COST } = require("../src/lib/game/types.ts");
const { pendingInputs, acknowledgeInputs, canonical, exportSimulation } = require("../src/lib/game/simulation.ts");
const { defaultVehicleCustom } = require("../src/lib/game/vehicle-custom.ts");
const { REPLAY_VERSION, RUNTIME_VERSION } = require("../src/lib/game/replay-version.ts");
const { hidingSpots } = require("../src/lib/game/hiding.ts");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const ids = [], world = getWorld();
const callbacks = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
async function post(path, body, status = 200) {
  const r = await fetch(`${base}/api/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const d = await r.json();
  assert.equal(r.status, status, `${path}: ${d.error ?? ""}`);
  return d;
}
const load = s => post("join", { token: s.token });
async function register() {
  const s = await post("auth/register", {
    name: `Save${randomBytes(4).toString("hex")}`, password: randomBytes(16).toString("hex"), look: {},
  });
  ids.push(s.id);
  await require("./complete-tutorial.cjs")(base, s);
  return s;
}
// Trusted DB fixtures, never a client-side way of granting rewards. Keep the
// revision monotonic, and remove runtime only when deliberately seeding a scene.
async function fixture(s, state, point = { x: world.home.doorX, y: world.home.doorY + 24 }) {
  const current = await load(s);
  await pool.query("UPDATE players SET state=$1,x=$2,y=$3,last_seen=$4 WHERE id=$5", [
    { ...state, _saveVersion: current.saveVersion + 1 }, point.x, point.y, new Date(Date.now() - 240000), s.id,
  ]);
  return load(s);
}
function client(s) {
  const e = new Engine(s.id, structuredClone(s.state), s.x, s.y, callbacks, s.simulation);
  e.owned = new Map(s.owned.map(o => [o.buildingId, o]));
  let clock = s.simulation.at;
  const act = work => {
    const original = Date.now;
    Date.now = () => clock;
    try { return work(e); } finally { Date.now = original; }
  };
  return {
    e, act,
    step(dt = 0.05) { clock += dt * 1000; act(e => e.update(dt)); },
    wait(ms) { clock += ms; },
  };
}
function snapshot(s, c, state = c.e.state) {
  return { token: s.token, saveVersion: s.saveVersion, state,
    replayVersion: REPLAY_VERSION,
    inputs: pendingInputs(c.e), x: c.e.x, y: c.e.y, angle: c.e.angle, inCar: !!c.e.car };
}
async function save(s, c) {
  const body = snapshot(s, c), result = await post("sync", body);
  acknowledgeInputs(c.e, body.inputs.length);
  const current = await load(s);
  assert.equal(current.saveVersion, result.saveVersion);
  assert.equal(canonical(current.state), canonical(c.e.state));
  return current;
}
async function unchanged(s, version = s.saveVersion, state = s.state) {
  const current = await load(s);
  assert.equal(current.saveVersion, version);
  assert.deepEqual(current.state, state);
}
async function persisted(id) {
  const player = (await pool.query("SELECT * FROM players WHERE id=$1", [id])).rows[0];
  const properties = (await pool.query("SELECT * FROM properties WHERE owner_id=$1 ORDER BY id", [id])).rows;
  return { player, properties };
}
async function unversionRuntime(s) {
  const before = await persisted(s.id);
  const raw = structuredClone(before.player.state);
  delete raw._simulation.replayVersion;
  delete raw._simulation.runtimeVersion;
  await pool.query("UPDATE players SET state=$1 WHERE id=$2", [raw, s.id]);
  const old = await persisted(s.id), session = await load(s);
  assert.deepEqual(await persisted(s.id), old, "session migration does not mutate persistent state/revision");
  assert.deepEqual(session.simulation, before.player.state._simulation);
  assert.equal(session.saveVersion, s.saveVersion);
  assert.deepEqual(session.state, s.state);
  return session;
}
async function main() {
  // Only generated accounts receive these trusted fixtures. Exercise the real
  // API, not a mock transport, for every new economic command and asset reload.
  let expanded = await register();
  const armory = world.buildings.find(b => b.kind === "pawn");
  const armoryPoint = { x: armory.doorX, y: armory.doorY + (armory.doorSide === "top" ? -24 : 24) };
  expanded = await fixture(expanded, { ...defaultState(), cash: 10000 }, armoryPoint);
  let expansionClient = client(expanded);
  expansionClient.act(e => {
    e.buyWeapon("pistol");
    e.buyAmmo("small");
    e.attack();
  });
  expanded = await save(expanded, expansionClient);
  assert.equal(expanded.state.ammo, 39);
  assert.equal(expanded.state.equippedWeapon, "pistol");
  expansionClient = client(expanded);
  expansionClient.act(e => e.cycleWeapon());
  expanded = await save(expanded, expansionClient);
  assert.equal(expanded.state.equippedWeapon, "fists");
  await post("sync", { ...snapshot(expanded, client(expanded)), inputs: [{
    method: "playerOp", args: ["race_win", 1], at: expanded.simulation.at,
  }] }, 422);
  const homePoint = { x: world.home.doorX, y: world.home.doorY + 24 };
  expanded = await fixture(expanded, expanded.state, homePoint);
  expansionClient = client(expanded);
  expansionClient.act(e => e.moveAmmo(true, 15));
  expanded = await save(expanded, expansionClient);
  assert.equal(expanded.state.storage.ammo, 15);
  expansionClient = client(expanded);
  expansionClient.act(e => e.moveAmmo(false, 8));
  expanded = await save(expanded, expansionClient);
  assert.equal(expanded.state.storage.ammo, 7);

  expansionClient = client(expanded);
  const sourceCar = expansionClient.e.newCar("sedan", expansionClient.e.x, expansionClient.e.y, 0, "abandoned");
  expansionClient.e.cars = [sourceCar];
  expansionClient.e.enterCar(sourceCar);
  expanded = await fixture(expanded, {
    ...expansionClient.e.state, _simulation: exportSimulation(expansionClient.e),
  }, homePoint);
  expansionClient = client(expanded);
  const custom = { ...defaultVehicleCustom(), finish: "metallic", rims: "gold", plate: "API123", armorStage: 2, engineStage: 1 };
  expansionClient.act(e => e.customizeVehicle("active", "#123456", custom));
  expanded = await save(expanded, expansionClient);
  assert.deepEqual(expanded.state.activeVehicleCustom, custom);
  expansionClient = client(expanded);
  assert.equal(expansionClient.e.car.color, "#123456");
  assert.deepEqual(expansionClient.e.car.custom, custom);
  expansionClient.act(e => e.storeVehicle(world.home.id));
  expanded = await save(expanded, expansionClient);
  const garageId = expanded.state.garage[0].id;
  assert.deepEqual(expanded.state.garage[0].custom, custom);
  expansionClient = client(expanded);
  expansionClient.act(e => e.retrieveVehicle(garageId));
  expanded = await save(expanded, expansionClient);
  assert.equal(expanded.state.garage.length, 0);
  expansionClient = client(expanded);
  assert.equal(expansionClient.e.cars.filter(car => car.color === "#123456").length, 1);
  assert.deepEqual(expansionClient.e.cars.find(car => car.color === "#123456").custom, custom);

  expansionClient.e.worldEvent = { id: 9001, kind: "cash_drop", x: expanded.x, y: expanded.y, endsAt: expansionClient.e.time + 60, reward: 200 };
  expanded = await fixture(expanded, {
    ...expansionClient.e.state, _simulation: exportSimulation(expansionClient.e),
  }, homePoint);
  expansionClient = client(expanded);
  const beforeEvent = expanded.state.cash;
  expansionClient.step();
  expanded = await save(expanded, expansionClient);
  assert.equal(expanded.state.cash, beforeEvent + 200);
  expansionClient = client(expanded);
  assert.equal(expansionClient.e.worldEvent, null);
  expansionClient.step();
  expanded = await save(expanded, expansionClient);
  assert.equal(expanded.state.cash, beforeEvent + 200, "event cannot duplicate after reload");
  console.log("PASS weapons, ammunition, customized vehicle storage/reload, event rewards and rejected mission grants.");

  let a = await register(), b = await register();
  const legacy = { ...defaultState(), cash: 900000, meth: 6, laced: 2, product: 9,
    inventory: { copper: 7, phone: 2 },
    storage: { items: { laptop: 2 }, cash: 200, meth: 3, product: 4 },
    garage: [{ id: "legacy-car", buildingId: world.home.id, model: "sedan", color: "#abcdef", hp: 50 }] };
  // Actual pre-version JSON remains readable and writable without migration.
  await pool.query("UPDATE players SET state=$1,x=$2,y=$3 WHERE id=$4",
    [legacy, world.home.doorX, world.home.doorY + 24, a.id]);
  a = await load(a);
  assert.equal(a.saveVersion, 0);
  assert.deepEqual(a.state, sanitizeState(legacy), "old saves retain their assets with zero-round ammo defaults");
  let c = client(a);
  const old = snapshot(a, c);
  a = await save(a, c);
  assert.equal(a.saveVersion, 1);
  assert.equal((await post("sync", old, 409)).code, "SAVE_CONFLICT");
  for (const v of [undefined, -1, 0.5, "1", null, 999]) {
    await post("sync", { ...snapshot(a, c), saveVersion: v }, 409);
  }
  await post("sync", { token: a.token, saveVersion: a.saveVersion }, 400);
  await post("sync", { ...snapshot(a, c), token: "invalid-token" }, 401);

  // Old bundles cannot bypass compatibility by reporting a current save revision
  // or embedding current versions and arbitrary runtime in their snapshot.
  for (const replayVersion of [undefined, null, {}, { protocol: 0, rules: 1 },
    { protocol: 1, rules: 0 }, { protocol: 999, rules: 999 }]) {
    const before = await persisted(a.id);
    const body = { ...snapshot(a, c), replayVersion,
      state: { ...a.state, _simulation: a.simulation, replayVersion: REPLAY_VERSION },
      action: "buy", buildingId: world.buildings.find(b => b.purchasable).id };
    for (const endpoint of ["sync", "property"]) {
      const d = await post(endpoint, body, 409);
      assert.equal(d.code, "CLIENT_REFRESH_REQUIRED");
      assert.deepEqual(d.replayVersion, REPLAY_VERSION);
    }
    assert.deepEqual(await persisted(a.id), before, "old client changes no assets, properties, timestamps or revision");
  }
  a = await unversionRuntime(a);
  c = client(a);
  a = await save(a, c);
  assert.equal(a.simulation.runtimeVersion, RUNTIME_VERSION);
  assert.deepEqual(a.simulation.replayVersion, REPLAY_VERSION);
  // Unknown saved rules/shapes return an actionable session/write error. They
  // must not be discarded or replaced with client-supplied compatible runtime.
  const known = await persisted(a.id);
  for (const changed of [
    { runtimeVersion: 999 }, { replayVersion: { protocol: 1, rules: 999 } },
    { runtimeVersion: null }, { runtime: {} },
  ]) {
    await pool.query("UPDATE players SET state=$1 WHERE id=$2", [
      { ...known.player.state, _simulation: { ...known.player.state._simulation, ...changed } }, a.id,
    ]);
    const before = await persisted(a.id);
    const joined = await post("join", { token: a.token }, 409);
    assert.equal(joined.code, "SAVE_RUNTIME_INCOMPATIBLE");
    for (const endpoint of ["sync", "property"]) {
      const d = await post(endpoint, { ...snapshot(a, c), simulation: a.simulation,
        state: { ...a.state, _simulation: a.simulation },
        action: "collectAll" }, 409);
      assert.equal(d.code, "SAVE_RUNTIME_INCOMPATIBLE");
    }
    assert.deepEqual(await persisted(a.id), before);
  }
  await pool.query("UPDATE players SET state=$1 WHERE id=$2", [known.player.state, a.id]);
  a = await load(a);
  c = client(a);
  console.log("PASS old-client rejection, read-only legacy migration, unknown-runtime protection and preserved revisions.");

  // Matching revisions cannot grant any protected value, even on beacons or
  // via property actions. Metadata/position in a snapshot confers no authority.
  const tamperings = [
    { cash: a.state.cash + 1 }, { inventory: { ...a.state.inventory, keys_sports: 1 } },
    { storage: { ...a.state.storage, cash: 9999999 } },
    { storage: { ...a.state.storage, items: { laptop: 99 } } },
    { garage: [...a.state.garage, { ...a.state.garage[0], id: "duplicate" }] },
    { garage: [{ ...a.state.garage[0], model: "sports", hp: 100 }] },
    { meth: 9999, laced: 0 }, { product: 9999 }, { narcan: 9999 },
    { xp: 99999 }, { done: ["dt1"], missions: { dt1: 5 } },
    { upgrades: ["cart", "duffel"] }, { loyalty: { dealer1: 10 } },
    { trashClock: 999999 }, { inventory: { phone: -1 } },
  ];
  for (const changed of tamperings) {
    assert.equal((await post("sync", snapshot(a, c, { ...a.state, ...changed }), 422)).code, "INVALID_GAMEPLAY");
    await unchanged(a);
  }
  const spoof = snapshot(a, c, { ...a.state, _simulation: { seed: 1, runtime: {} } });
  await post("sync", { ...spoof, x: 9999, y: 9999, inCar: true });
  a = await load(a);
  assert.equal(a.x, c.e.x);
  assert.equal(a.y, c.e.y);
  assert.equal(a.state.vehicleModel, null);
  c = client(a);
  const beacon = snapshot(a, c, { ...a.state, cash: a.state.cash + 15 });
  const beaconResponse = await fetch(`${base}/api/sync`, {
    method: "POST", body: new Blob([JSON.stringify(beacon)], { type: "application/json" }),
  });
  assert.equal(beaconResponse.status, 422);
  await unchanged(a);
  const at = Date.now();
  for (const event of [
    { method: "trashLoot", args: [] }, { method: "addItem", args: ["keys_sports", 50] },
    { method: "emit", args: ["breakin"] }, { method: "enterCar", args: [{ model: "sports" }] },
    { method: "takeLoot", args: [0] }, { method: "moveCash", args: [true, -100] },
    { method: "moveDrugs", args: [true, "meth", -100] },
    { method: "takeItem", args: ["constructor", 1] }, { method: "buyUpgrade", args: ["constructor"] },
    { method: "update", args: [10000], controls: { x: 1, y: 1, keys: [], vision: 1 } },
    { method: "buyNarcan", args: [-100] }, { method: "heal", args: [-100] },
    { method: "dropItem", args: ["phone", -1] }, { method: "dropItem", args: ["phone", 0.5] },
    { method: "dropItem", args: ["constructor", 1] }, { method: "eatHotdog", args: [100] },
  ]) {
    await post("sync", { ...snapshot(a, c), inputs: [{ ...event, at }] }, 422);
    await unchanged(a);
  }
  console.log("PASS matching-version tampering, privileged commands, negative/prototype payloads, forged position and beacon rewards.");

  // Storage is a conservative transfer, with provenance checked by replay.
  a = await fixture(a, legacy);
  c = client(a);
  c.act(e => {
    e.moveCash(true, 500);
    e.moveCash(false, 100);
    e.storeItem("copper", 3);
    e.takeItem("laptop", 1);
    e.moveDrugs(true, "meth", 3);
    e.moveDrugs(false, "meth", 2);
    e.moveDrugs(true, "product", 4);
    e.moveDrugs(false, "product", 1);
    e.moveCash(true, 0); // UI permits harmless empty transfers.
  });
  const transfers = snapshot(a, c);
  a = await save(a, c);
  assert.equal(a.state.cash + a.state.storage.cash, legacy.cash + legacy.storage.cash);
  assert.equal(a.state.meth + a.state.storage.meth, 9);
  assert.equal(a.state.product + a.state.storage.product, 13);
  assert.equal(a.state.inventory.copper + a.state.storage.items.copper, 7);
  assert.equal(a.state.inventory.laptop + a.state.storage.items.laptop, 2);
  await post("sync", transfers, 409);
  c = client(a); // Reload runtime, not just the economic snapshot.
  c.act(e => e.storeAll());
  a = await save(a, c);
  assert.deepEqual(a.state.inventory, {});
  assert.equal(a.state.storage.items.phone, 2);

  // Two tabs can submit a valid identical transfer only once.
  c = client(a);
  c.act(e => e.moveCash(false, 25));
  const simultaneous = snapshot(a, c);
  const races = await Promise.all([1, 2].map(async () => {
    const r = await fetch(`${base}/api/sync`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(simultaneous),
    });
    return r.status;
  }));
  assert.deepEqual(races.sort(), [200, 409]);
  a = await load(a);
  assert.equal(a.state.cash, simultaneous.state.cash);
  console.log("PASS legitimate cash/item/drug transfers, runtime reload and stale/concurrent transfer replay protection.");
  // Inventory UI consumption/destruction must be replayed, not accepted as
  // arbitrary snapshot changes. Eating an absent item cannot create health.
  a = await fixture(a, { ...defaultState(), health: 40, inventory: { hotdog: 2, phone: 2 } });
  c = client(a);
  c.act(e => { e.eatHotdog(); e.dropItem("phone", 1); });
  a = await save(a, c);
  assert.equal(a.state.health, 65);
  assert.deepEqual(a.state.inventory, { hotdog: 1, phone: 1 });
  c = client(a);
  c.act(e => { e.eatHotdog(); e.dropItem("phone", 1); });
  a = await save(a, c);
  assert.equal(a.state.health, 90);
  assert.deepEqual(a.state.inventory, {});
  c.act(e => { e.eatHotdog(); e.dropItem("phone", 1); });
  a = await save(a, c);
  assert.equal(a.state.health, 90);
  await post("sync", snapshot(a, c, { ...a.state, health: 100 }), 422);
  await unchanged(a);
  console.log("PASS Eat/Drop source consumption, subsequent saves, reload, empty inventory and forged healing rejection.");

  // A real source reward is generated by the original engine and accepted;
  // augmenting the reward or bypassing the bin cooldown is rejected.
  const bin = world.trash[0];
  a = await fixture(a, defaultState(), bin);
  c = client(a);
  c.step();
  c.act(e => { e.computeTarget(); assert.equal(e.target.type, "trash"); e.interact(); });
  assert.equal(c.e.state.stats.trash, 1);
  const realLoot = snapshot(a, c);
  await post("sync", { ...realLoot, state: { ...realLoot.state, cash: realLoot.state.cash + 10000 } }, 422);
  a = await save(a, c);
  c.act(e => e.interact());
  assert.equal(c.e.state.stats.trash, 1);
  a = await save(a, c);
  c = client(a);
  assert.equal(c.e.state.stats.trash, 1);
  assert.ok(Object.keys(c.e.state.trashCooldowns).length);
  console.log("PASS genuine loot, tampered reward rejection and saved bin cooldowns.");

  // Ownership, affordability and lab credit share the same revision/row lock.
  const occupied = await pool.query("SELECT building_id FROM properties WHERE season=$1", [a.season]);
  const free = world.buildings.filter(x => x.purchasable && !occupied.rows.some(p => p.building_id === x.id)).slice(0, 3);
  assert.equal(free.length, 3);
  b = await fixture(b, defaultState());
  let poor = client(b);
  await post("property", { ...snapshot(b, poor, { ...b.state, cash: 900000 }), action: "buy", buildingId: free[0].id }, 422);
  await post("property", { ...snapshot(b, poor), action: "buy", buildingId: free[0].id }, 400);
  await unchanged(b);
  assert.equal((await pool.query("SELECT * FROM properties WHERE owner_id=$1", [b.id])).rowCount, 0);
  a = await fixture(a, legacy);
  c = client(a);
  const beforeBuy = a;
  const buys = await Promise.all(free.slice(0, 2).map(async building => {
    const r = await fetch(`${base}/api/property`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...snapshot(a, c), action: "buy", buildingId: building.id }),
    });
    return r.status;
  }));
  assert.deepEqual(buys.sort(), [200, 409]);
  const deeds = (await pool.query("SELECT * FROM properties WHERE owner_id=$1", [a.id])).rows;
  assert.equal(deeds.length, 1);
  const purchased = free.find(x => x.id === deeds[0].building_id);
  a = await load(a);
  assert.equal(a.state.cash, beforeBuy.state.cash - purchased.price);
  c = client(a);
  await post("property", { ...snapshot(a, c), saveVersion: beforeBuy.saveVersion, action: "lab", buildingId: purchased.id }, 409);
  await post("property", { ...snapshot(a, c), action: "lab", buildingId: purchased.id });
  a = await load(a);
  assert.equal(a.state.cash, beforeBuy.state.cash - purchased.price - LAB_COST);
  c = client(a);
  await pool.query("UPDATE properties SET lab_collected_at=$1 WHERE owner_id=$2",
    [new Date(Date.now() - LAB_INTERVAL_MS * (LAB_CAP + 1)), a.id]);
  const beforeCollection = a;
  const collections = await Promise.all(["collect", "collectAll"].map(async action => {
    const r = await fetch(`${base}/api/property`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...snapshot(a, c), action, buildingId: purchased.id }),
    });
    return { status: r.status, data: await r.json() };
  }));
  assert.deepEqual(collections.map(x => x.status).sort(), [200, 409]);
  assert.equal(collections.find(x => x.status === 200).data.amount, LAB_CAP);
  a = await load(a);
  assert.equal(a.state.product, beforeCollection.state.product + LAB_CAP);
  c = client(a);
  assert.equal((await post("property", { ...snapshot(a, c), action: "collectAll" })).amount, 0);
  a = await load(a);
  await post("property", { ...snapshot(b, poor), action: "collect", buildingId: purchased.id }, 403);
  // Same building, but another player with legitimately seeded cash: conflict,
  // not a deduction. Cheap spoofing never gets past state validation.
  b = await fixture(b, { ...defaultState(), cash: 900000 });
  poor = client(b);
  await post("property", { ...snapshot(b, poor), action: "buy", buildingId: purchased.id }, 409);
  await unchanged(b);
  // Lab affordability checked against the verified cash even when owned.
  await pool.query("INSERT INTO properties(season,building_id,owner_id) VALUES($1,$2,$3)", [b.season, free[2].id, b.id]);
  b = await fixture(b, defaultState());
  poor = client(b);
  await post("property", { ...snapshot(b, poor), action: "lab", buildingId: free[2].id }, 400);
  await post("property", { ...snapshot(b, poor, { ...b.state, cash: 900000 }), action: "lab", buildingId: free[2].id }, 422);
  await unchanged(b);
  assert.equal((await pool.query("SELECT lab FROM properties WHERE owner_id=$1", [b.id])).rows[0].lab, false);
  console.log("PASS property/lab affordability, purchase races, collection double-credit and other-owner rejection.");

  // Garage removal and spawned vehicle commit together, and survive reload.
  a = await fixture(a, legacy);
  c = client(a);
  const message = c.act(e => e.retrieveVehicle("legacy-car"));
  assert.match(message, /retrieved/);
  assert.equal(c.e.state.garage.length, 0);
  const vehicleCount = c.e.cars.length;
  a = await save(a, c);
  a = await unversionRuntime(a);
  c = client(a);
  assert.equal(c.e.cars.length, vehicleCount);
  assert.equal(c.e.cars.filter(v => v.color === "#abcdef" && v.hp === 50).length, 1);
  c.act(e => e.retrieveVehicle("legacy-car"));
  a = await save(a, c);
  assert.equal(c.e.cars.length, vehicleCount);
  await post("sync", snapshot(a, c, { ...a.state, garage: legacy.garage }), 422);
  await unchanged(a);
  console.log("PASS garage provenance, no duplicate retrieval, condition/color preservation and reload.");

  // Legitimate pawn proceeds consume the item at the original price.
  const pawn = world.buildings.find(b => b.kind === "pawn");
  a = await fixture(a, legacy, { x: pawn.doorX, y: pawn.doorY + (pawn.doorSide === "top" ? -24 : 24) });
  c = client(a);
  c.act(e => e.sellItem("phone", 2));
  a = await save(a, c);
  assert.equal(a.state.cash, legacy.cash + 44);
  assert.equal(a.state.inventory.phone, undefined);
  await post("sync", snapshot(a, c, { ...a.state, inventory: legacy.inventory }), 422);
  await unchanged(a);
  // Interior rolls and loot amounts are server-reproducible, with grab time
  // and the active heist checked rather than trusting LootSpot objects.
  const mansion = world.buildings.find(b => b.kind === "mansion" && b.id !== purchased.id);
  a = await fixture(a, { ...defaultState(), upgrades: ["duffel", "cart", "crowbar", "gloves"] },
    { x: mansion.doorX, y: mansion.doorY + (mansion.doorSide === "top" ? -24 : 24) });
  c = client(a);
  assert.equal(c.act(e => e.beginBreakIn(mansion)), null);
  // Set every pin with real, journaled picks while the sweep is in the sweet spot.
  for (let n = 0; n < 4000 && !c.e.heist; n++) {
    c.step();
    const br = c.e.breaking;
    if (br && br.pins < br.required && br.t - br.lastAttempt >= 0.35) {
      const p = c.e.lockpickPosition();
      if (p >= 0.4 && p <= 0.6) assert.match(c.act(e => e.pickLock()), /Pin set/);
    }
  }
  assert.ok(c.e.heist);
  const firstLoot = c.e.heist.loot[0];
  const beforeLoot = snapshot(a, c);
  await post("sync", { ...beforeLoot, inputs: [...beforeLoot.inputs, {
    method: "takeLoot", args: [firstLoot.id], at: beforeLoot.inputs.at(-1).at,
  }] }, 422); // no time spent grabbing
  // Loot must be in reach: walk there with real, journaled interior moves.
  for (let n = 0; n < 200 && !c.e.lootInReach(firstLoot); n++) {
    const h = c.e.heist, dx = firstLoot.x - h.playerX, dy = firstLoot.y - h.playerY, m = Math.hypot(dx, dy);
    c.wait(150);
    c.act(e => e.moveHeist(dx / m, dy / m));
  }
  assert.ok(c.e.lootInReach(firstLoot));
  c.wait(c.e.lootGrabTime(firstLoot) * 1000 + 120);
  assert.equal(c.act(e => e.takeLoot(firstLoot)), null);
  const validLoot = snapshot(a, c);
  await post("sync", { ...validLoot, state: { ...validLoot.state, cash: validLoot.state.cash + 100000 } }, 422);
  a = await save(a, c);
  a = await unversionRuntime(a);
  c = client(a);
  assert.ok(c.e.heist.loot[0].taken);
  c.act(e => e.endHeist(false));
  a = await save(a, c);
  assert.equal(a.state.stats.breakins, 1);
  await post("sync", { ...snapshot(a, c), inputs: [{
    method: "takeLoot", args: [firstLoot.id], at: Date.now(),
  }] }, 422);
  await unchanged(a);
  // Trades and purchases use server-owned prices and consume real inventory.
  const dealer = world.dealers[0];
  a = await fixture(a, { ...legacy, inventory: { ...legacy.inventory, jewelry: 1 } }, { x: dealer.x, y: dealer.y });
  c = client(a);
  c.act(e => {
    e.buyFromDealer(dealer, 2);
    e.buyNarcan(75);
    e.tradeItemForMeth(dealer, "jewelry", 1);
    e.sellProduct(dealer);
  });
  a = await save(a, c);
  assert.equal(a.state.inventory.jewelry, undefined);
  assert.equal(a.state.inventory.phone, 2);
  assert.equal(a.state.product, 0);
  assert.equal(a.state.narcan, 1);
  assert.ok(a.state.meth > legacy.meth);
  await post("sync", { ...snapshot(a, c), inputs: [{
    method: "buyFromDealer", args: [dealer.id, -100], at: Date.now(),
  }] }, 422);
  await unchanged(a);
  console.log("PASS break-in/loot replay and timing, post-heist loot rejection, dealer prices, trades and consumed product.");
  // Concealment from the current main branch survives request boundaries too.
  const bush = hidingSpots(world).find(s => s.kind === "bush");
  a = await fixture(a, { ...defaultState(), stars: 2 }, bush);
  c = client(a);
  c.act(e => { e.computeTarget(); assert.equal(e.target.type, "hide"); e.interact(); });
  assert.ok(c.e.hiding);
  a = await save(a, c);
  c = client(a);
  assert.deepEqual(c.e.hiding, bush);
  c.step();
  a = await save(a, c);
  console.log("PASS concealment runtime survives authoritative save/reload and subsequent frames.");
  // Season reset still increments once and cannot resurrect old runtime/value.
  await pool.query("UPDATE players SET season='2000-01' WHERE id=$1", [a.id]);
  const resets = await Promise.all([load(a), load(a)]);
  assert.equal(resets[0].saveVersion, a.saveVersion + 1);
  assert.equal(resets[1].saveVersion, a.saveVersion + 1);
  await post("sync", snapshot(a, c), 409);
  assert.equal((await load(a)).state.cash, defaultState().cash);
  console.log("PASS consumed pawn assets, original sale prices and atomic season reset.");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (ids.length) {
    await pool.query("DELETE FROM properties WHERE owner_id=ANY($1::int[])", [ids]);
    await pool.query("DELETE FROM players WHERE id=ANY($1::int[])", [ids]);
  }
  await pool.end();
});
