const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { Pool } = require("pg");
require("./game-fixtures.cjs");
const { defaultState } = require("../src/lib/game/types.ts");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only.");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const users = [];
async function request(path, body) {
  const r = await fetch(`${base}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, ...await r.json() };
}
async function post(path, body, status = 200) {
  const d = await request(path, body);
  assert.equal(d.status, status, `${path}: ${d.error ?? ""}`);
  return d;
}
const load = u => post("join", { token: u.token });
const snapshot = u => ({ token: u.token, state: u.state, saveVersion: u.saveVersion, inputs: [], replayVersion: REPLAY_VERSION });
const trade = (u, action, extra = {}, status = 200) => post("trade", { token: u.token, saveVersion: u.saveVersion, action, ...extra }, status);
async function clearInviteTimers(u) {
  await pool.query(`UPDATE players SET state=jsonb_set(
    jsonb_set(state,'{_tradeSafety,sent}','[]'),'{_tradeSafety,declines}','{}') WHERE id=$1`, [u.id]);
}
async function privacy(u, action, extra = {}, status = 200) {
  const r = await fetch(`${base}/api/friends`, { method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: u.token, action, ...extra }) });
  const d = await r.json();
  assert.equal(r.status, status, d.error);
  return d;
}
async function fixture(u, inventory) {
  const s = await load(u);
  const { rows: [saved] } = await pool.query("SELECT state FROM players WHERE id=$1", [u.id]);
  await pool.query("UPDATE players SET state=$1,last_seen=NOW(),in_car=false WHERE id=$2", [
    { ...defaultState(), inventory, _saveVersion: s.saveVersion + 1, _tradeHistory: saved.state._tradeHistory ?? [] }, u.id,
  ]);
  Object.assign(u, await load(u));
}
async function main() {
  for (let i = 0; i < 3; i++) {
    const u = await post("auth/register", { name: `Trade${randomBytes(4).toString("hex")}`, password: randomBytes(16).toString("hex"), look: {} });
    users.push(u);
    await require("./complete-tutorial.cjs")(base, u);
  }
  const [a, b, c] = users;
  const history = async (u, extra = {}, status = 200) => {
    const { status: responseStatus, ...page } = await trade(u, "history", extra, status);
    assert.equal(responseStatus, status);
    return page;
  };
  assert.deepEqual(await history(a), { receipts: [], nextCursor: null });
  await post("trade", { token: "invalid-token", action: "history", targetId: a.id }, 401);
  let t;
  const open = async (ai = { phone: 3 }, bi = { copper: 3 }) => {
    await fixture(a, ai); await fixture(b, bi);
    t = (await trade(a, "invite", { targetId: b.id })).trade;
    assert.equal((await trade(b, "poll")).trade.id, t.id);
    t = (await trade(b, "accept", { id: t.id, revision: t.revision })).trade;
  };
  const offer = async (u, items) => { t = (await trade(u, "offer", { id: t.id, revision: t.revision, offer: items })).trade; };
  const confirm = async u => { t = (await trade(u, "confirm", { id: t.id, revision: t.revision })).trade; };

  await fixture(a, { phone: 3 }); await fixture(b, { copper: 3 });
  t = (await trade(a, "invite", { targetId: b.id })).trade;
  assert.equal((await trade(b, "poll")).trade.peerName, a.name);
  assert.equal((await trade(c, "poll")).trade, null, "nonparticipant sees no invitation");
  await trade(c, "confirm", { id: t.id, revision: t.revision }, 409);
  await trade(a, "accept", { id: t.id, revision: t.revision }, 409);
  await trade(a, "invite", { targetId: c.id }, 409);
  await post("sync", snapshot(a), 409);
  await post("property", { ...snapshot(a), action: "collectAll" }, 409);
  const before = (await load(a)).saveVersion;
  assert.equal((await trade(b, "cancel", { id: t.id })).trade.status, "cancelled");
  assert.equal((await load(a)).saveVersion, before, "decline moves no assets or revisions");

  let rejected = await trade(a, "invite", { targetId: b.id }, 429);
  assert(rejected.retryAfter > 0);
  assert.match(rejected.error, /declines/);
  assert.equal((await trade(b, "poll")).trade.status, "cancelled");
  // Age only cooldown deadlines in the fixture, retaining decline counts.
  for (let count = 2; count <= 3; count++) {
    await pool.query(`UPDATE players SET state=jsonb_set(jsonb_set(state,'{_tradeSafety,sent}','[]'),
      $1::text[], '0') WHERE id=$2`, [["_tradeSafety", "declines", String(b.id), "until"], a.id]);
    await pool.query("UPDATE players SET last_seen=NOW() WHERE id=ANY($1::int[])", [[a.id, b.id]]);
    t = (await trade(a, "invite", { targetId: b.id })).trade;
    await trade(b, "cancel", { id: t.id });
    const stored = (await pool.query("SELECT state FROM players WHERE id=$1", [a.id])).rows[0].state;
    assert.equal(stored._tradeSafety.declines[b.id].count, count);
    rejected = await trade(a, "invite", { targetId: b.id }, 429);
    assert(rejected.retryAfter > (count === 2 ? 29 * 60 : 23 * 60 * 60));
    await trade(b, "cancel", { id: t.id }); // duplicate decline must not escalate
    assert.equal((await pool.query("SELECT state FROM players WHERE id=$1", [a.id])).rows[0].state._tradeSafety.declines[b.id].count, count);
  }
  Object.assign(a, await load(a));
  await post("sync", { ...snapshot(a), state: { ...a.state, _tradeSafety: { sent: [], declines: {} } } });
  Object.assign(a, await load(a));
  await post("property", { ...snapshot(a), action: "collectAll" });
  Object.assign(a, await load(a));
  await trade(a, "invite", { targetId: b.id }, 429);
  console.log("PASS durable repeated-decline escalation and idempotent decline");

  await fixture(a, { phone: 3 }); await fixture(b, { copper: 3 });
  await privacy(b, "preferences", { allowInvites: "false" }, 400);
  await privacy(b, "preferences", { allowInvites: false });
  await trade(a, "invite", { targetId: b.id }, 403);
  await privacy(b, "preferences", { allowInvites: true });
  t = (await trade(a, "invite", { targetId: b.id })).trade;
  await privacy(b, "preferences", { allowInvites: false });
  assert.equal((await trade(a, "poll")).trade.status, "cancelled", "turning off invites releases both invitation records");
  await privacy(b, "preferences", { allowInvites: true });
  await clearInviteTimers(a);
  t = (await trade(a, "invite", { targetId: b.id })).trade;
  await privacy(b, "block", { targetId: a.id });
  assert.equal((await trade(a, "poll")).trade.status, "cancelled");
  await trade(a, "invite", { targetId: b.id }, 403);
  await trade(b, "invite", { targetId: a.id }, 403);
  await post("friends", { token: a.token, name: b.name }, 403);
  const friends = await (await fetch(`${base}/api/friends?token=${encodeURIComponent(b.token)}`)).json();
  assert(friends.blocked.some(p => p.id === a.id));
  const freshB = await load(b);
  await post("sync", { ...snapshot(freshB), state: { ...freshB.state, _tradeSafety: { blocked: [], allowInvites: true } } });
  Object.assign(b, await load(b));
  await post("property", { ...snapshot(b), action: "collectAll" });
  Object.assign(b, await load(b));
  await trade(a, "invite", { targetId: b.id }, 403);
  assert.equal((await pool.query("SELECT state FROM players WHERE id=$1", [b.id])).rows[0].state._tradeSafety.blocked.includes(a.id), true,
    "sync and property writers preserve server-owned block metadata despite forged snapshot");
  await pool.query("UPDATE players SET season='old-season' WHERE id=$1", [b.id]);
  Object.assign(b, await load(b));
  await trade(a, "invite", { targetId: b.id }, 403);
  await privacy(b, "unblock", { targetId: a.id });
  await privacy(b, "block", { name: a.name.toLowerCase() });
  await trade(a, "invite", { targetId: b.id }, 403);
  await privacy(b, "unblock", { targetId: a.id });
  console.log("PASS invite opt-out, bilateral block, blocked re-friending, forged snapshot, save/property and season persistence");

  await open();
  await privacy(b, "preferences", { allowInvites: false });
  assert.equal((await trade(a, "poll")).trade.status, "negotiating", "opt-out does not cancel already accepted trades");
  await privacy(b, "preferences", { allowInvites: true });
  const oldA = snapshot(a), oldB = snapshot(b);
  for (const bad of [{ phone: 4 }, { phone: 0 }, { phone: 1.5 }, { food_apple: 1 }, { constructor: 1 }]) {
    await trade(a, "offer", { id: t.id, revision: t.revision, offer: bad }, 400);
  }
  await offer(a, { phone: 2 }); await offer(b, { copper: 1 }); await confirm(a);
  assert.equal(t.myConfirmed, true);
  const oldRevision = t.revision;
  await offer(b, { copper: 2 });
  assert.equal(t.myConfirmed || t.peerConfirmed, false, "changed offers clear BOTH confirmations");
  await trade(a, "confirm", { id: t.id, revision: oldRevision }, 409);
  await confirm(a);
  const reconnect = await load(a);
  assert.equal((await trade(reconnect, "poll")).trade.myConfirmed, true, "reconnect retains exact confirmed revision");
  const completedAfter = Date.now();
  await confirm(b);
  const firstTradeId = t.id;
  assert.equal(t.status, "completed");
  let sa = await load(a), sb = await load(b);
  assert.deepEqual(sa.state.inventory, { phone: 1, copper: 2 });
  assert.deepEqual(sb.state.inventory, { copper: 1, phone: 2 });
  assert.equal(sa.saveVersion, oldA.saveVersion + 1);
  assert.equal(sb.saveVersion, oldB.saveVersion + 1);
  const receiptA = (await history(a)).receipts[0];
  const receiptB = (await history(b)).receipts[0];
  assert.deepEqual(receiptA.sent, { phone: 2 });
  assert.deepEqual(receiptA.received, { copper: 2 });
  assert.equal(receiptA.peerName, b.name);
  assert.equal(receiptA.peerId, b.id);
  assert(receiptA.completedAt >= completedAfter && receiptA.completedAt <= Date.now());
  assert.equal(receiptA.completedAt, receiptB.completedAt);
  assert.deepEqual(receiptB.sent, receiptA.received);
  assert.deepEqual(receiptB.received, receiptA.sent);
  await Promise.all(Array.from({ length: 3 }, () => trade(b, "confirm", { id: t.id, revision: t.revision })));
  assert.equal((await history(a)).receipts.length, 1);
  assert.equal((await history(b)).receipts.length, 1, "duplicate final confirmations cannot duplicate receipts");
  assert.deepEqual(await history(c, { targetId: a.id, playerId: b.id }), { receipts: [], nextCursor: null });
  await history(c, { before: firstTradeId }, 400);
  assert.equal((await load(b)).saveVersion, sb.saveVersion, "duplicate final confirmation is idempotent");
  await post("sync", oldA, 409); await post("sync", oldB, 409);
  await post("property", { ...oldA, action: "collectAll" }, 409);
  await post("sync", { ...snapshot(sa), state: { ...sa.state, inventory: { phone: 3 } } }, 422);
  await post("sync", snapshot(sa));
  assert.deepEqual((await load(a)).state.inventory, sa.state.inventory, "fresh replay recognizes transferred inventory");
  Object.assign(a, await load(a));
  await post("sync", { ...snapshot(a), state: { ...a.state, _tradeHistory: [{ id: "forged" }] } });
  Object.assign(a, await load(a));
  await post("property", { ...snapshot(a), action: "collectAll", state: { ...a.state, _tradeHistory: [] } });
  assert.deepEqual((await history(a)).receipts, [receiptA], "ordinary writers cannot replace or forge receipts");
  console.log("PASS invites, decline, privacy, invalid offers, changed offers, explicit confirmations, reconnect, atomic ownership and stale-save rejection");

  await open({ fridge: 1 }, { cans: 29 });
  await offer(a, { fridge: 1 });
  await trade(a, "confirm", { id: t.id, revision: t.revision }, 400);
  assert.deepEqual((await load(a)).state.inventory, { fridge: 1 });
  assert.equal((await trade(a, "poll")).trade.myConfirmed, false);
  await offer(b, { cans: 20 });
  const simultaneous = await Promise.all([
    trade(a, "confirm", { id: t.id, revision: t.revision }),
    trade(b, "confirm", { id: t.id, revision: t.revision }),
  ]);
  assert(simultaneous.some(r => r.trade.status === "completed"));
  assert.deepEqual((await load(a)).state.inventory, { cans: 20 });
  assert.deepEqual((await load(b)).state.inventory, { cans: 9, fridge: 1 });
  const twoReceipts = (await history(a)).receipts;
  assert.equal(twoReceipts.length, 2);
  assert.equal(twoReceipts[1].id, firstTradeId);
  assert.deepEqual(twoReceipts[1], receiptA, "later trades never mutate the prior receipt");
  assert.deepEqual((await history(b)).receipts[1], receiptB);
  console.log("PASS insufficient capacity, net capacity and concurrent double confirmation");

  await open();
  await offer(a, { phone: 1 }); await confirm(a);
  const { rows: [row] } = await pool.query("SELECT state FROM players WHERE id=$1", [a.id]);
  const expired = { ...row.state._trade, seen: [Date.now(), Date.now() - 31000] };
  await pool.query("UPDATE players SET state=jsonb_set(state,'{_trade}',$1::jsonb) WHERE id=ANY($2::int[])", [JSON.stringify(expired), [a.id, b.id]]);
  t = (await trade(a, "poll")).trade;
  assert.equal(t.status, "cancelled");
  assert.match(t.reason, /disconnected/);
  assert.deepEqual((await load(a)).state.inventory, { phone: 3 });
  assert.equal((await history(a)).receipts.length, 2, "cancelled or expired trades create no receipt");
  await post("sync", snapshot(await load(a)));
  assert.equal((await trade(await load(b), "poll")).trade.status, "cancelled");
  console.log("PASS disconnection expiry and reconnect without moving or duplicating items");

  await open();
  const { rows: [oldRow] } = await pool.query("SELECT state FROM players WHERE id=$1", [a.id]);
  const abandoned = { ...oldRow.state._trade, seen: [Date.now() - 31000, Date.now() - 31000] };
  await pool.query("UPDATE players SET state=jsonb_set(state,'{_trade}',$1::jsonb) WHERE id=ANY($2::int[])", [JSON.stringify(abandoned), [a.id, b.id]]);
  await fixture(c, {});
  await clearInviteTimers(a);
  const replacement = (await trade(a, "invite", { targetId: c.id })).trade;
  assert.equal((await trade(b, "poll")).trade.status, "cancelled", "old peer can reconnect even after replacement");
  assert.equal((await trade(a, "poll")).trade.id, replacement.id, "old peer cannot overwrite a replacement trade");
  await trade(a, "cancel", { id: replacement.id });
  console.log("PASS reconnect after the other player starts a replacement trade");

  for (let i = 0; i < 4; i++) {
    await fixture(a, { phone: 2 }); await fixture(b, {});
    const outcomes = await Promise.all([
      request("trade", { token: a.token, saveVersion: a.saveVersion, action: "invite", targetId: b.id }),
      request("sync", snapshot(a)),
    ]);
    assert.deepEqual(outcomes.map(r => r.status).sort(), [200, 409], "invite/save share the same row lock and revision");
    if (outcomes[0].status === 200) await trade(a, "cancel", { id: outcomes[0].trade.id });
    else {
      Object.assign(a, await load(a));
      t = (await trade(a, "invite", { targetId: b.id })).trade;
      await trade(a, "cancel", { id: t.id });
    }
    Object.assign(a, await load(a)); Object.assign(b, await load(b));
    await clearInviteTimers(a);
    t = (await trade(a, "invite", { targetId: b.id })).trade;
    const acceptance = await Promise.all([
      request("trade", { token: b.token, saveVersion: b.saveVersion, action: "accept", id: t.id, revision: t.revision }),
      request("sync", snapshot(b)),
    ]);
    assert.deepEqual(acceptance.map(r => r.status).sort(), [200, 409], "accept/save cannot overwrite each other");
    await trade(a, "cancel", { id: t.id });
  }
  console.log("PASS concurrent invite/save and accept/save races");

  await open();
  await offer(a, { phone: 1 }); await confirm(a);
  const race = await Promise.all([
    privacy(b, "block", { targetId: a.id }),
    trade(b, "confirm", { id: t.id, revision: t.revision }),
  ]);
  const result = race[1].trade.status;
  assert(["completed", "cancelled"].includes(result));
  assert.deepEqual((await load(a)).state.inventory, result === "completed" ? { phone: 2 } : { phone: 3 });
  assert.deepEqual((await load(b)).state.inventory, result === "completed" ? { copper: 3, phone: 1 } : { copper: 3 });
  await trade(a, "invite", { targetId: b.id }, 403);
  console.log("PASS block/final-confirmation race is atomic and never partially transfers");

  await fixture(a, {}); await fixture(b, {}); await fixture(c, {});
  const invitations = await Promise.all([b, c].map(u => request("trade", {
    token: a.token, saveVersion: a.saveVersion, action: "invite", targetId: u.id,
  })));
  assert.equal(invitations.filter(r => r.status === 200).length, 1);
  const winner = invitations.find(r => r.status === 200).trade;
  await trade(a, "cancel", { id: winner.id });
  await trade(a, "invite", { targetId: winner.peerId }, 429);
  await pool.query(`UPDATE players SET state=jsonb_set(state,'{_tradeSafety,sent}',$1::jsonb) WHERE id=$2`,
    [JSON.stringify(Array.from({ length: 5 }, (_, i) => Date.now() - 120_000 + i * 1000)), a.id]);
  await trade(a, "invite", { targetId: b.id }, 429);
  console.log("PASS concurrent invites, sender cooldown, and global invite budget");

  await open({ phone: 1 }, {});
  await offer(a, { phone: 1 });
  await confirm(a); await confirm(b);
  const giftId = t.id;
  assert.deepEqual((await history(a)).receipts[0].received, {});
  assert.deepEqual((await history(b)).receipts[0].sent, {});
  assert.equal((await history(a)).receipts[0].id, giftId);
  assert.equal((await history(b)).receipts[0].id, giftId);

  // Completed history remains private and available even without a current
  // peer/trade and after the normal monthly gameplay reset.
  const beforeReset = await history(a);
  await pool.query("UPDATE players SET season='old-season' WHERE id=$1", [a.id]);
  await load(a);
  assert.deepEqual(await history(a), beforeReset);
  assert.equal((await trade(a, "poll")).trade, null);
  const archived = beforeReset.receipts;
  const paging = Array.from({ length: 42 }, (_, i) => ({ ...receiptA, id: `history-page-${i}`, completedAt: receiptA.completedAt - i }));
  await pool.query("UPDATE players SET state=jsonb_set(state,'{_tradeHistory}',$1::jsonb) WHERE id=$2", [JSON.stringify(paging), a.id]);
  const first = await history(a);
  assert.equal(first.receipts.length, 20);
  assert.equal(first.nextCursor, paging[19].id);
  const second = await history(a, { before: first.nextCursor });
  assert.deepEqual(second.receipts, paging.slice(20, 40));
  const last = await history(a, { before: second.nextCursor });
  assert.deepEqual(last, { receipts: paging.slice(40), nextCursor: null });
  await history(a, { before: {} }, 400);
  await history(c, { before: first.nextCursor }, 400);
  await pool.query("UPDATE players SET state=jsonb_set(state,'{_tradeHistory}',$1::jsonb) WHERE id=$2", [JSON.stringify(archived), a.id]);
  console.log("PASS private immutable history, writer/season persistence, replacement trades, duplicate confirmations and pagination");
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  const ids = users.map(u => u.id);
  if (ids.length) {
    await pool.query("DELETE FROM friendships WHERE player_id=ANY($1::int[]) OR friend_id=ANY($1::int[])", [ids]);
    await pool.query("DELETE FROM players WHERE id=ANY($1::int[])", [ids]);
  }
  await pool.end();
});
