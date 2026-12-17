const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./game-fixtures.cjs");
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState } = require("../src/lib/game/types.ts");
const { getWorld } = require("../src/lib/game/world.ts");
const { simulationOf, exportSimulation, pendingInputs, replayInputs } = require("../src/lib/game/simulation.ts");
const { REPLAY_VERSION, RUNTIME_VERSION, requireReplayVersion } = require("../src/lib/game/replay-version.ts");
const callbacks = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
const world = getWorld();
const player = () => ({
  id: 42, state: { ...defaultState(), cash: 10000, inventory: { phone: 2 }, _saveVersion: 17 },
  lastSeen: new Date(1700000000000),
});
const engine = (p, simulation = simulationOf(p)) =>
  new Engine(p.id, structuredClone(p.state), world.spawn.x, world.spawn.y, callbacks, simulation);
const json = v => JSON.parse(JSON.stringify(v));
function legacy(s) {
  const copy = json(s);
  delete copy.replayVersion;
  delete copy.runtimeVersion;
  return copy;
}
const incompatible = error => error.code === "SAVE_RUNTIME_INCOMPATIBLE";

test("pre-runtime saves bootstrap deterministically without changing economic state or revision", () => {
  const p = player(), before = structuredClone(p);
  const a = engine(p), b = engine(p);
  assert.deepEqual(exportSimulation(a), exportSimulation(b));
  assert.deepEqual(p, before);
  assert.equal(p.state._saveVersion, 17);
  assert.deepEqual(simulationOf(p).replayVersion, REPLAY_VERSION);
});

test("unversioned runtime migration retains active vehicles, heists, random stream and bookkeeping exactly", () => {
  const p = player(), e = engine(p);
  e.car = e.cars[0];
  e.car.stolen = true;
  e.curbTaken.add("curb");
  e.breakCd.set(world.home.id, 250);
  e.heist = {
    building: world.home, scene: "home", title: "Test interior", startedAt: p.lastSeen.getTime(),
    timeLimit: 100, alarm: false,
    loot: [{ id: 1, key: "cash", qty: 50, x: 10, y: 20, taken: true },
      { id: 2, key: "phone", qty: 1, x: 20, y: 20, taken: false }],
  };
  const original = json(exportSimulation(e));
  original.credit = 5;
  original.lootAt = p.lastSeen.getTime() + 1000;
  p.state._simulation = legacy(original);
  const before = structuredClone(p);
  const migrated = simulationOf(p);
  assert.deepEqual(json(migrated), original);
  assert.deepEqual(p, before, "reading a save must not write migration metadata or revision");
  for (const rules of [1, 2]) {
    const tagged = { ...original, runtimeVersion: 1, replayVersion: { protocol: 1, rules } };
    const historical = { ...p, state: { ...p.state, _simulation: tagged } };
    assert.deepEqual(json(simulationOf(historical)), original,
      "known historical rules must retain active heist, vehicle, random stream and credits");
    assert.deepEqual(historical.state._simulation, tagged);
  }
  const resumed = engine(p, migrated);
  assert.equal(resumed.car, resumed.cars.find(c => c.id === e.car.id));
  assert.equal(resumed.car.stolen, true);
  assert.equal(resumed.paused, true);
  assert.deepEqual(resumed.heist, e.heist);
  assert.deepEqual(json(exportSimulation(resumed)), original);
  // Next random outcomes must match an engine resumed from the current format.
  const current = engine(p, original);
  const now = Date.now;
  Date.now = () => original.at + 2000;
  try {
    current.endHeist(false);
    resumed.endHeist(false);
    current.update(0.05);
    resumed.update(0.05);
  } finally { Date.now = now; }
  assert.deepEqual(json(exportSimulation(resumed)), json(exportSimulation(current)));
  assert.deepEqual(resumed.state, current.state);
});

test("unversioned hotwire migration restores the server vehicle reference", () => {
  const p = player(), e = engine(p);
  e.hotwire = { car: e.cars[0], t: 0.25, need: 4, sx: e.x, sy: e.y, tool: "Test tool", item: "crowbar" };
  p.state._simulation = legacy(exportSimulation(e));
  const resumed = engine(p);
  assert.equal(resumed.hotwire.car, resumed.cars[0]);
  assert.equal(resumed.hotwire.t, 0.25);
});

test("known runtime can be replayed and saved again after migration without resetting RNG", () => {
  const p = player(), initial = engine(p);
  p.state._simulation = legacy(exportSimulation(initial));
  const local = engine(p), server = engine(p);
  local.update(0.05);
  const verified = replayInputs(server, pendingInputs(local), Date.now(), p.lastSeen.getTime());
  assert.equal(verified.runtimeVersion, RUNTIME_VERSION);
  assert.deepEqual(verified.replayVersion, REPLAY_VERSION);
  assert.deepEqual(json(verified.runtime), json(exportSimulation(local).runtime));
  assert.equal(verified.seed, exportSimulation(local).seed);
  assert.deepEqual(server.state, local.state);
});

test("unknown/partial versions and incomplete old runtimes fail closed and leave assets untouched", () => {
  const p = player(), s = json(exportSimulation(engine(p)));
  const cases = [
    { ...s, runtimeVersion: 999 }, { ...s, runtimeVersion: 0 },
    { ...s, replayVersion: { protocol: 1, rules: 999 } },
    { ...s, replayVersion: { protocol: 999, rules: 1 } },
    { ...legacy(s), runtimeVersion: 1 }, { ...legacy(s), replayVersion: REPLAY_VERSION },
    { ...legacy(s), runtime: {} }, { ...s, seed: -1 }, { ...s, seed: null },
    { ...s, runtime: { ...s.runtime, cars: null } },
    { ...s, runtime: { ...s.runtime, carId: -12345 } },
    { ...s, runtime: { ...s.runtime, heist: {} } },
    null,
  ];
  for (const raw of cases) {
    p.state._simulation = raw;
    const before = structuredClone(p);
    assert.throws(() => simulationOf(p), incompatible);
    assert.deepEqual(p, before);
  }
});

test("old clients and old session payloads require refresh, never reinterpret old inputs", () => {
  for (const v of [undefined, null, 1, {}, { protocol: 0, rules: 1 }, { protocol: 1, rules: 0 }]) {
    assert.throws(() => requireReplayVersion(v), e => e.code === "CLIENT_REFRESH_REQUIRED");
  }
  const p = player(), s = simulationOf(p);
  assert.throws(() => engine(p, legacy(s)), e => e.code === "CLIENT_REFRESH_REQUIRED");
  assert.throws(() => engine(p, { ...s, replayVersion: { protocol: 1, rules: 999 } }),
    e => e.code === "CLIENT_REFRESH_REQUIRED");
});
