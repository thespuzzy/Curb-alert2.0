const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), ts = require("typescript"), crypto = require("node:crypto");
require.extensions[".ts"] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState } = require("../src/lib/game/types.ts");
const { getWorld, trashBinKey } = require("../src/lib/game/world.ts");
const { TRASH_COOLDOWN, SMALL_CAN_SCALE, TRASH_KEY_CHANCE, PICKPOCKET_KEY_CHANCE } = require("../src/lib/game/balance.ts");
const { joystickInput, sanitizeControls, movementStickAxis } = require("../src/lib/game/controls.ts");
const world = getWorld();
function engine() {
  return new Engine(1, defaultState(), world.home.doorX, world.home.doorY + 25,
    { toast() {}, modal() {}, died() {}, busted() {}, heist() {} });
}
test("bins are sparse with contiguous IDs and building identities stay unchanged", () => {
  assert.equal(crypto.createHash("sha256").update(JSON.stringify(world.buildings)).digest("hex"),
    "685b97c0744838ac9075bbf2b1f80d21688fb174972761265e3b2d0df4888bac");
  assert(world.trash.filter(b => b.kind === "can").length < 500);
  assert(world.trash.filter(b => b.kind === "dumpster").length < 120);
  assert(world.trash.includes(world.homeDumpster));
  world.trash.forEach((bin, id) => assert.equal(bin.id, id));
  assert.equal(SMALL_CAN_SCALE, .5);
});
test("walking is free in both orientations and vehicle input is steering-only", () => {
  assert.equal(movementStickAxis(false),"free");
  assert.equal(movementStickAxis(true),"horizontal");
  assert.deepEqual(joystickInput(25,0,100,movementStickAxis(false)),{x:.5,y:0});
  assert.deepEqual(joystickInput(25,100,100,movementStickAxis(true)),{x:.5,y:0});
  assert.deepEqual(joystickInput(0,100,100,movementStickAxis(true)),{x:0,y:0});
});

test("joystick sensitivity affects response, preserves direction and caps input", () => {
  assert.deepEqual(sanitizeControls({ movement: NaN, driving: 900 }), { movement: 100, driving: 200, camera: 50 });
  assert.deepEqual(sanitizeControls(null), { movement: 100, driving: 100, camera: 50 });
  assert.deepEqual(sanitizeControls({ movement: 0, driving: 10, camera: 10 }), { movement: 10, driving: 10, camera: 10 });
  assert.deepEqual(joystickInput(50, 0, 10), { x: .1, y: 0 });
  assert.deepEqual(joystickInput(25, 0, 50), { x: .25, y: 0 });
  assert.deepEqual(joystickInput(25, 0, 100), { x: .5, y: 0 });
  assert.deepEqual(joystickInput(25, 0, 200), { x: 1, y: 0 });
  assert.deepEqual(joystickInput(0, 0, 100), { x: 0, y: 0 });
  const diagonal = joystickInput(100, -100, 200);
  assert(Math.abs(Math.hypot(diagonal.x, diagonal.y) - 1) < 1e-12);
  assert.equal(diagonal.x, -diagonal.y);
});
test("trash remains picked clean for ten active-game minutes", () => {
  const e = engine(), start = e.time;
  e.target = { type: "trash", bin: world.homeDumpster };
  e.interact();
  assert.equal(e.state.trashCooldowns[trashBinKey(world.homeDumpster)], start + 600);
  assert.equal(TRASH_COOLDOWN, 600);
  assert.equal(e.state.stats.trash, 1);
  e.state.trashClock = start + 599; e.interact();
  assert.equal(e.state.stats.trash, 1);
  e.state.trashClock = start + 600; e.interact();
  assert.equal(e.state.stats.trash, 2);
});
test("keys use a separate 1-in-1000 trash gate, not the common item pool", () => {
  const e = engine(), random = Math.random;
  e.float = () => {};
  let keys = 0;
  try {
    for (let i = 0; i < 1000; i++) {
      let first = true;
      Math.random = () => { if (first) { first = false; return i / 1000; } return .5; };
      e.state.inventory = {};
      e.trashLoot();
      keys += Object.keys(e.state.inventory).filter(k => k.startsWith("keys_")).length;
    }
    assert.equal(keys, 1);
    assert.equal(TRASH_KEY_CHANCE, .001);
    assert.equal(PICKPOCKET_KEY_CHANCE, .002);
  } finally { Math.random = random; }
});
test("ordinary pickpockets do not hand out keys; rare matching keys still work", () => {
  const e = engine(), random = Math.random;
  const car = e.newCar("sedan", e.x, e.y, 0, "parked"); e.cars = [car];
  const npc = { id: 1, kind: "walker", x: e.x, y: e.y, robbed: false };
  try {
    Math.random = () => .1; e.pickpocket(npc);
    assert.equal(e.state.inventory.keys_sedan, undefined);
    Math.random = () => .001; e.pickpocket(npc);
    assert.equal(e.state.inventory.keys_sedan, 1);
  } finally { Math.random = random; }
});
