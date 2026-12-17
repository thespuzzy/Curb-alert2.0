const assert = require("node:assert/strict");

function configuration(env, args) {
  assert.equal(env.NODE_ENV, "development", "Set NODE_ENV=development explicitly");
  assert.equal(env.SAVE_LOAD_CONFIRM, "isolated-development-only",
    "Set SAVE_LOAD_CONFIRM=isolated-development-only after reading docs/save-load.md");
  assert.ok(env.REPLIT_DEV_DOMAIN, "Run only inside the Replit development workspace");
  // Replit documents DEPLOYMENT=1 and absence of DEV_DOMAIN as deployment
  // indicators. REPLIT_ENVIRONMENT can be "production" in an editor workspace.
  assert.ok(!env.REPLIT_DEPLOYMENT,
    "Load tests are forbidden in production/deployment environments");
  assert.ok(env.DATABASE_URL, "The workspace development DATABASE_URL is required");
  const values = { players: 8, seconds: 30, interval: 1000 };
  const bounds = { players: [2, 60], seconds: [5, 120], interval: [1000, 5000] };
  for (const arg of args) {
    const match = /^--(players|seconds|interval)=(\d+)$/.exec(arg);
    assert.ok(match, "Use only --players=N --seconds=N --interval=N");
    const [, key, raw] = match;
    const value = Number(raw), [min, max] = bounds[key];
    assert.ok(Number.isSafeInteger(value) && value >= min && value <= max,
      `${key} must be an integer in ${min}..${max}`);
    values[key] = value;
  }
  return values;
}

function temporarySchema(name) {
  assert.match(name, /^save_load_[a-f0-9]{24}$/);
  return `"${name}"`;
}

function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = p => sorted.length ? sorted[Math.ceil(sorted.length * p) - 1] : 0;
  return { count: sorted.length, p50Ms: percentile(.5), p95Ms: percentile(.95),
    p99Ms: percentile(.99), maxMs: sorted.at(-1) ?? 0 };
}

module.exports = { configuration, temporarySchema, distribution };
