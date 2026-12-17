const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./game-fixtures.cjs");
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState, sanitizeState, capacityOf } = require("../src/lib/game/types.ts");
const { SKILL_IDS, skillLevel, skillThreshold, skillBonus, TRAINING } = require("../src/lib/game/skills.ts");
const { simulationOf, exportSimulation, pendingInputs, replayInputs } = require("../src/lib/game/simulation.ts");
const { REPLAY_VERSION, RUNTIME_VERSION } = require("../src/lib/game/replay-version.ts");
const { theftTool } = require("../src/lib/game/vehicle-tools.ts");
const cb = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
const make = () => new Engine(123, defaultState(), 100, 100, cb);
const max = e => { for (const id of SKILL_IDS) e.state.skills[id] = 10000; };
const clean = e => { e.updateNpcs = () => {}; e.updateCars = () => {}; e.refreshCurbs = () => {}; e.updateWanted = () => {}; };

test("zero defaults, quadratic thresholds, sanitized lifetime XP and capped linear bonuses", () => {
  const state = defaultState();
  assert.deepEqual(Object.values(state.skills), [0, 0, 0, 0, 0, 0]);
  assert.notEqual(state.skills, defaultState().skills);
  assert.equal(skillLevel(99), 0); assert.equal(skillLevel(100), 1);
  assert.equal(skillLevel(399), 1); assert.equal(skillLevel(400), 2);
  assert.equal(skillThreshold(10), 10000); assert.equal(skillLevel(1e10), 10);
  assert.equal(skillBonus({ ...state.skills, fitness: 2500 }, "fitness"), 0.025);
  assert.deepEqual(sanitizeState({ skills: { fitness: -4, driving: Infinity, stealth: 1e8 } }).skills,
    { ...state.skills, stealth: 10000 });
  const e = make(); max(e);
  e.trainSkill("fitness", 50); assert.equal(e.state.skills.fitness, 10000);
  for (const upgrades of [[], ["duffel"], ["duffel", "cart"]]) {
    assert.equal(capacityOf({ upgrades, skills: e.state.skills }), capacityOf({ upgrades }) * 1.1);
  }
});

test("completed trash searches and eligible curb pickups train once; full/used piles and cooldowns do not", () => {
  const e = make(), bin = e.world.trash[0];
  e.target = { type: "trash", bin }; e.interact();
  assert.equal(e.state.skills.scavenging, TRAINING.trash);
  e.target = { type: "trash", bin }; e.interact();
  assert.equal(e.state.skills.scavenging, TRAINING.trash);
  const curb = { id: "test", x: e.x, y: e.y, charity: false, items: ["cans"] };
  e.target = { type: "curb", curb }; e.interact();
  assert.equal(e.state.skills.scavenging, TRAINING.trash + TRAINING.curb);
  e.target = { type: "curb", curb }; e.interact();
  assert.equal(e.state.skills.scavenging, TRAINING.trash + TRAINING.curb);
  e.state.inventory = { fridge: 100 };
  e.target = { type: "curb", curb: { ...curb, id: "heavy" } }; e.interact();
  assert.equal(e.state.skills.scavenging, TRAINING.trash + TRAINING.curb);
});

test("fitness counts actual on-foot distance, not idle, wall pushing, paused time or respawns", () => {
  const e = make(); clean(e); e.state.tweak = 50;
  e.update(0.05); assert.equal(e.state.skills.fitness, 0);
  e.input.x = 1; const x = e.x; e.update(0.05);
  assert.equal(e.state.skills.fitness, (e.x - x) * TRAINING.fitness);
  const before = e.state.skills.fitness; e.paused = true; e.update(0.05);
  assert.equal(e.state.skills.fitness, before);
  e.paused = false;
  // Wrapping around the city edge credits only the real step, never the jump.
  e.x = 14; e.input.x = -1; e.update(0.05);
  assert(e.x > 1000, "player wrapped to the far side");
  assert(e.state.skills.fitness - before <= 14 * TRAINING.fitness + 1e-12, "only the step up to the edge counts");
  const trained = structuredClone(e.state.skills);
  e.die("test"); e.bust(); assert.deepEqual(e.state.skills, trained);
  const a = make(), b = make(); clean(a); clean(b); max(b);
  a.state.tweak = b.state.tweak = 50; a.input.x = b.input.x = 1;
  a.update(0.05); b.update(0.05);
  assert(Math.abs((b.x - 100) / (a.x - 100) - 1.05) < 1e-10);
});

