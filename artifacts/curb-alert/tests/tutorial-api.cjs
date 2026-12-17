const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { Pool } = require("pg");
require("./game-fixtures.cjs");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let id;
async function post(path, body, expected = 200) {
  const r = await fetch(`${base}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json();
  assert.equal(r.status, expected, `${path}: ${data.error ?? ""}`);
  return data;
}
(async () => {
  let s = await post("auth/register", { name: `Guide${randomBytes(4).toString("hex")}`, password: randomBytes(16).toString("hex"), look: {} });
  id = s.id;
  assert.equal(s.tutorialStep, 0);
  const before = (await pool.query("SELECT state FROM players WHERE id=$1", [id])).rows[0].state;
  const snap = () => ({ token: s.token, state: s.state, saveVersion: s.saveVersion, inputs: [], replayVersion: REPLAY_VERSION });
  await post("tutorial", { step: 0 }, 401);
  await post("tutorial", { token: s.token, step: 6 }, 400);
  await post("tutorial", { token: s.token, step: 5 }, 409);
  await post("sync", snap(), 403);
  await post("property", { ...snap(), action: "collectAll" }, 403);
  assert.deepEqual((await pool.query("SELECT state FROM players WHERE id=$1", [id])).rows[0].state, before);
  for (let step = 0; step < 6; step++) {
    const results = await Promise.all([post("tutorial", { token: s.token, step }), post("tutorial", { token: s.token, step })]);
    assert(results.every(r => r.step === step + 1), "duplicate advance is idempotent");
    const joined = await post("join", { token: s.token });
    assert.equal(joined.tutorialStep, step + 1);
    assert.deepEqual(joined.state, s.state, "tutorial never grants or removes gameplay assets");
    assert.equal(joined.saveVersion, s.saveVersion);
    s = joined;
  }
  // Finishing the briefing alone does not unlock city properties; the street
  // training (played in its own yard) must also be complete.
  await post("property", { ...snap(), action: "collectAll" }, 403);
  await pool.query("UPDATE players SET state = state || jsonb_build_object('trainingStep', 6, '_saveVersion', COALESCE((state->>'_saveVersion')::int, 0) + 1) WHERE id=$1", [id]);
  s = await post("join", { token: s.token });
  const synced = await post("sync", snap());
  s = await post("join", { token: s.token });
  assert.equal(s.tutorialStep, 6, "gameplay save preserves completion");
  assert.equal(s.saveVersion, synced.saveVersion);
  const bought = await post("property", { ...snap(), action: "collectAll" });
  s = await post("join", { token: s.token });
  assert.equal(s.tutorialStep, 6, "property save preserves completion");
  assert.equal(s.saveVersion, bought.saveVersion);
  // Existing characters without enrollment metadata are not forced into it.
  await pool.query("UPDATE players SET state=state-'_tutorialStep' WHERE id=$1", [id]);
  s = await post("join", { token: s.token });
  assert.equal(s.tutorialStep, null);
  await post("sync", snap());
  console.log("PASS mandatory enrollment, no step skipping, duplicate requests, resume, gameplay/property gates, completion persistence and existing-character compatibility.");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (id) {
    await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
    await pool.query("DELETE FROM players WHERE id=$1", [id]);
  }
  await pool.end();
});
