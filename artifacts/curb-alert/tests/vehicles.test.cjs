const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState, sanitizeState, ITEMS } = require("../src/lib/game/types.ts");
const { CAR_MODELS } = require("../src/lib/game/vehicles.ts");
const { theftTool } = require("../src/lib/game/vehicle-tools.ts");
const { getWorld } = require("../src/lib/game/world.ts");
const world = getWorld();
function engine() {
  return new Engine(1, defaultState(), world.home.doorX, world.home.doorY + 25, {
    toast() {}, modal() {}, died() {}, busted() {}, heist() {},
  });
}
function car(e, model = "sedan") {
  const c = e.newCar(model, e.x + 20, e.y, 0, "parked");
  e.cars.push(c);
  return c;
}
test("existing saves remain compatible and garage data is validated", () => {
  assert.deepEqual(sanitizeState({}).garage, []);
  const s = defaultState();
  s.garage = [
    { id: "good", buildingId: world.home.id, model: "sedan", color: "#abcdef", hp: 9999 },
    { id: "bad", buildingId: 0, model: "__proto__", color: "#000000", hp: 10 },
    { id: "bad2", buildingId: 0, model: "sedan", color: "invalid", hp: 10 },
  ];
  assert.deepEqual(sanitizeState(s).garage, [{ ...s.garage[0], hp: CAR_MODELS.sedan.hp }]);
});
test("found tools gate parked cars; matching keys are fastest and safest", () => {
  for (const model of Object.keys(CAR_MODELS).filter(m => m !== "bicycle")) {
    assert.equal(theftTool({}, model), null);
    const slow = theftTool({ screwdriver: 1 }, model);
    const fast = theftTool({ screwdriver: 1, jiggler: 1 }, model);
    const keys = theftTool({ screwdriver: 1, jiggler: 1, [`keys_${model}`]: 1 }, model);
    assert(keys.duration < fast.duration && fast.duration < slow.duration);
    assert(keys.alarmMultiplier < fast.alarmMultiplier && fast.alarmMultiplier < slow.alarmMultiplier);
    assert(ITEMS[`keys_${model}`]);
  }
  assert.equal(theftTool({ keys_sports: 1 }, "sedan"), null);
  const e = engine(), c = car(e);
  e.stealCar(c);
  assert.equal(e.hotwire, null);
  assert.equal(e.car, null);
  e.state.inventory.screwdriver = 1;
  e.stealCar(c);
  assert.equal(e.hotwire.item, "screwdriver");
  e.x += 20;
  e.updateHotwire(0.1);
  assert.equal(e.hotwire, null, "moving cancels theft");
  e.state.inventory = { keys_sedan: 1 };
  e.stealCar(c);
  e.updateHotwire(1);
  assert.equal(e.car, c);
});
test("tools can be found in actual trash loot", () => {
  const e = engine(), random = Math.random;
  try {
    // Pick the screwdriver and jiggler entries in the real loot pool.
    for (const key of ["screwdriver", "jiggler"]) {
      let calls = 0;
      const pool = ["cans", "cans", "copper", "copper", "phone", "bikeparts", "shoes", "toaster", "speaker", "xbox", "screwdriver", "screwdriver", "jiggler"];
      Math.random = () => calls++ === 0 ? 0.99 : (pool.indexOf(key) + 0.1) / pool.length;
      e.trashLoot();
      assert.equal(e.state.inventory[key], 1, `${key} is findable`);
    }
  } finally { Math.random = random; }
});
test("bicycles spawn, can be stolen and ridden without tools, and do not explode", () => {
  const e = engine();
  assert(e.cars.some(c => c.model === "bicycle"));
  const bike = car(e, "bicycle");
  e.stealCar(bike);
  assert.equal(e.car, bike);
  assert.equal(e.state.vehicleModel, "bicycle");
  e.exitCar();
  assert.equal(e.state.vehicleModel, null);
  e.damageCar(bike, 100);
  assert.equal(bike.mode, "wreck");
  assert.equal(bike.fireAt, 0);
  assert(!e.fx.some(f => f.kind === "boom"));
});
test("garages store and retrieve vehicles with condition and color, no duplicates", () => {
  const e = engine(), c = car(e);
  c.hp = 42;
  c.color = "#123456";
  e.enterCar(c);
  assert.match(e.storeVehicle(world.home.id), /stored/);
  assert.equal(e.car, null);
  assert(!e.cars.includes(c));
  const saved = sanitizeState(JSON.parse(JSON.stringify(e.state)));
  assert.equal(saved.garage[0].hp, 42);
  e.state = saved;
  const id = saved.garage[0].id;
  assert.match(e.retrieveVehicle(id), /retrieved/);
  assert.equal(e.state.garage.length, 0);
  const retrieved = e.cars.find(v => v.color === "#123456");
  assert(retrieved && retrieved.stolen && retrieved.hp === 42 && retrieved.mode === "abandoned");
  assert.match(e.retrieveVehicle(id), /no longer own/);
});
test("garage respects ownership, proximity, speed, wanted stars, and capacity", () => {
  const e = engine(), c = car(e);
  e.enterCar(c);
  e.state.stars = 1;
  assert.match(e.storeVehicle(world.home.id), /cops/);
  e.state.stars = 0;
  c.speed = 100;
  assert.match(e.storeVehicle(world.home.id), /Stop/);
  c.speed = 0;
  const b = world.buildings.find(b => b.id !== world.home.id);
  assert.match(e.storeVehicle(b.id), /property you own/);
  e.state.garage = Array.from({ length: 4 }, (_, i) => ({ id: `${i}`, buildingId: world.home.id, model: "sedan", color: "#123456", hp: 50 }));
  assert.match(e.storeVehicle(world.home.id), /full/);
  e.state.garage = [];
  e.owned.set(b.id, { buildingId: b.id, ownerId: e.myId });
  e.x = b.doorX; e.y = b.doorY + 25;
  c.x = e.x; c.y = e.y;
  assert.match(e.storeVehicle(b.id), /stored/);
  e.x += 1000;
  assert.match(e.retrieveVehicle(e.state.garage[0].id), /Visit/);
});