test("driving trains controlled motor travel only; handling improves while top speed and bicycle stay unchanged", () => {
  const a = make(), b = make(); max(b);
  for (const e of [a, b]) {
    const c = e.newCar("beater", 100, 100, 0, "player");
    e.car = c; e.cars = [c]; c.speed = 80;
    e.drivePlayer(0.05, 0, 1, 1);
  }
  assert(a.state.skills.driving > 0);
  assert(Math.abs(b.car.angle / a.car.angle - 1.05) < 1e-10);
  assert.equal(a.car.speed, b.car.speed, "steering does not change speed/acceleration");
  const prior = a.state.skills.driving;
  a.drivePlayer(0.05, 0, 0, 0); assert.equal(a.state.skills.driving, prior);
  a.car.model = "bicycle"; a.drivePlayer(0.05, 1, 0, 1);
  assert.equal(a.state.skills.driving, prior); assert.equal(a.state.skills.fitness, 0);
});

test("only completed tool-assisted theft trains; max skills preserve key/jiggler/screwdriver speed and safety ordering", () => {
  const e = make(), durations = [];
  max(e); e.state.skills.hotwiring = 0;
  for (const inventory of [{ screwdriver: 1 }, { jiggler: 1 }, { keys_beater: 1 }]) {
    const car = e.newCar("beater", e.x, e.y, 0, "parked");
    e.car = null; e.cars = [car]; e.state.inventory = inventory;
    e.stealCar(car); durations.push(e.hotwire.need);
    e.updateHotwire(e.hotwire.need);
  }
  assert.equal(e.state.skills.hotwiring, 3 * TRAINING.hotwire);
  assert(durations[0] > durations[1] && durations[1] > durations[2]);
  assert.equal(theftTool({ keys_beater: 1 }, "beater").alarmMultiplier, 0);
  e.car = null; e.state.inventory = { screwdriver: 1 };
  const c = e.newCar("beater", e.x, e.y, 0, "parked"); e.cars = [c];
  e.stealCar(c); const normal = e.hotwire.need;
  e.state.skills.hotwiring = 10000; e.stealCar(c);
  assert(Math.abs(e.hotwire.need / normal - 0.9) < 1e-10);
  e.state.skills.hotwiring = 0; e.x += 50; e.updateHotwire(100);
  assert.equal(e.state.skills.hotwiring, 0);
  e.hotwire = null; e.car = null; e.state.inventory = {};
  e.stealCar(c); assert.equal(e.hotwire, null);
  const bike = e.newCar("bicycle", e.x, e.y, 0, "parked");
  e.cars = [bike]; e.stealCar(bike);
  assert.equal(e.state.skills.hotwiring, 0);
});

test("lock-opening success trains once; interruptions/failures do not, security and upgrades still matter", () => {
  const e = make(), b = e.world.buildings.find(b => b.kind === "house");
  e.x = b.doorX; e.y = b.doorY; e.witnessed = () => false;
  assert.equal(e.beginBreakIn(e.world.home), "That's Casper's. You live here.");
  e.beginBreakIn(b); const normal = e.breaking.need;
  e.x += 30; e.updateBreaking(100); assert.equal(e.state.skills.lockpicking, 0);
  e.x = b.doorX; max(e); e.beginBreakIn(b);
  assert(Math.abs(e.breaking.need / normal - 0.9) < 1e-10);
  e.owned.set(b.id, { ownerId: 999, security: 3 });
  e.beginBreakIn(b); assert.equal(e.breaking.need, normal * 4 * 0.9);
  e.state.upgrades.push("crowbar"); e.beginBreakIn(b);
  assert.equal(e.breaking.need, normal * 0.6 * 4 * 0.9);
  e.state.skills.lockpicking = 0;
  e.updateBreaking(e.breaking.need);
  assert.equal(e.state.skills.lockpicking, 0, "time alone no longer opens a lock");
  e.breaking.pins = e.breaking.required; e.updateBreaking(0);
  assert.equal(e.state.skills.lockpicking, TRAINING.breakin);
  e.updateBreaking(100); assert.equal(e.state.skills.lockpicking, TRAINING.breakin);
  e.endHeist(false); assert.equal(e.state.skills.lockpicking, TRAINING.breakin);
  assert(e.beginBreakIn(b), "cleaned-out lock cannot retrain immediately");
});

