const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { Pool } = require("pg");
require("./game-fixtures.cjs");
const { Engine } = require("../src/lib/game/engine.ts");
const { getWorld } = require("../src/lib/game/world.ts");
const { exportSimulation, pendingInputs } = require("../src/lib/game/simulation.ts");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only");
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const cb = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
let session, id;
async function post(path, body, status = 200) {
  const r = await fetch(`${base}/api/${path}`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json();
  assert.equal(r.status, status, `${path}: ${data.error ?? ""}`);
  return data;
}
const load = async () => session = await post("join", { token: session.token });
const client = () => new Engine(id, structuredClone(session.state), session.x, session.y, cb, session.simulation);
async function fixture(b, setup) {
  await load();
  const e = client();
  e.x = b.doorX; e.y = b.doorY + (b.doorSide === "top" ? -24 : 24);
  e.car = null; e.cars = []; e.npcs = [];
  setup(e);
  await pool.query("UPDATE players SET state=$1,x=$2,y=$3,last_seen=NOW() WHERE id=$4",
    [{ ...e.state, _tutorialStep: 6, _saveVersion: session.saveVersion + 1,
      _simulation: exportSimulation(e) }, e.x, e.y, id]);
  await load(); return client();
}
function body(e) {
  return { token: session.token, saveVersion: session.saveVersion, replayVersion: REPLAY_VERSION,
    state: e.state, inputs: pendingInputs(e) };
}
async function save(e) {
  const expected = structuredClone(e.state);
  await post("sync", body(e)); await load();
  assert.deepEqual(session.state, expected);
  return client();
}
(async () => {
  session = await post("auth/register", { name: `Cart${randomBytes(4).toString("hex")}`,
    password: randomBytes(20).toString("hex"), look: {} });
  id = session.id;
  await require("./complete-tutorial.cjs")(base, session);
  const world = getWorld(), pawn = world.buildings.find(b => b.kind === "pawn");
  let e = await fixture(pawn, e => {
    e.state.cash = 2000; e.state.upgrades = ["duffel"];
    e.state.inventory = { phone: 60 }; e.state.cartEquipped = false;
  });
  e.buyUpgrade("cart"); e = await save(e);
  assert.equal(e.capacity, 115); assert.equal(e.state.cash, 1100);
  const forged = body(e); forged.state = { ...forged.state, cartEquipped: false };
  await post("sync", forged, 422);
  await post("sync", { ...body(e), inputs: [{ method: "equipCart", args: [false], at: Date.now() }] }, 422);
  e.sellItem("phone", 10); e.equipCart(false); e = await save(e);
  assert.equal(e.capacity, 55); assert.equal(e.carried, 50);
  e.equipCart(true); e = await save(e); assert.equal(e.capacity, 115);
  e = await fixture(world.home, () => {});
  e.storeAll(); e.equipCart(false); e.takeItem("phone", 50); e = await save(e);
  assert.equal(e.carried, 50); assert.equal(e.state.cartEquipped, false);
  e.storeAll(); e = await save(e); assert.equal(e.carried, 0);
  assert.equal(e.state.storage.items.phone, 50);
  e.equipCart(true); e.takeItem("phone", 50); e = await save(e);
  assert.equal(e.carried, 50); assert.deepEqual(e.state.storage.items, {});
  // Upgrade historical DB metadata without losing runtime or owned belongings.
  const old = exportSimulation(e); old.replayVersion = { protocol: 2, rules: 4 };
  const state = { ...e.state, _tutorialStep: 6, _saveVersion: session.saveVersion + 1, _simulation: old };
  delete state.cartEquipped;
  await pool.query("UPDATE players SET state=$1 WHERE id=$2", [state, id]);
  await load(); assert.equal(session.state.cartEquipped, true);
  assert.deepEqual(session.simulation.runtime, old.runtime);
  e = await save(client()); assert.equal(e.carried, 50);
  console.log("PASS cart API purchase, snapshot forgery, overweight rejection, sell/equip, storage, reload and legacy migration.");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (id) {
    await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
    await pool.query("DELETE FROM players WHERE id=$1", [id]);
  }
  await pool.end();
});
