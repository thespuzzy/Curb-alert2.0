const { test } = require("node:test");
const assert = require("node:assert/strict");
const { configuration, temporarySchema, distribution } = require("./save-load-support.cjs");
const env = { NODE_ENV: "development", SAVE_LOAD_CONFIRM: "isolated-development-only",
  REPLIT_DEV_DOMAIN: "workspace.invalid", DATABASE_URL: "not-used-by-unit-tests" };

test("load test requires explicit development-only opt-in before connecting", () => {
  assert.equal(configuration(env, []).players, 8);
  for (const change of [
    { NODE_ENV: "production" }, { NODE_ENV: undefined }, { SAVE_LOAD_CONFIRM: undefined },
    { REPLIT_DEV_DOMAIN: undefined }, { DATABASE_URL: undefined },
    { REPLIT_DEPLOYMENT: "1" },
  ]) assert.throws(() => configuration({ ...env, ...change }, []));
  assert.equal(configuration({ ...env, REPLIT_ENVIRONMENT: "production" }, []).players, 8);
});

test("player count, duration and request cadence are bounded; no remote target argument", () => {
  assert.deepEqual(configuration(env, ["--players=60", "--seconds=120", "--interval=5000"]),
    { players: 60, seconds: 120, interval: 5000 });
  for (const arg of ["--players=1", "--players=61", "--seconds=121", "--seconds=0",
    "--interval=999", "--interval=5001", "--seconds=NaN", "--players=2.5",
    "--url=https://production.invalid", "--schema=public"]) {
    assert.throws(() => configuration(env, [arg]));
  }
});

test("cleanup accepts only a fresh run's generated schema identifier", () => {
  assert.equal(temporarySchema(`save_load_${"a".repeat(24)}`), `"save_load_${"a".repeat(24)}"`);
  for (const name of ["public", "save_load_old", 'save_load_";DROP SCHEMA public;--'])
    assert.throws(() => temporarySchema(name));
});

test("latency percentiles have defined empty and small-sample behavior", () => {
  assert.deepEqual(distribution([]), { count: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 });
  assert.deepEqual(distribution([3, 1, 2]), { count: 3, p50Ms: 2, p95Ms: 3, p99Ms: 3, maxMs: 3 });
});
