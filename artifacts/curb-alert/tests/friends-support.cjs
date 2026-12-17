const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { Pool } = require("pg");
if (process.env.REPLIT_DEPLOYMENT === "1" || !process.env.REPLIT_DEV_DOMAIN) {
  throw new Error("Friend fixtures require the development workspace.");
}
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const users = [];
async function api(method, path, body, status = 200) {
  const r = await fetch(`${base}/api/${path}`, { method,
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const data = await r.json();
  assert.equal(r.status, status, `${method} ${path.split("?")[0]}: ${data.error ?? ""}`);
  return data;
}
const list = u => api("GET", `friends?token=${encodeURIComponent(u.token)}`);
const send = (a, b, status = 200) => api("POST", "friends", { token: a.token, name: b.name }, status);
const action = (u, action, extra = {}, status = 200) => api("PATCH", "friends", { token: u.token, action, ...extra }, status);
function privatePending(data, direction, peer) {
  assert.deepEqual(data.friends, [], "unaccepted peers are not friends");
  assert.equal(data[direction].length, 1);
  assert.deepEqual(Object.keys(data[direction][0]).sort(), ["id", "name", "playerId"],
    "pending response must not include location, district, online status or lastSeen");
  assert.equal(data[direction][0].playerId, peer.id);
}
async function createUsers(count = 3) {
  for (let i = 0; i < count; i++) {
    const password = randomBytes(16).toString("hex");
    const u = await api("POST", "auth/register", { name: `Pal${randomBytes(5).toString("hex")}`, password, look: {} });
    users.push({ ...u, password });
    await require("./complete-tutorial.cjs")(base, u);
  }
  return users;
}
async function cleanup() {
  const ids = users.map(u => u.id);
  if (ids.length) {
    await pool.query("DELETE FROM friendships WHERE player_id=ANY($1::int[]) OR friend_id=ANY($1::int[])", [ids]);
    await pool.query("DELETE FROM properties WHERE owner_id=ANY($1::int[])", [ids]);
    await pool.query("DELETE FROM players WHERE id=ANY($1::int[])", [ids]);
  }
  await pool.end();
}
module.exports = { assert, base, pool, users, api, list, send, action, privatePending, createUsers, cleanup };
