const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./game-fixtures.cjs");
const { purchase, securityLevel, shopKind } = require("../src/lib/game/commerce.ts");
const { defaultState, sanitizeState, weightOf, capacityOf, FOOD } = require("../src/lib/game/types.ts");
const { Engine } = require("../src/lib/game/engine.ts");
const { getWorld } = require("../src/lib/game/world.ts");
const { simulationOf, exportSimulation, pendingInputs, replayInputs, InvalidGameplay } = require("../src/lib/game/simulation.ts");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
const world = getWorld();
const grocery = world.buildings.find(b => shopKind(b) === "grocery");
const clothes = world.buildings.find(b => shopKind(b) === "clothing");
const house = world.buildings.find(b => b.kind === "house");
const callbacks = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };

test("food heals with a cap and refuses wrong shops, full health and insufficient funds", () => {
  const s = { ...defaultState(), cash: 100, health: 80 };
  assert.throws(() => purchase(s, clothes, "food:apple", false));
  const d = purchase(s, grocery, "food:sandwich", false);
  assert.equal(d.cost, 10);
  assert.equal(s.health, 100);
  assert.throws(() => purchase(s, grocery, "food:apple", false));
  s.health = 30; s.cash = 0;
  assert.throws(() => purchase(s, grocery, "food:meal", false));
  assert.equal(s.health, 30);
  assert.throws(() => purchase(s, grocery, "food:constructor", false));
});
test("outfits and individual clothes are purchased once and re-equipped free", () => {
  const s = { ...defaultState(), cash: 1000 };
  assert.throws(() => purchase(s, grocery, "clothes:street", false));
  assert.equal(purchase(s, clothes, "clothes:street", false).cost, 150);
  assert.equal(purchase(s, clothes, "clothes:street", false).cost, 0);
  assert.equal(purchase(s, clothes, "clothes:tee", false).clothing.top, "tshirt");
  assert.deepEqual(s.ownedClothes, ["street", "tee"]);
  assert.deepEqual(sanitizeState(s).ownedClothes, s.ownedClothes);
});
test("property security upgrades are sequential, persistent and ownership-checked", () => {
  const s = { ...defaultState(), cash: 2000 };
  assert.throws(() => purchase(s, house, "security", false));
  for (const [i, cost] of [150, 350, 700].entries()) {
    assert.equal(purchase(s, house, "security", true).cost, cost);
    assert.equal(securityLevel(sanitizeState(s), house.id), i + 1);
  }
  assert.throws(() => purchase(s, house, "security", true));
  assert.equal(securityLevel(s, grocery.id), 0);
});
test("security slows actual break-ins and alarm upgrades guarantee an alarm", () => {
  const durations = [];
  for (const security of [0, 1, 2, 3]) {
    const p = { id: 42, state: defaultState(), lastSeen: new Date() };
    const e = new Engine(42, p.state, house.doorX, house.doorY, callbacks, simulationOf(p));
    e.owned.set(house.id, { buildingId: house.id, ownerId: 99, security, ownerName: "Other", lab: false, labCollectedAt: null });
    assert.equal(e.beginBreakIn(house), null);
    durations.push(e.breaking.need);
    if (security >= 2) {
      // Higher security needs more pins; the pick minigame itself is covered by break-in.test.ts.
      assert.equal(e.breaking.required, 3 + security);
      e.breaking.pins = e.breaking.required;
      e.updateBreaking(e.breaking.need);
      assert.equal(e.heist.alarm, true);
    }
  }
  assert.equal(durations[1], durations[0] * 2);
  assert.equal(durations[3], durations[0] * 4);
});
test("historical commerce migration retains all runtime and RNG data", () => {
  const p = { id: 42, state: defaultState(), lastSeen: new Date() };
  const e = new Engine(42, p.state, world.spawn.x, world.spawn.y, callbacks, simulationOf(p));
  e.car = e.cars[0];
  const old = exportSimulation(e);
  old.replayVersion = { protocol: 1, rules: 1 };
  old.runtimeVersion = 1;
  p.state._simulation = old;
  const migrated = simulationOf(p);
  assert.deepEqual(migrated, { ...old, replayVersion: REPLAY_VERSION, runtimeVersion: 2 });
  old.replayVersion = { protocol: 1, rules: 2 };
  assert.deepEqual(simulationOf(p), { ...old, replayVersion: REPLAY_VERSION, runtimeVersion: 2 });
});

const makeEngine = (state, b = world.home) => new Engine(42, structuredClone(state),
  b.doorX, b.doorY, callbacks, simulationOf({ id: 42, state, lastSeen: new Date() }));

