// Opt-in integration load test. No HTTP server, production URL, or live accounts.
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { setTimeout: sleep } = require("node:timers/promises");
const { Pool } = require("pg");
const { configuration, temporarySchema, distribution } = require("./save-load-support.cjs");

async function main() {
  // These checks happen before opening a connection or importing any app module.
  const config = configuration(process.env, process.argv.slice(2));
  const name = `save_load_${randomBytes(12).toString("hex")}`;
  const schema = temporarySchema(name);
  const options = {
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5000, query_timeout: 8000,
    statement_timeout: 5000, lock_timeout: 3000,
  };
  const admin = new Pool({ ...options, max: 2, application_name: `${name}_observer` });
  const routes = new Pool({ ...options, max: 10, application_name: name,
    // No public fallback: a missing test table fails rather than touching live data.
    options: `-c search_path=${name}` });
  const report = { config, mode: "direct real route handlers + PostgreSQL; no HTTP/network",
    poolMax: 10, passed: false, cleanup: false, latency: {}, statuses: {},
    load: { latency: {}, statuses: {}, scheduleLag: {} },
    lockWaits: { samplingIntervalMs: 25, samples: 0, waitingSamples: 0,
      maxWaitingConnections: 0, observedWaitEpisodeMs: [], probeObserved: false } };
  const latency = new Map(), loadLatency = new Map(), scheduleLag = [], waiting = new Map();
  let created = false, monitoring = false, monitor, blocker, deadline;
  let stopped = false, probeWaiting = false, monitorError, loadPhase = false;
  const stop = () => { stopped = true; };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  function check() { assert.ok(!stopped, "Load test interrupted or exceeded its time budget"); }
  async function drain(operations) {
    const results = await Promise.allSettled(operations);
    const failed = results.find(r => r.status === "rejected");
    if (failed) throw failed.reason;
    return results.map(r => r.value);
  }
  try {
    deadline = setTimeout(stop, (config.seconds + 90) * 1000);
    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    for (const table of ["players", "properties", "friendships"]) {
      await admin.query(`CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`);
      // LIKE copies serial defaults; replace them BEFORE inserting anything.
      // Thus public sequences, tables and rows are never mutated.
      await admin.query(`ALTER TABLE ${schema}.${table} ALTER COLUMN id DROP DEFAULT`);
      await admin.query(`ALTER TABLE ${schema}.${table} ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY`);
    }
    assert.equal((await routes.query("SELECT current_schema() AS schema")).rows[0].schema, name);
    // Use the application's actual DB module and pool injection seam, not a DB mock.
    global.__arenaNextJsPostgresqlPool = routes;
    const ts = require("typescript");
    const Module = require("node:module");
    const resolve = Module._resolveFilename;
    Module._resolveFilename = function (request, ...rest) {
      if (request.startsWith("@/")) request = path.resolve(__dirname, "../../api-server/src/legacy", request.slice(2));
      return resolve.call(this, request, ...rest);
    };
    require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
      fs.readFileSync(filename, "utf8"), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      } }).outputText, filename);
    assert.equal(require("../../api-server/src/legacy/db/index.ts").pool, routes);
    const handlers = {
      sync: require("../../api-server/src/legacy/api/sync/route.ts").POST,
      property: require("../../api-server/src/legacy/api/property/route.ts").POST,
      join: require("../../api-server/src/legacy/api/join/route.ts").POST,
    };
    const { Engine } = require("../src/lib/game/engine.ts");
    const { getWorld } = require("../src/lib/game/world.ts");
    const { currentSeason } = require("../src/lib/season.ts");
    const { defaultState, LAB_COST, LAB_CAP, LAB_INTERVAL_MS } = require("../src/lib/game/types.ts");
    const { pendingInputs, exportSimulation, canonical } = require("../src/lib/game/simulation.ts");
    const world = getWorld(), season = currentSeason();
    const callbacks = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
    const engine = s => {
      const e = new Engine(s.id, structuredClone(s.state), s.x, s.y, callbacks, s.simulation);
      e.owned = new Map(s.owned.map(o => [o.buildingId, o]));
      return e;
    };
    const body = (s, e) => ({ token: s.token, saveVersion: s.saveVersion, replayVersion: s.simulation.replayVersion,
      state: structuredClone(e.state), inputs: pendingInputs(e),
      x: e.x, y: e.y, angle: e.angle, inCar: !!e.car });
    async function request(route, payload) {
      check();
      const started = performance.now();
      const response = await handlers[route](new Request(`http://save-load.invalid/api/${route}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      }));
      const data = await response.json();
      const key = `${route}:${response.status}`;
      if (!latency.has(key)) latency.set(key, []);
      latency.get(key).push(performance.now() - started);
      report.statuses[key] = (report.statuses[key] ?? 0) + 1;
      if (loadPhase) {
        if (!loadLatency.has(key)) loadLatency.set(key, []);
        loadLatency.get(key).push(performance.now() - started);
        report.load.statuses[key] = (report.load.statuses[key] ?? 0) + 1;
      }
      assert.ok(response.status === 200 || response.status === 409,
        `${route} unexpected HTTP ${response.status}: ${data.code ?? data.error}`);
      return { status: response.status, data };
    }
    const load = async s => {
      const r = await request("join", { token: s.token });
      assert.equal(r.status, 200);
      assert.equal(r.data.wiped, false, "Season changed during run; rerun in the new season");
      return r.data;
    };
    async function verify(s, expected, version) {
      const loaded = await load(s);
      assert.equal(loaded.saveVersion, version, "Committed revision was lost or duplicated");
      assert.equal(canonical(loaded.state), canonical(expected), "Committed progress changed on reload");
      // Check actual durable storage, not just the read endpoint's projection.
      const row = (await routes.query("SELECT state FROM players WHERE id=$1", [s.id])).rows[0].state;
      assert.equal(row._saveVersion, version);
      for (const key of Object.keys(expected))
        assert.equal(canonical(row[key]), canonical(expected[key]), `DB lost ${key}`);
      return loaded;
    }
    const people = [];
    const rounds = Math.ceil(config.seconds * 1000 / config.interval);
    for (let i = 0; i < config.players; i++) {
      check();
      const token = randomBytes(32).toString("hex");
      const initial = { ...defaultState(), cash: 900000 + i * 100,
        inventory: { copper: rounds + 10, phone: 1 },
        garage: [{ id: `sentinel-${i}`, buildingId: world.home.id, model: "sedan",
          color: "#abcdef", hp: 50 }] };
      const row = (await routes.query(`INSERT INTO players(name,token,season,state,x,y)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`, [
        `Load${i}`, token, season, initial, world.home.doorX, world.home.doorY + 24,
      ])).rows[0];
      let s = await load({ token });
      // Privileged fixture seeds a stopped active car. Its subsequent garage
      // deposit MUST pass ordinary input replay and commit during the load.
      const e = engine(s), car = e.cars[0];
      assert.ok(car);
      Object.assign(car, { x: e.x, y: e.y, speed: 0, fireAt: 0, mode: "player" });
      e.car = car;
      await routes.query("UPDATE players SET state=$1,in_car=true WHERE id=$2", [
        { ...initial, _saveVersion: 0, _simulation: exportSimulation(e) }, row.id,
      ]);
      s = await load(s);
      people.push({ s, initial, spent: 0, collected: 0, transfers: 0 });
    }
    monitoring = true;
    monitor = (async () => {
      while (monitoring) {
        const now = performance.now();
        const rows = (await admin.query(`SELECT pid, wait_event_type FROM pg_stat_activity
          WHERE datname=current_database() AND application_name=$1`, [name])).rows;
        const pids = new Set(rows.filter(r => r.wait_event_type === "Lock").map(r => r.pid));
        const m = report.lockWaits;
        m.samples++;
        m.waitingSamples += pids.size;
        m.maxWaitingConnections = Math.max(m.maxWaitingConnections, pids.size);
        if (pids.size) probeWaiting = true;
        for (const pid of pids) if (!waiting.has(pid)) waiting.set(pid, now);
        for (const [pid, start] of waiting) if (!pids.has(pid)) {
          m.observedWaitEpisodeMs.push(now - start);
          waiting.delete(pid);
        }
        await sleep(25);
      }
    })().catch(error => { monitorError = error; stopped = true; });
    // Calibration proves monitoring really sees row-lock contention. Release as
    // soon as observed (or after 2s), rather than assuming a fixed sleep suffices.
    blocker = await routes.connect();
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM players WHERE id=$1 FOR UPDATE", [people[0].s.id]);
    const probe = request("sync", body(people[0].s, engine(people[0].s)));
    // Attach a rejection handler immediately, including on calibration failure.
    const settledProbe = probe.then(value => ({ value }), error => ({ error }));
    const probeStart = performance.now();
    while (!probeWaiting && performance.now() - probeStart < 2000) await sleep(25);
    await blocker.query("ROLLBACK");
    blocker.release();
    blocker = null;
    const outcome = await settledProbe;
    if (outcome.error) throw outcome.error;
    assert.equal(outcome.value.status, 200);
    report.lockWaits.probeObserved = probeWaiting;
    assert.ok(probeWaiting, "PostgreSQL lock waits were not observable");
    people[0].s = await verify(people[0].s, people[0].s.state, people[0].s.saveVersion + 1);

    // Different players contend for one deed: exactly one purchase/deduction.
    const buildings = world.buildings.filter(b => b.purchasable);
    assert.ok(buildings.length > config.players);
    const contenders = people.slice(0, 2);
    const purchases = await drain(contenders.map(p =>
      request("property", { ...body(p.s, engine(p.s)), action: "buy", buildingId: buildings[0].id })));
    assert.deepEqual(purchases.map(r => r.status).sort(), [200, 409]);
    for (let i = 0; i < contenders.length; i++) {
      const p = contenders[i], r = purchases[i];
      const expected = structuredClone(p.s.state);
      if (r.status === 200) { p.spent += buildings[0].price; expected.cash -= buildings[0].price; }
      p.s = await verify(p.s, expected, p.s.saveVersion + (r.status === 200 ? 1 : 0));
    }
    assert.equal((await routes.query("SELECT count(*)::int AS n FROM properties")).rows[0].n, 1);
    // Each player also exercises their own buy + lab transactions.
    await drain(people.map(async (p, i) => {
      p.building = buildings[i + 1];
      for (const action of ["buy", "lab"]) {
        const before = p.s;
        const r = await request("property", { ...body(before, engine(before)),
          action, buildingId: p.building.id });
        assert.equal(r.status, 200);
        const cost = action === "buy" ? p.building.price : LAB_COST;
        assert.equal(r.data.cost, cost);
        p.spent += cost;
        p.s = await verify(before, { ...before.state, cash: before.state.cash - cost }, before.saveVersion + 1);
      }
      // Only our isolated lab rows are aged; enough to test real product credit.
      await routes.query("UPDATE properties SET lab_collected_at=$1 WHERE owner_id=$2 AND lab=true",
        [new Date(Date.now() - LAB_INTERVAL_MS * (LAB_CAP + 1)), p.s.id]);
    }));
    const started = performance.now();
    loadPhase = true;
    const runPlayer = async (p, index) => {
      for (let round = 0; round < rounds; round++) {
        const due = started + round * config.interval + index * config.interval / config.players;
        if (due > performance.now()) await sleep(due - performance.now());
        check();
        scheduleLag.push(Math.max(0, performance.now() - due));
        const before = p.s, e = engine(before);
        e.moveCash(true, 1);
        e.storeItem("copper", 1);
        if (round === 0) {
          e.storeVehicle(world.home.id);
          assert.equal(e.state.garage.length, 2, "Garage fixture did not produce a real deposit");
        }
        // Include a normal 60fps idle gameplay journal, not just empty saves.
        // First tick has no elapsed interval to replay.
        if (round > 0) {
          const frames = Math.round(config.interval * 60 / 1000);
          for (let frame = 0; frame < frames; frame++) e.update(config.interval / frames / 1000);
        }
        const payload = body(before, e);
        const expected = structuredClone(e.state);
        // Every fifth tick races a save with a lab collection at the SAME version.
        const action = round % 10 === 0 ? "collect" : "collectAll";
        const operations = [request("sync", payload)];
        if (round % 5 === 0) operations.push(request("property", {
          ...payload, action, buildingId: p.building.id,
        }));
        const results = await drain(operations);
        const winners = results.filter(r => r.status === 200);
        assert.equal(winners.length, 1, "A revision must commit exactly once");
        for (const r of results.filter(r => r.status === 409)) assert.equal(r.data.code, "SAVE_CONFLICT");
        const winner = winners[0];
        assert.equal(winner.data.saveVersion, before.saveVersion + 1);
        if (results[1]?.status === 200) {
          assert.equal(winner.data.cost, 0);
          expected.product += winner.data.amount;
          p.collected += winner.data.amount;
        }
        // Ensure every run actually credits product, even if sync wins all races.
        p.s = await verify(before, expected, before.saveVersion + 1);
        if (round % 5 === 0) {
          const r = await request("property", { ...body(p.s, engine(p.s)),
            action, buildingId: p.building.id });
          assert.equal(r.status, 200);
          expected.product += r.data.amount;
          p.collected += r.data.amount;
          p.s = await verify(p.s, expected, p.s.saveVersion + 1);
        }
        if (round % 3 === 0) {
          const stale = await drain(["sync", "property"].map(route =>
            request(route, { ...payload, action: "collectAll" })));
          for (const r of stale) {
            assert.equal(r.status, 409);
            assert.equal(r.data.code, "SAVE_CONFLICT");
          }
          p.s = await verify(p.s, expected, p.s.saveVersion);
        }
        p.transfers++;
      }
    };
    // Always drain every worker before cleanup, even when an assertion fails.
    const workers = await Promise.allSettled(people.map(runPlayer));
    const failed = workers.find(r => r.status === "rejected");
    if (failed) throw failed.reason;
    const remaining = started + config.seconds * 1000 - performance.now();
    if (remaining > 0) await sleep(remaining);
    check();
    loadPhase = false;
    report.elapsedLoadMs = performance.now() - started;
    for (const p of people) {
      p.s = await verify(p.s, p.s.state, p.s.saveVersion);
      const state = p.s.state;
      assert.equal(state.cash + state.storage.cash, p.initial.cash - p.spent);
      assert.equal(state.storage.cash, p.transfers);
      assert.equal(state.inventory.copper + state.storage.items.copper, p.initial.inventory.copper);
      assert.equal(state.storage.items.copper, p.transfers);
      assert.equal(state.inventory.phone, 1);
      assert.equal(state.garage.length, 2);
      assert.deepEqual(state.garage[0], p.initial.garage[0]);
      assert.ok(p.collected >= LAB_CAP, "No product collection was exercised");
      assert.equal(state.product, p.initial.product + p.collected);
    }
    assert.equal((await routes.query("SELECT count(*)::int AS n FROM players")).rows[0].n, config.players);
    assert.equal((await routes.query("SELECT count(*)::int AS n FROM properties")).rows[0].n, config.players + 1);
    report.passed = true;
  } finally {
    clearTimeout(deadline);
    monitoring = false;
    if (blocker) { await blocker.query("ROLLBACK"); blocker.release(); }
    // The monitor may fail independently (e.g. missing stats permissions).
    // Still finish schema cleanup before reporting that failure.
    if (monitor) await monitor;
    await routes.end();
    try {
      if (created) {
        // Never discover/drop schemas by prefix or delete players by name.
        await admin.query(`DROP SCHEMA ${temporarySchema(name)} CASCADE`);
        assert.equal((await admin.query("SELECT 1 FROM pg_namespace WHERE nspname=$1", [name])).rowCount, 0);
        report.cleanup = true;
      }
    } finally {
      await admin.end();
      process.removeListener("SIGINT", stop);
      process.removeListener("SIGTERM", stop);
      for (const [key, values] of latency) report.latency[key] = distribution(values);
      for (const [key, values] of loadLatency) report.load.latency[key] = distribution(values);
      report.load.scheduleLag = distribution(scheduleLag);
      report.lockWaits.episodes = distribution(report.lockWaits.observedWaitEpisodeMs);
      delete report.lockWaits.observedWaitEpisodeMs;
      if (monitorError) report.passed = false;
      fs.mkdirSync("generated-artifacts/save-load", { recursive: true });
      fs.writeFileSync(`generated-artifacts/save-load/${name}.json`, JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report, null, 2));
    }
    if (monitorError) throw monitorError;
  }
}

main().catch(error => {
  // Avoid leaking connection strings or fixture session tokens in diagnostics.
  console.error(`Save load test FAILED: ${error.code ?? error.name}: ${error.message.replace(
    /postgres(?:ql)?:\/\/\S+/gi, "[redacted database URL]")}`);
  process.exitCode = 1;
});