test("stealth needs observed pursuit, awards once at zero stars, never on death/arrest; decay bonus preserves sight eligibility", () => {
  const e = make(); e.cars = []; e.npcs = [];
  e.state.stars = 2; e.chaseMax = 2;
  e.updateWanted(10); e.updateWanted(10);
  assert.equal(e.state.skills.stealth, 0, "unobserved crime is not an escape");
  e.state.stars = 2; e.policeCanSee = () => true; e.updateWanted(20);
  assert.equal(e.state.stars, 2); assert.equal(e.pursuitSeen, true);
  e.policeCanSee = () => false; e.updateWanted(10);
  assert.equal(e.state.skills.stealth, 0, "not until all stars are gone");
  e.updateWanted(10); assert.equal(e.state.skills.stealth, TRAINING.escape);
  e.updateWanted(10); assert.equal(e.state.skills.stealth, TRAINING.escape);
  e.state.stars = 1; e.pursuitSeen = true; e.bust(); e.updateWanted(10);
  assert.equal(e.state.skills.stealth, TRAINING.escape);
  e.state.stars = 1; e.pursuitSeen = true; e.die("test"); e.updateWanted(10);
  assert.equal(e.state.skills.stealth, TRAINING.escape);
  e.state.skills.stealth = 10000; e.state.stars = 1;
  e.policeCanSee = () => true; e.updateWanted(8.2); assert.equal(e.state.stars, 1);
  e.policeCanSee = () => false; e.updateWanted(8.2); assert.equal(e.state.stars, 0);
});

test("shared replay reproduces movement XP exactly and rejects arbitrary training commands", () => {
  const p = { id: 123, state: defaultState(), lastSeen: new Date() };
  p.state.skills.fitness = 99.99; // train through a level and apply its new speed
  const s = simulationOf(p);
  const client = new Engine(p.id, structuredClone(p.state), 100, 100, cb, s);
  const server = new Engine(p.id, structuredClone(p.state), 100, 100, cb, s);
  client.input.x = 1; for (let i = 0; i < 10; i++) client.update(0.05);
  replayInputs(server, pendingInputs(client), Date.now(), p.lastSeen.getTime());
  assert.deepEqual(server.state, client.state);
  assert(server.state.skills.fitness > 0);
  assert.equal(skillLevel(server.state.skills.fitness), 1);
  assert.throws(() => replayInputs(server, [{ method: "trainSkill", args: ["fitness", 10000], at: Date.now() }], Date.now(), Date.now()));
});

test("level-up feedback is brief, fires at thresholds once and announces MAX", () => {
  const messages = [];
  const e = new Engine(123, defaultState(), 100, 100, { ...cb, toast: message => messages.push(message) });
  e.trainSkill("fitness", 99); assert.deepEqual(messages, []);
  e.trainSkill("fitness", 1); e.trainSkill("fitness", 1);
  assert.deepEqual(messages, ["Fitness reached level 1"]);
  e.trainSkill("fitness", 10000);
  e.trainSkill("fitness", 10000);
  assert.equal(messages.length, 2); assert.match(messages[1], /MAX/);
});

test("previous rules migrate active runtime without inventing pursuit history or lifetime XP", () => {
  const e = make();
  const p = { id: 123, state: defaultState(), lastSeen: new Date() };
  const current = new Engine(p.id, p.state, e.x, e.y, cb, simulationOf(p));
  current.car = current.cars[0]; current.car.stolen = true;
  const sim = exportSimulation(current);
  const historical = structuredClone(sim); historical.runtimeVersion = 1;
  historical.replayVersion = { protocol: 2, rules: 3 }; delete historical.runtime.pursuitSeen;
  p.state._simulation = historical; delete p.state.skills;
  const migrated = simulationOf(p);
  assert.deepEqual(migrated, { ...historical, runtimeVersion: RUNTIME_VERSION, replayVersion: REPLAY_VERSION,
    runtime: { ...historical.runtime, pursuitSeen: false } });
  const resumed = new Engine(p.id, sanitizeState(p.state), e.x, e.y, cb, migrated);
  assert.equal(resumed.car.id, current.car.id);
  assert.deepEqual(resumed.state.skills, defaultState().skills);
  assert.deepEqual(p.state._simulation, historical);
  for (const invalid of [null, false, 0, [], "broken"]) {
    assert.throws(() => simulationOf({ ...p, state: { ...p.state, _simulation: { ...historical, runtime: invalid } } }),
      error => error.code === "SAVE_RUNTIME_INCOMPATIBLE");
  }
});
