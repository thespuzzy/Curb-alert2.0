const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./game-fixtures.cjs");
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState, sanitizeState, capacityOf } = require("../src/lib/game/types.ts");
const { simulationOf, pendingInputs, exportSimulation, replayInputs } = require("../src/lib/game/simulation.ts");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
const { getWorld } = require("../src/lib/game/world.ts");
const world = getWorld(), pawn = world.buildings.find(b => b.kind === "pawn");
const cb = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
function player(state = {}, b = pawn) {
  return { id: 42, state: { ...defaultState(), ...state }, x: b.doorX,
    y: b.doorY + (b.doorSide === "top" ? -24 : 24), lastSeen: new Date() };
}
function engine(p) {
  return new Engine(p.id, structuredClone(p.state), p.x, p.y, cb, simulationOf(p));
}
function replay(p, client) {
  const server = engine(p);
  replayInputs(server, pendingInputs(client), Date.now() + 100, p.lastSeen.getTime());
  assert.deepEqual(server.state, client.state);
  return server;
}
test("cart purchase equips once, costs $900 and retains duffel and belongings", () => {
  const p = player({ cash: 2000, upgrades: ["duffel"], inventory: { phone: 2 } });
  const e = engine(p);
  e.buyUpgrade("cart");
  assert.equal(e.state.cash, 1100);
  assert.equal(e.state.cartEquipped, true);
  assert.equal(e.capacity, 115);
  assert.deepEqual(e.state.inventory, p.state.inventory);
  e.buyUpgrade("cart"); assert.equal(e.state.cash, 1100);
  replay(p, e);
  const poor = engine(player({ cash: 899 }));
  poor.buyUpgrade("cart");
  assert.deepEqual(poor.state.upgrades, []); assert.equal(poor.capacity, 30);
});
test("equipment retains upgrades, applies lifetime skills and refuses overweight unequip without journaling", () => {
  const p = player({ upgrades: ["cart", "duffel"], cartEquipped: true, inventory: { phone: 60 } });
  const e = engine(p), count = pendingInputs(e).length;
  assert.match(e.equipCart(false), /cannot hold/);
  assert.equal(pendingInputs(e).length, count);
  assert.equal(e.state.cartEquipped, true);
  e.sellJunk(); e.equipCart(false); assert.equal(e.capacity, 55);
  e.equipCart(true); assert.equal(e.capacity, 115); replay(p, e);
  const skilled = { ...defaultState(), upgrades: ["cart", "duffel"], cartEquipped: true, skills: { ...defaultState().skills, scavenging: 10000 } };
  assert.equal(capacityOf(skilled), 126.50000000000001);
  assert.equal(capacityOf({ ...skilled, cartEquipped: false }), 60.50000000000001);
});
test("collection and storage obey exact capacity; putting away cart never discards inventory", () => {
  const e = engine(player({ upgrades: ["cart"], cartEquipped: true }, world.home));
  assert(e.addItem("phone", 90)); assert.equal(e.addItem("phone"), false);
  e.storeAll(); assert.equal(e.carried, 0); assert.equal(e.state.storage.items.phone, 90);
  e.equipCart(false); assert.equal(e.capacity, 30);
  assert.equal(e.takeItem("phone", 31), "🎒 Not enough room in your bag.");
  assert.equal(e.takeItem("phone", 30), null);
  assert.equal(e.carried, 30); assert.equal(e.state.storage.items.phone, 60);
  e.equipCart(true); assert.equal(e.takeItem("phone", 60), null);
  assert.equal(e.carried, 90);
  const p = player({ upgrades: ["cart"], cartEquipped: true, inventory: { phone: 90 } }, world.home);
  const client = engine(p);
  client.storeAll(); client.equipCart(false); client.takeItem("phone", 30); client.equipCart(true); client.takeItem("phone", 60);
  replay(p, client);
});
test("legacy cart ownership preserves capacity and every active runtime field", () => {
  const raw = { ...defaultState(), upgrades: ["cart", "duffel"], inventory: { phone: 100 } };
  delete raw.cartEquipped;
  const migrated = sanitizeState(raw);
  assert.equal(migrated.cartEquipped, true); assert.equal(capacityOf(migrated), 115);
  assert.deepEqual(migrated.inventory, raw.inventory);
  assert.equal(sanitizeState({ ...raw, cartEquipped: false }).cartEquipped, false);
  assert.equal(sanitizeState({ ...defaultState(), cartEquipped: true }).cartEquipped, false);
  const p = player(migrated), e = engine(p), historical = exportSimulation(e);
  historical.replayVersion = { protocol: 2, rules: 4 };
  p.state._simulation = historical;
  assert.deepEqual(simulationOf(p), { ...historical, replayVersion: REPLAY_VERSION });
  const restored = engine({ ...p, state: { ...sanitizeState(p.state), _simulation: simulationOf(p) } });
  assert.equal(restored.capacity, 115); assert.equal(restored.carried, 100);
});
test("forged equipment, remote purchases and invalid arguments fail replay", () => {
  const attempt = (p, method, args) => () => replayInputs(engine(p), [{ method, args, at: Date.now() }], Date.now() + 100, p.lastSeen.getTime());
  assert.throws(attempt(player(), "equipCart", [true]), /Invalid gameplay/);
  const owned = player({ upgrades: ["cart"], cartEquipped: true, inventory: { phone: 31 } });
  assert.throws(attempt(owned, "equipCart", [false]), /Invalid gameplay/);
  for (const args of [[], [1], ["false"], [true, false]]) assert.throws(attempt(owned, "equipCart", args), /Invalid gameplay/);
  const remote = player({ cash: 2000 }); remote.x = 0; remote.y = 0;
  assert.throws(attempt(remote, "buyUpgrade", ["cart"]), /Invalid gameplay/);
});

test("real curb collection is replayed into cart capacity and shrinks after pawning", () => {
  const p = player({ upgrades: ["cart"], cartEquipped: true, inventory: { phone: 30 } });
  const prepared = engine(p);
  prepared.curbs = [{ id: "carry-fixture", x: prepared.x, y: prepared.y, charity: false, items: ["phone", "phone"] }];
  p.state._simulation = exportSimulation(prepared);
  const e = engine(p);
  e.computeTarget(); assert.equal(e.target.type, "curb");
  e.interact(); assert.equal(e.carried, 32); assert(e.state.skills.scavenging > 0);
  replay(p, e);
  e.sellJunk(); assert.equal(e.carried, 0); replay(p, e);
});
