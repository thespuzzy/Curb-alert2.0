const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const ts = require("typescript");
const { Pool } = require("pg");
require.extensions[".ts"] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState } = require("../src/lib/game/types.ts");
const { simulationOf, exportSimulation, pendingInputs, acknowledgeInputs } = require("../src/lib/game/simulation.ts");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://localhost:80";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const ids = [], crewIds = [];
const cb = { toast() {}, modal() {}, heist() {}, died() {}, busted() {} };
async function post(path, body, expected = 200) {
  const r = await fetch(`${base}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json();
  assert.equal(r.status, expected, `${path}/${body.action ?? ""}: ${d.error ?? ""}`);
  return d;
}
async function account() {
  const suffix = randomBytes(4).toString("hex"), password = randomBytes(16).toString("hex");
  const s = await post("auth/register", { name: `Full${suffix}`, password, look: {} });
  ids.push(s.id);
  await require("./complete-tutorial.cjs")(base, s);
  return { ...s, password };
}
async function fixture(s, overrides = {}, x = 32, y = 32, inCar = false) {
  const current = await post("join", { token: s.token });
  const state = { ...defaultState(), cash: 3000, ...overrides };
  const sim = simulationOf({ id: s.id, state, lastSeen: new Date(Date.now() - 5000) });
  const e = new Engine(s.id, state, x, y, cb, sim);
  e.cars = []; e.npcs = [];
  if (inCar) { const c = e.newCar("sedan", x, y, 0, "abandoned"); e.cars.push(c); e.enterCar(c); }
  await pool.query("update players set state=$1, x=$2, y=$3, angle=0, in_car=$4, last_seen=now() where id=$5", [
    { ...e.state, _tutorialStep: 6, _saveVersion: current.saveVersion + 1, _simulation: exportSimulation(e) }, x, y, inCar, s.id,
  ]);
  return open(s);
}
async function open(s) {
  const fresh = await post("join", { token: s.token });
  const e = new Engine(s.id, structuredClone(fresh.state), fresh.x, fresh.y, cb, fresh.simulation);
  e.owned = new Map(fresh.owned.map(o => [o.buildingId, o]));
  return { ...fresh, password: s.password, e };
}
function snapshot(s) {
  return { token: s.token, saveVersion: s.saveVersion, state: s.e.state, replayVersion: REPLAY_VERSION, inputs: pendingInputs(s.e) };
}
async function action(s, path, action, extra = {}, expected = 200) {
  const count = pendingInputs(s.e).length;
  const d = await post(path, { ...snapshot(s), ...extra, action }, expected);
  if (expected === 200 && d.state) {
    s.e.state = d.state; s.state = d.state; s.saveVersion = d.saveVersion; acknowledgeInputs(s.e, count);
  }
  return d;
}
(async () => {
  try {
    await post("join", {}, 401);
    await post("auth/register", { name: "GuestFixture", password: "" }, 400);
    await post("crews", { token: "not-a-real-device-token", action: "list" }, 401);
    await post("street", { token: "not-a-real-device-token", action: "list" }, 401);
    const a0 = await account(), b0 = await account(), c0 = await account();
    let a = await fixture(a0), b = await fixture(b0), c = await fixture(c0);
    await pool.query("update players set password_hash=null where id=$1", [c.id]);
    const reclaim = await post("join", { token: c.token });
    assert.equal(reclaim.hasPassword, false);
    await post("sync", snapshot(c), 401);
    await post("profile", { token: c.token, look: {} }, 403);
    await post("profile", { token: c.token, password: c.password });
    const secured = await post("auth/login", { name: c.name, password: c.password });
    assert.equal(secured.state.cash, 3000);
    assert.equal(secured.id, c.id);
    console.log("PASS: accounts required; a passwordless character is secured without deleting its save");

    const suffix = randomBytes(3).toString("hex");
    const create = { name: `Test Crew ${suffix}`, tag: suffix.slice(0, 5).toUpperCase(), color: "#facc15", emblem: "Crown", motto: "Test only", joinPolicy: "invite" };
    const made = await action(a, "crews", "create", create);
    const crew = made.crews.find(x => x.leaderId === a.id); crewIds.push(crew.id);
    assert.equal(a.e.state.cash, 2750);
    await action(c, "crews", "join", { crewId: crew.id }, 403);
    await action(a, "crews", "invite", { targetId: b.id });
    const directory = await post("crews", { token: b.token, action: "list" });
    assert(directory.invitations.some(i => i.crewId === crew.id));
    await action(b, "crews", "accept", { crewId: crew.id });
    assert.equal(b.e.state.crewTag, crew.tag);
    await action(b, "crews", "role", { targetId: a.id, role: "enforcer" }, 403);
    await action(b, "crews", "perk", { perkId: "respect" }, 403);
    await action(a, "crews", "role", { targetId: b.id, role: "enforcer" });
    await action(a, "crews", "role", { targetId: b.id, role: "recruit" });
    await action(a, "crews", "deposit", { amount: 1000 });
    const stale = snapshot(b);
    await action(a, "crews", "perk", { perkId: "respect" });
    assert(a.e.state.crewPerks.includes("respect"));
    await post("sync", stale, 409);
    b = await open(b);
    assert(b.e.state.crewPerks.includes("respect"));
    assert.equal(b.e.state.cash, 3000);
    const before = a.e.state.cash;
    const snap = snapshot(a);
    const results = await Promise.all([0, 1].map(() => fetch(`${base}/api/crews`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...snap, action: "deposit", amount: 100 }) })));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    a = await open(a);
    assert.equal(a.e.state.cash, before - 100);
    await post("crews", { ...snapshot(a), action: "deposit", amount: 1.5 }, 400);
    await post("crews", { ...snapshot(a), state: { ...a.e.state, cash: 1e9 }, action: "deposit", amount: 10 }, 422);
    const list = await post("crews", { token: a.token, action: "list" });
    assert.equal(list.crews.find(x => x.id === crew.id).treasury, 650);
    await action(a, "crews", "kick", { targetId: b.id });
    b = await open(b);
    assert.equal(b.e.state.crewId, null);
    await action(a, "crews", "disband");
    assert.equal(a.e.state.crewId, null);
    console.log("PASS: real invitations, membership, roles, treasury, perk effects and concurrent-spending protection");

    a = await fixture(a0); b = await fixture(b0, {}, 52, 32);
    const handoff = await action(a, "street", "handoff", { targetId: b.id });
    assert.equal(a.e.state.cash, 3075);
    assert(handoff.message.includes("handoff"));
    await action(a, "street", "handoff", { targetId: b.id }, 400);
    a = await fixture(a0); b = await fixture(b0, {}, 52, 32);
    const victimSnapshot = snapshot(b);
    a.e.attack();
    await action(a, "street", "hit", { targetId: b.id });
    const injured = await post("join", { token: b.token });
    assert.equal(injured.state.health, 89);
    await post("sync", victimSnapshot, 409);
    await action(a, "street", "hit", { targetId: b.id }, 400);
    assert.equal((await post("join", { token: b.token })).state.health, 89);
    console.log("PASS: real handoff cooldowns, replay-proven hits, duplicate-hit rejection and safe victim save conflicts");

    a = await fixture(a0, {}, 32, 32, true); b = await fixture(b0, {}, 92, 32, true);
    const invited = await action(a, "street", "raceInvite", { targetId: b.id });
    const race = invited.races.find(r => r.players[0] === a.id && r.status === "invited");
    assert(race);
    await action(c, "street", "raceAccept", { raceId: race.id }, 404);
    await action(a, "street", "raceAccept", { raceId: race.id }, 400);
    await action(b, "street", "raceAccept", { raceId: race.id });
    await action(a, "street", "raceFinish", { raceId: race.id }, 400);
    a = await fixture(a0, {}, race.goal.x, race.goal.y, true);
    await action(a, "street", "raceFinish", { raceId: race.id });
    assert.equal(a.e.state.cash, 3350);
    await action(a, "street", "raceFinish", { raceId: race.id }, 400);
    assert.equal((await post("join", { token: a.token })).state.cash, 3350);
    const resultsList = await post("street", { token: b.token, action: "list" });
    assert(resultsList.races.some(r => r.id === race.id && r.status === "won" && r.winner === a.id));
    console.log("PASS: consent-based shared races, verified finishes and one-time rewards survive reconnect");
  } finally {
    if (crewIds.length) await pool.query("delete from street_crews where id=any($1::text[])", [crewIds]);
    if (ids.length) {
      await pool.query("delete from properties where owner_id=any($1::int[])", [ids]);
      await pool.query("delete from players where id=any($1::int[])", [ids]);
    }
    await pool.end();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
