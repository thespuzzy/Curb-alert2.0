const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), ts = require("typescript");
require.extensions[".ts"] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState, sanitizeState } = require("../src/lib/game/types.ts");
const { getWorld, trashBinKey } = require("../src/lib/game/world.ts");
const { sanitizeTrashProgress, mergeTrashProgress, MAX_TRASH_COOLDOWNS } = require("../src/lib/game/trash-cooldowns.ts");
const world = getWorld(), bin = world.homeDumpster, key = trashBinKey(bin);
const callbacks = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
const engine = (state = defaultState(), id = 1) =>
  new Engine(id, state, world.spawn.x, world.spawn.y, callbacks);
const search = (e, b = bin) => { e.target = { type: "trash", bin: b }; e.interact(); };
const roundtrip = state => sanitizeState(JSON.parse(JSON.stringify(state)));

test("legacy saves retain gameplay progress and gain empty independent cooldown records", () => {
  const old = defaultState();
  delete old.trashClock; delete old.trashCooldowns;
  old.cash = 123; old.inventory = { copper: 5 }; old.stats.trash = 9;
  const restored = roundtrip(old);
  assert.equal(restored.cash, 123);
  assert.deepEqual(restored.inventory, { copper: 5 });
  assert.equal(restored.stats.trash, 9);
  assert.equal(restored.trashClock, 0);
  assert.deepEqual(restored.trashCooldowns, {});
  assert.notEqual(restored.trashCooldowns, defaultState().trashCooldowns);
});

test("reload and reconnect preserve remaining active time, even after wall-clock time passes", () => {
  const e = engine();
  search(e);
  e.state.trashClock += 140;
  const saved = roundtrip(e.state), now = Date.now;
  try {
    Date.now = () => now() + 86400000;
    const reloaded = engine(roundtrip(saved));
    assert.equal(reloaded.time, 0);
    assert.equal(reloaded.trashCooldownRemaining(bin), 460);
    const before = JSON.stringify(reloaded.state);
    search(reloaded, { ...bin, id: bin.id + 9999 });
    assert.equal(JSON.stringify(reloaded.state), before, "blocked searches award no loot, XP or mission progress");
    reloaded.state.trashClock += 459;
    const reconnected = engine(roundtrip(reloaded.state));
    assert.equal(reconnected.trashCooldownRemaining(bin), 1);
    search(reconnected);
    assert.equal(reconnected.state.stats.trash, 1);
    reconnected.state.trashClock += 1;
    search(reconnected);
    assert.equal(reconnected.state.stats.trash, 2);
    assert.equal(reconnected.trashCooldownRemaining(bin), 600);
  } finally { Date.now = now; }
});

test("only unpaused active updates consume cooldown time; expiry records are pruned", () => {
  const e = engine();
  search(e);
  e.paused = true;
  e.update(1000);
  assert.equal(e.state.trashClock, 0);
  e.paused = false;
  e.update(-1000);
  e.update(NaN);
  assert.equal(e.state.trashClock, 0, "invalid frame deltas must never rewind or corrupt saved time");
  e.update(1000);
  assert.equal(e.state.trashClock, .05, "large frame deltas retain the existing active-game cap");
  e.state.trashClock = 600;
  e.update(.05);
  assert.deepEqual(e.state.trashCooldowns, {});
});

test("cooldowns are player-specific and other bins remain searchable", () => {
  const a = engine(), b = engine(defaultState(), 2);
  search(a);
  assert.equal(b.trashCooldownRemaining(bin), 0);
  search(b);
  assert.equal(b.state.stats.trash, 1);
  search(a, world.trash.find(other => other !== bin));
  assert.equal(a.state.stats.trash, 2);
  assert.equal(Object.keys(a.state.trashCooldowns).length, 2);
});

