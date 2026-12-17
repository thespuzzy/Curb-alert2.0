const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { Pool } = require("pg");
require("./game-fixtures.cjs");
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState } = require("../src/lib/game/types.ts");
const { SKILL_IDS } = require("../src/lib/game/skills.ts");
const { exportSimulation, pendingInputs, acknowledgeInputs } = require("../src/lib/game/simulation.ts");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only");
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const cb = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
const ids = []; let s;
async function post(path, body, expected = 200) {
  const r = await fetch(`${base}/api/${path}`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json(); assert.equal(r.status, expected, `${path}: ${d.error ?? ""}`); return d;
}
const load = () => post("join", { token: s.token });
const client = () => new Engine(s.id, structuredClone(s.state), s.x, s.y, cb, s.simulation);
const body = e => ({ token: s.token, saveVersion: s.saveVersion, state: e?.state ?? s.state,
  replayVersion: REPLAY_VERSION, inputs: e ? pendingInputs(e) : [] });
async function fixture(setup) {
  s = await load();
  const e = client(); setup(e);
  await pool.query("UPDATE players SET state=$1,x=$2,y=$3,last_seen=NOW() WHERE id=$4",
    [{ ...e.state, _tutorialStep: 6, _saveVersion: s.saveVersion + 1, _simulation: exportSimulation(e) }, e.x, e.y, s.id]);
  s = await load(); return client();
}
async function save(e) {
  const expected = structuredClone(e.state.skills);
  const snapshot = body(e);
  await post("sync", snapshot);
  acknowledgeInputs(e, snapshot.inputs.length);
  s = await load();
  assert.deepEqual(s.state.skills, expected); return expected;
}
(async () => {
  const name = `Skill${randomBytes(4).toString("hex")}`, password = randomBytes(16).toString("hex");
  s = await post("auth/register", { name, password, look: {} }); ids.push(s.id);
  assert.deepEqual(s.state.skills, defaultState().skills);
  await require("./complete-tutorial.cjs")(base, s);
  // All scene preparation is trusted DB-only; actual submitted events remain
  // the exact journal produced by the shared browser engine.
  let e = await fixture(e => { e.x = 100; e.y = 100; e.cars = []; e.npcs = []; });
  e.input.x = 1; for (let i = 0; i < 8; i++) e.update(0.05);
  const request = body(e);
  const responses = await Promise.all([fetch(`${base}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) }),
    fetch(`${base}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) })]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  s = await load(); assert(s.state.skills.fitness > 0);
  const trained = s.state.skills.fitness;
  await post("sync", { ...body(), state: { ...s.state, skills: { ...s.state.skills, fitness: 10000 } } }, 422);
  await post("sync", { ...body(), inputs: [{ method: "trainSkill", args: ["fitness", 10000], at: Date.now() }] }, 422);
  s = await load(); assert.equal(s.state.skills.fitness, trained);

  e = await fixture(e => { const bin = e.world.trash[0]; e.x = bin.x; e.y = bin.y; e.cars = []; e.npcs = []; });
  e.interact(); assert(e.state.skills.scavenging > 0); await save(e);
  e = await fixture(e => {
    const b = e.world.buildings.find(b => b.kind === "house");
    e.x = b.doorX; e.y = b.doorY;
    e.breaking = { b, t: 0.99, need: 1, sx: e.x, sy: e.y, pins: 3, required: 3, lastAttempt: 0.5 };
    e.npcs = []; e.cars = [];
  });
  e.update(0.05); assert(e.heist); assert(e.state.skills.lockpicking > 0); await save(e);
  e.endHeist(false); await save(e);
  e = await fixture(e => {
    e.x = 100; e.y = 100; e.npcs = [];
    const c = e.newCar("beater", 100, 100, 0, "parked"); e.cars = [c];
    e.state.inventory.screwdriver = 1;
    e.hotwire = { car: c, t: 0.99, need: 1, sx: 100, sy: 100, tool: "Screwdriver", item: "screwdriver" };
  });
  e.update(0.05); assert(e.car); assert(e.state.skills.hotwiring > 0); await save(e);
  e = await fixture(e => { e.npcs = []; e.cars = [e.car]; e.car.x = e.x = 100; e.car.y = e.y = 100; e.car.angle = 0; });
  e.input.x = 1; e.update(0.05); assert(e.state.skills.driving > 0); await save(e);
  e = await fixture(e => {
    e.car = null; e.cars = []; e.npcs = []; e.state.vehicleModel = null;
    e.state.stars = 1; e.pursuitSeen = true; e.heat = 8.99;
  });
  e.update(0.05); assert.equal(e.state.skills.stealth, 25); const allSkills = await save(e);
  assert(SKILL_IDS.every(id => allSkills[id] > 0));
  await post("property", { ...body(), action: "collectAll" }); s = await load();
  assert.deepEqual(s.state.skills, allSkills, "property transactions preserve skills");
  const otherDevice = await post("auth/login", { name, password });
  assert.deepEqual(otherDevice.state.skills, allSkills, "same-character access from another session");
  e = await fixture(e => { e.state.health = 0.001; e.state.tweak = 0; e.state.stars = 0; e.car = null; e.npcs = []; e.cars = []; });
  e.update(0.05); assert(e.state.stats.deaths > 0); await save(e);
  e = await fixture(e => {
    e.state.stars = 1; e.arrest = 0.99; e.car = null; e.cars = [];
    e.npcs = [{ id: e.nextId++, kind: "cop", x: e.x, y: e.y, dir: 0, hp: 50,
      color: "#123456", skin: "#123456", mode: "chase", timer: 0, deadAt: 0, atkCd: 100, robbed: false }];
  });
  e.update(0.05); assert(e.state.stats.busts > 0); await save(e);
  assert.deepEqual(s.state.skills, allSkills, "death and arrest preserve skills");
  await pool.query("UPDATE players SET season='2000-01' WHERE id=$1", [s.id]);
  s = await load(); assert.equal(s.wiped, true);
  assert.deepEqual(s.state.skills, allSkills);
  assert.equal(s.tutorialStep, 6); assert.equal(s.state.stats.deaths, 0);
  assert.equal(s.state.cash, 40); assert.deepEqual(s.state.inventory, {});

  // A genuine pre-skill character with active runtime gets zeros, not seasonal
  // history; compatible migration retains vehicle and random stream.
  const old = client(), historical = exportSimulation(old);
  old.car = old.cars[0];
  const active = exportSimulation(old);
  active.replayVersion = { protocol: 2, rules: 3 }; active.runtimeVersion = 1;
  delete active.runtime.pursuitSeen;
  const legacyState = { ...s.state, cash: 123, xp: 999, _tutorialStep: 6, _saveVersion: s.saveVersion + 1, _simulation: active };
  delete legacyState.skills;
  await pool.query("UPDATE players SET state=$1 WHERE id=$2", [legacyState, s.id]);
  s = await load();
  assert.deepEqual(s.state.skills, defaultState().skills);
  assert.equal(s.state.cash, 123); assert.equal(s.state.xp, 999);
  assert.equal(s.simulation.seed, historical.seed);
  assert.equal(s.simulation.runtime.carId, old.car.id);
  assert.deepEqual(s.simulation.runtime.cars, active.runtime.cars);
  await post("sync", body());
  const fresh = await post("auth/register", { name: `New${randomBytes(4).toString("hex")}`, password, look: {} });
  ids.push(fresh.id); assert.deepEqual(fresh.state.skills, defaultState().skills);
  console.log("PASS six server-verified training paths, forged XP rejection, concurrent stale saves, property persistence, cross-session access, death/arrest, monthly reset, historical runtime migration and new-character isolation.");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  for (const id of ids) { await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]); await pool.query("DELETE FROM players WHERE id=$1", [id]); }
  await pool.end();
});
