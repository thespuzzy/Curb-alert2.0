// Normal onboarding for gameplay test accounts. No production bypass exists.
const assert = require("node:assert/strict");
module.exports = async function completeTutorial(base, session) {
  for (let step = session.tutorialStep ?? 6; step < 6; step++) {
    const r = await fetch(`${base}/api/tutorial`, { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: session.token, step }) });
    assert.equal(r.status, 200, `complete test tutorial step ${step}`);
  }
  // The street training now runs in its own yard, played through in the real
  // engine. API fixtures start in the city, so mark it finished directly in the
  // test database (trusted fixture setup, like the other DB-prepared scenes).
  if ((session.state?.trainingStep ?? 6) < 6) {
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    try {
      await pool.query(`UPDATE players SET state = (state - '_simulation') || jsonb_build_object('trainingStep', 6, 'trainingProgress', 0,
        '_saveVersion', COALESCE((state->>'_saveVersion')::int, 0) + 1) WHERE id=$1`, [session.id]);
    } finally { await pool.end(); }
  }
  const joined = await fetch(`${base}/api/join`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: session.token }) });
  assert.equal(joined.status, 200);
  Object.assign(session, await joined.json());
  return session;
};