test("both bin prompts count down active time, round up and become searchable at exact expiry", () => {
  for (const kind of ["can", "dumpster"]) {
    const b = world.trash.find(b => b.kind === kind);
    const e = engine();
    e.target = { type: "trash", bin: b };
    const available = kind === "can" ? "Dig Trash" : "Dumpster Dive";
    assert.equal(e.actionLabel(), available);
    search(e, b);
    assert.equal(e.actionLabel(), "Refills in 10:00");
    const expiry = e.state.trashCooldowns[trashBinKey(b)];
    for (const [remaining, expected] of [
      [599.99, "10:00"], [61, "1:01"], [60, "1:00"], [59.01, "1:00"],
      [59, "0:59"], [1, "0:01"], [0.001, "0:01"],
    ]) {
      e.state.trashClock = expiry - remaining;
      assert.equal(e.actionLabel(), `Refills in ${expected}`);
      const before = JSON.stringify(e.state);
      e.interact();
      assert.equal(JSON.stringify(e.state), before);
      assert.equal(e.floats.at(-1).text, `Refills in ${expected}`);
      e.paused = true;
      e.update(1);
      assert.equal(e.actionLabel(), `Refills in ${expected}`, "paused time does not consume the countdown");
      e.paused = false;
    }
    for (const elapsed of [expiry, expiry + 1]) {
      e.state.trashClock = elapsed;
      assert.equal(e.actionLabel(), available);
    }
    e.state.trashClock = expiry;
    e.interact();
    assert.equal(e.state.stats.trash, 2);
    assert.equal(e.actionLabel(), "Refills in 10:00");
  }
});

test("location keys are unique and ignore array identity while distinguishing kind and position", () => {
  assert.equal(new Set(world.trash.map(trashBinKey)).size, world.trash.length);
  assert.equal(key, trashBinKey({ ...bin, id: -123 }));
  assert.notEqual(key, trashBinKey({ ...bin, x: bin.x + 1 }));
  assert.notEqual(key, trashBinKey({ ...bin, kind: "can" }));
});

test("sanitation bounds records, rejects invalid keys/values and prunes expired locations", () => {
  for (const trashClock of [NaN, Infinity, -5, "100", null]) {
    assert.equal(sanitizeTrashProgress({ trashClock }).trashClock, 0);
  }
  for (const expiry of [NaN, Infinity, -1, 99, 100, "500", null, {}]) {
    assert.deepEqual(sanitizeTrashProgress({ trashClock: 100, trashCooldowns: { [key]: expiry } }).trashCooldowns, {});
  }
  for (const trashCooldowns of [null, [], "bad", 42]) {
    assert.deepEqual(sanitizeTrashProgress({ trashCooldowns }).trashCooldowns, {});
  }
  const raw = Object.fromEntries(Array.from({ length: 10000 }, (_, i) => [`can:${i}:0`, 1e10]));
  for (const b of world.trash) raw[trashBinKey(b)] = 1e10;
  raw.__proto__ = 1e10;
  const result = sanitizeTrashProgress({ trashClock: 100, trashCooldowns: raw });
  assert(Object.keys(result.trashCooldowns).length <= MAX_TRASH_COOLDOWNS);
  assert.equal(Object.keys(result.trashCooldowns).length, world.trash.length);
  assert.equal(result.trashCooldowns[key], 700);
  assert.equal(result.trashCooldowns["can:0:0"], undefined);
});

test("stale saves, missing fields and reordered sync responses cannot reset searched bins", () => {
  const fresh = { trashClock: 200, trashCooldowns: { [key]: 700 } };
  const old = { trashClock: 100, trashCooldowns: {} };
  assert.deepEqual(mergeTrashProgress(fresh, old), fresh);
  assert.deepEqual(mergeTrashProgress(old, fresh), fresh);
  assert.deepEqual(mergeTrashProgress(fresh, {}), fresh);
  const e = engine(roundtrip({ ...defaultState(), ...fresh }));
  e.applyTrashSync(old);
  assert.equal(e.trashCooldownRemaining(bin), 500);
  const expired = mergeTrashProgress(fresh, { trashClock: 701, trashCooldowns: {} });
  assert.deepEqual(expired, { trashClock: 701, trashCooldowns: {} });
  assert.deepEqual(mergeTrashProgress(expired, fresh), expired);
});
