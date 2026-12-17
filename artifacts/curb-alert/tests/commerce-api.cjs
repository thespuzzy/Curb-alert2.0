const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { Pool } = require("pg");
require("./game-fixtures.cjs");
const { getWorld } = require("../src/lib/game/world.ts");
const { defaultState } = require("../src/lib/game/types.ts");
const { shopKind } = require("../src/lib/game/commerce.ts");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
const { Engine } = require("../src/lib/game/engine.ts");
const { pendingInputs } = require("../src/lib/game/simulation.ts");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only.");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const world = getWorld();
let id, session;
async function post(path, body, expected = 200) {
  const r = await fetch(`${base}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json();
  assert.equal(r.status, expected, `${path}: ${d.error ?? ""}`);
  return d;
}
const load = () => post("join", { token: session.token });
const snapshot = () => ({ token: session.token, saveVersion: session.saveVersion, state: session.state, replayVersion: REPLAY_VERSION, inputs: [] });
async function fixture(b, changes = {}) {
  session = await load();
  await pool.query("UPDATE players SET state=$1,x=$2,y=$3,in_car=false,last_seen=NOW() WHERE id=$4", [
    { ...session.state, cash: 2500, health: 30, ...changes, _saveVersion: session.saveVersion + 1 },
    b.doorX, b.doorY + (b.doorSide === "top" ? -24 : 24), id,
  ]);
  session = await load();
}
async function buy(b, action, expected = 200) {
  const d = await post("property", { ...snapshot(), buildingId: b.id, action }, expected);
  session = await load();
  return d;
}
async function main() {
  session = await post("auth/register", { name: `Market${randomBytes(4).toString("hex")}`, password: randomBytes(16).toString("hex"), look: {} });
  id = session.id;
  await require("./complete-tutorial.cjs")(base, session);
  const grocery = world.buildings.find(b => shopKind(b) === "grocery");
  const clothing = world.buildings.find(b => shopKind(b) === "clothing");
  const { rows: deeds } = await pool.query("SELECT building_id FROM properties WHERE season=$1", [session.season]);
  const house = world.buildings.find(b => b.kind === "house" && !deeds.some(o => o.building_id === b.id));
  await pool.query("INSERT INTO properties(season,building_id,owner_id) VALUES($1,$2,$3)", [session.season, house.id, id]);
  await fixture(grocery, { inventory: { phone: 2 } });
  await buy(grocery, "food:sandwich");
  assert.equal(session.state.health, 70);
  assert.equal(session.state.cash, 2490);
  await buy(grocery, "food:meal");
  assert.equal(session.state.health, 100);
  const revision = session.saveVersion;
  await buy(grocery, "food:apple", 400);
  assert.equal(session.saveVersion, revision, "failed purchases do not change saves");
  await buy(clothing, "clothes:street", 400);
  await buy(grocery, "food:constructor", 400);
  await fixture(clothing);
  await buy(clothing, "clothes:street");
  assert.equal(session.look.topColor, "#4c1d95");
  assert.equal(session.state.cash, 2350);
  await buy(clothing, "clothes:tee");
  assert.equal(session.state.cash, 2315);
  await buy(clothing, "clothes:street");
  assert.equal(session.state.cash, 2315, "owned outfits re-equip free");
  assert.equal(session.look.topColor, "#4c1d95");
  await fixture(house);
  for (const level of [1, 2, 3]) {
    await buy(house, "security");
    assert.equal(session.state.homeSecurity[house.id], level);
    const deed = session.owned.find(o => o.buildingId === house.id);
    assert.equal(deed.security, level);
    assert(!Object.hasOwn(deed, "ownerState"), "private owner state must not leak");
  }
  assert.equal(session.state.cash, 1300);
  assert.deepEqual(session.state.inventory, { phone: 2 });
  await buy(house, "security", 400);
  const otherHouse = world.buildings.find(b => b.kind === "house" && b.id !== house.id);
  await fixture(otherHouse);
  await buy(otherHouse, "security", 400);
  await fixture(grocery, { cash: 0 });
  await buy(grocery, "food:meal", 400);
  assert.equal(session.state.health, 30);
  await post("sync", snapshot());
  session = await load();
  assert.equal(session.state.homeSecurity[house.id], 3);
  assert.deepEqual(session.state.ownedClothes, ["street", "tee"]);
  await fixture(grocery, { health: 100, inventory: {} });
  await buy(grocery, "carry:apple:3");
  assert.equal(session.state.health, 100, "packing at full health must not heal or fail");
  assert.equal(session.state.cash, 2488);
  assert.deepEqual(session.state.inventory, { food_apple: 3 });
  const packedRevision = session.saveVersion;
  for (const action of ["carry:apple:0", "carry:apple:1.5", "carry:apple:101", "carry:constructor:1"]) {
    await buy(grocery, action, 400);
    assert.equal(session.saveVersion, packedRevision);
  }
  await buy(clothing, "carry:apple:1", 400);
  await fixture(grocery, { inventory: { cans: 29 }, upgrades: [] });
  await buy(grocery, "carry:apple:2", 400);
  assert.deepEqual(session.state.inventory, { cans: 29 });
  await buy(grocery, "carry:apple:1");
  assert.deepEqual(session.state.inventory, { cans: 29, food_apple: 1 });
  await buy(grocery, "carry:meal:1", 400);
  await fixture(grocery, { cash: 0, inventory: {} });
  await buy(grocery, "carry:apple:1", 400);

  await fixture(grocery, { health: 10, inventory: {} });
  await buy(grocery, "carry:apple:2");
  const callbacks = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
  const client = () => new Engine(id, structuredClone(session.state), session.x, session.y, callbacks, session.simulation);
  const e = client();
  e.eatFood("food_apple", 2);
  const consumed = pendingInputs(e);
  const consumeBody = { ...snapshot(), state: e.state, inputs: consumed };
  await post("sync", consumeBody);
  session = await load();
  assert.equal(session.state.health, 40);
  assert.deepEqual(session.state.inventory, {});
  await post("sync", consumeBody, 409);
  const committed = session.saveVersion;
  await post("sync", { ...snapshot(), inputs: consumed }, 422);
  await post("sync", { ...snapshot(), state: { ...session.state, health: 55 } }, 422);
  session = await load();
  assert.equal(session.saveVersion, committed);
  assert.equal(session.state.health, 40);

  // Food uses the same verified home-storage transfer path as other bag items.
  await fixture(world.home, { health: 5, inventory: { food_sandwich: 3 }, storage: { items: {}, cash: 0, meth: 0, product: 0 } });
  let storage = client();
  storage.storeItem("food_sandwich", 2);
  await post("sync", { ...snapshot(), state: storage.state, inputs: pendingInputs(storage) });
  session = await load();
  assert.equal(session.state.storage.items.food_sandwich, 2);
  storage = client();
  storage.takeItem("food_sandwich", 2);
  storage.eatFood("food_sandwich", 3);
  await post("sync", { ...snapshot(), state: storage.state, inputs: pendingInputs(storage) });
  session = await load();
  assert.equal(session.state.health, 100);
  assert.deepEqual(session.state.inventory, {});
  assert.deepEqual(session.state.storage.items, {});
  await post("sync", snapshot());
  session = await load();
  assert.equal(session.state.health, 100);
  assert.deepEqual(session.state.inventory, {});
  console.log("PASS real API: immediate healing, packed quantities/capacity/prices, persisted food, verified capped eating and storage, duplicate/stale/forged consumption rejection, clothing/security regressions.");
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (id) {
    await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
    await pool.query("DELETE FROM players WHERE id=$1", [id]);
  }
  await pool.end();
});