test("packing all groceries preserves health and respects cash, quantities and exact capacity", () => {
  for (const [id, food] of Object.entries(FOOD)) {
    const s = { ...defaultState(), cash: 10000 };
    const cost = purchase(s, grocery, `carry:${id}:3`, false).cost;
    assert.equal(cost, food.price * 3);
    assert.equal(s.health, 100);
    assert.equal(s.inventory[`food_${id}`], 3);
    assert.equal(weightOf(s.inventory), food.w * 3);
    assert.deepEqual(sanitizeState(s).inventory, s.inventory);
    s.inventory = { cans: capacityOf(s) - food.w };
    purchase(s, grocery, `carry:${id}:1`, false);
    const before = structuredClone(s);
    assert.throws(() => purchase(s, grocery, `carry:${id}:1`, false), /room/);
    assert.deepEqual(s, before);
    s.upgrades.push("duffel");
    purchase(s, grocery, `carry:${id}:1`, false);
  }
  const s = { ...defaultState(), cash: 3 };
  assert.throws(() => purchase(s, grocery, "carry:apple:1", false), /cash/);
  s.cash = 1000;
  for (const action of ["carry:constructor:1", "carry:apple", "carry:apple:0",
    "carry:apple:-1", "carry:apple:1.5", "carry:apple:NaN", "carry:apple:101",
    "carry:apple:9007199254740992", "carry:apple:1:extra"]) {
    const before = structuredClone(s);
    assert.throws(() => purchase(s, grocery, action, false));
    assert.deepEqual(s, before);
  }
  assert.throws(() => purchase(s, clothes, "carry:apple:1", false), /grocery/);
});

test("eating stacks consumes exact quantities, caps healing and never wastes food at full health", () => {
  const e = makeEngine({ ...defaultState(), health: 20, inventory: { food_apple: 3, food_meal: 1 } });
  e.eatFood("food_apple", 2);
  assert.equal(e.state.health, 50);
  assert.equal(e.state.inventory.food_apple, 1);
  e.eatFood("food_meal");
  assert.equal(e.state.health, 100);
  assert(!Object.hasOwn(e.state.inventory, "food_meal"));
  const before = structuredClone(e.state), journal = pendingInputs(e);
  for (const [key, n] of [["food_apple", 1], ["food_meal", 1], ["constructor", 1],
    ["food_apple", 0], ["food_apple", -1], ["food_apple", 1.5], ["food_apple", 5]]) e.eatFood(key, n);
  assert.deepEqual(e.state, before);
  assert.deepEqual(pendingInputs(e), journal, "failed attempts must not poison subsequent saves");
});

test("food stores and withdraws in quantities, cannot be eaten from storage, pawned or traded", () => {
  const state = { ...defaultState(), health: 10, inventory: { food_sandwich: 3, hotdog: 1, phone: 2 } };
  const e = makeEngine(state);
  e.storeItem("food_sandwich", 2);
  e.eatFood("food_sandwich");
  assert.equal(e.state.health, 50);
  e.eatFood("food_sandwich");
  assert.equal(e.state.health, 50);
  assert.equal(e.takeItem("food_sandwich", 2), null);
  assert.equal(e.state.inventory.food_sandwich, 2);
  assert(!Object.hasOwn(e.state.storage.items, "food_sandwich"));
  e.storeAll();
  e.state.inventory = { cans: 30 };
  assert.match(e.takeItem("food_sandwich", 2), /room/);
  assert.equal(e.state.storage.items.food_sandwich, 2);
  e.state.inventory = { food_sandwich: 2, hotdog: 1, phone: 2 };
  const food = { food_sandwich: 2, hotdog: 1 };
  e.sellItem("food_sandwich", 2);
  e.sellItem("hotdog");
  assert.equal(e.state.inventory.food_sandwich, 2);
  e.sellJunk();
  assert.deepEqual(e.state.inventory, food);
  const cash = e.state.cash;
  e.sellJunk();
  assert.equal(e.state.cash, cash);
  e.tradeItemForMeth(world.dealers[0], "food_sandwich", 2);
  e.tradeAllForMeth(world.dealers[0]);
  assert.deepEqual(e.state.inventory, food);
  assert.equal(e.state.meth, 0);
});

test("shared replay verifies consumption and storage; duplicate, forged and malformed eating is rejected", () => {
  const state = { ...defaultState(), health: 10, inventory: { food_apple: 2 } };
  // Use identical server-owned simulation timestamps and RNG.
  const sim = simulationOf({ id: 42, state, lastSeen: new Date() });
  const local = new Engine(42, structuredClone(state), world.home.doorX, world.home.doorY, callbacks, sim);
  const remote = new Engine(42, structuredClone(state), world.home.doorX, world.home.doorY, callbacks, sim);
  local.storeItem("food_apple", 2);
  local.takeItem("food_apple", 2);
  local.eatFood("food_apple", 2);
  const inputs = pendingInputs(local), now = Date.now();
  replayInputs(remote, inputs, now, sim.at);
  assert.deepEqual(remote.state, local.state);
  assert.equal(remote.state.health, 40);
  assert.equal(exportSimulation(remote).seed, exportSimulation(local).seed);
  assert.throws(() => replayInputs(remote, [inputs.at(-1)], now, sim.at), InvalidGameplay);
  for (const args of [["food_apple", 3], ["food_meal", 1], ["constructor", 1],
    ["food_apple", 0], ["food_apple", 1.5], ["food_apple", "1"], ["food_apple"]]) {
    const e = new Engine(42, structuredClone(state), world.home.doorX, world.home.doorY, callbacks, sim);
    assert.throws(() => replayInputs(e, [{ method: "eatFood", args, at: now }], now, sim.at), InvalidGameplay);
  }
});
