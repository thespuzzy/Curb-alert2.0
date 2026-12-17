const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
const { PlayerSaves } = require("../src/lib/game/player-saves.ts");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");

test("save feedback rejects HTTP/invalid responses, deduplicates failures, and tracks acknowledged progress", async () => {
  const originalFetch = global.fetch;
  const statuses = [];
  const engine = { state: { cash: 100 }, x: 10, y: 20, angle: 0, car: null };
  const saves = new PlayerSaves(engine, "token", 0, () => {}, s => statuses.push(s));
  try {
    assert.equal(saves.hasUnsavedChanges, true);
    global.fetch = async () => new Response("<html>Unavailable</html>", { status: 503 });
    await assert.rejects(saves.sync(), /503/);
    await assert.rejects(saves.sync(), /503/);
    assert.deepEqual(statuses, ["error"]);
    assert.equal(saves.hasUnsavedChanges, true);
    global.fetch = async () => { throw new TypeError("Failed to fetch"); };
    await assert.rejects(saves.sync(), /fetch/);
    assert.deepEqual(statuses, ["error"]);
    global.fetch = async () => new Response(JSON.stringify({ saveVersion: 1 }));
    await saves.sync();
    assert.deepEqual(statuses, ["error", "saved"]);
    assert.equal(saves.hasUnsavedChanges, false);
    engine.state.cash++;
    assert.equal(saves.hasUnsavedChanges, true);
    await saves.sync();
    assert.equal(saves.hasUnsavedChanges, false);
    global.fetch = async () => new Response("{}");
    await assert.rejects(saves.sync(), /revision/);
    global.fetch = async () => new Response("expired", { status: 401 });
    await assert.rejects(saves.sync(), /unauthorized/);
    assert.equal(saves.status, "unauthorized");
    assert.equal(saves.hasUnsavedChanges, true);
  } finally { global.fetch = originalFetch; }
});

test("client serializes sync/property requests, captures latest state, coalesces syncs and never retries conflicts", async () => {
  const originalFetch = global.fetch;
  const requests = [];
  let release, conflicted = 0;
  const engine = { state: { cash: 100, product: 1 }, x: 10, y: 20, angle: 0, car: null, paused: false };
  global.fetch = async (path, options) => {
    const body = JSON.parse(options.body);
    requests.push({ path, body });
    if (requests.length === 1) await new Promise(resolve => { release = resolve; });
    return new Response(JSON.stringify({ saveVersion: body.saveVersion + 1, cost: 30, amount: 2 }));
  };
  try {
    const saves = new PlayerSaves(engine, "test-token", 4, () => { conflicted++; });
    const first = saves.sync();
    assert.equal(saves.sync(), first, "overlapping interaction/timer saves are coalesced");
    await new Promise(resolve => setImmediate(resolve));
    const property = saves.property("buy", 20);
    engine.state.cash += 10;
    assert.equal(requests.length, 1, "property waits for sync");
    release();
    await Promise.all([first, property]);
    assert.equal(requests[1].body.saveVersion, 5);
    assert.deepEqual(requests[0].body.replayVersion, REPLAY_VERSION);
    assert.deepEqual(requests[1].body.replayVersion, REPLAY_VERSION);
    assert.equal(requests[1].body.state.cash, 110, "snapshot captured after queue wait");
    assert.equal(engine.state.cash, 80);
    assert.equal(engine.state.product, 3);
    await saves.sync();
    assert.equal(requests[2].body.saveVersion, 6);
    assert.equal(requests[2].body.state.cash, 80, "next save includes property debit");
    global.fetch = async () => {
      requests.push({});
      return new Response(JSON.stringify({ code: "SAVE_CONFLICT", error: "reload", saveVersion: 10 }), { status: 409 });
    };
    await assert.rejects(saves.sync(), /reload/);
    assert.equal(conflicted, 1);
    assert.equal(engine.paused, true);
    await assert.rejects(saves.property("collectAll"), /Reload/);
    await assert.rejects(saves.sync(), /Reload/);
    assert.equal(requests.length, 4, "conflicted local state never retries under latest revision");
    saves.flush();
    assert.equal(requests.length, 4);
  } finally { global.fetch = originalFetch; }
});

test("engine setup replay shares its in-flight revision and unload never races an unknown result", async () => {
  const originalFetch = global.fetch;
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(global, "navigator");
  const beacons = [];
  let release;
  Object.defineProperty(global, "navigator", {
    configurable: true, value: { sendBeacon(path, blob) { beacons.push({ path, blob }); return true; } },
  });
  global.fetch = async () => {
    await new Promise(resolve => { release = resolve; });
    return new Response(JSON.stringify({ saveVersion: 3 }));
  };
  try {
    const first = { state: { cash: 40 }, x: 1, y: 2, angle: 0, car: null };
    const saves = new PlayerSaves(first, "token", 2, () => {});
    const inFlight = saves.sync();
    await new Promise(resolve => setImmediate(resolve));
    const replay = { ...first, state: { cash: 55 } };
    saves.attach(replay);
    assert.equal(saves.sync(), inFlight);
    saves.flush();
    assert.equal(beacons.length, 0, "pending request owns the current revision");
    release();
    await inFlight;
    saves.flush();
    saves.flush();
    assert.equal(beacons.length, 1, "one best-effort unload, not a duplicate write");
    const body = JSON.parse(await beacons[0].blob.text());
    assert.equal(body.saveVersion, 3);
    assert.deepEqual(body.replayVersion, REPLAY_VERSION);
    assert.equal(body.state.cash, 55);
    assert.equal(saves.blocked, true, "unacknowledged beacon requires session reload on restore");
  } finally {
    global.fetch = originalFetch;
    if (navigatorDescriptor) Object.defineProperty(global, "navigator", navigatorDescriptor);
    else delete global.navigator;
  }
});

for (const code of ["CLIENT_REFRESH_REQUIRED", "SAVE_RUNTIME_INCOMPATIBLE"]) {
  test(`${code} freezes sync/property queues and beacons without acknowledging a new revision`, async () => {
    const originalFetch = global.fetch;
    let requests = 0, reason;
    const engine = { state: { cash: 100, product: 2 }, x: 10, y: 20, angle: 0, car: null, paused: false };
    const saves = new PlayerSaves(engine, "token", 7, message => { reason = message; });
    global.fetch = async () => {
      requests++;
      return new Response(JSON.stringify({ code, error: "Refresh game", saveVersion: 999, cost: 50, amount: 100 }), { status: 409 });
    };
    try {
      const saving = saves.property("collectAll");
      const queued = saves.sync();
      await assert.rejects(saving, /Refresh game/);
      await assert.rejects(queued, /Reload/);
      assert.equal(requests, 1);
      assert.equal(reason, "Refresh game");
      assert.equal(saves.status, "conflict");
      assert.equal(saves.blocked, true);
      assert.equal(engine.paused, true);
      assert.deepEqual(engine.state, { cash: 100, product: 2 });
      saves.flush(); // must return before accessing navigator
      await assert.rejects(saves.sync(), /Reload/);
      assert.equal(requests, 1);
    } finally { global.fetch = originalFetch; }
  });
}
