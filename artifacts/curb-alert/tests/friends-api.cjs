const { assert, pool, api, list, send, action, privatePending, createUsers, cleanup } = require("./friends-support.cjs");
require("./game-fixtures.cjs");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
async function mapPeer(a, b) {
  await pool.query("UPDATE players SET last_seen=NOW() WHERE id=$1", [b.id]);
  const snapshot = await api("POST", "join", { token: a.token });
  const synced = await api("POST", "sync", { token: a.token, state: snapshot.state,
    saveVersion: snapshot.saveVersion, inputs: [], replayVersion: REPLAY_VERSION });
  return synced.others.find(p => p.id === b.id);
}
async function main() {
  const [a, b, c] = await createUsers();
  await api("POST", "friends", { token: "invalid", name: b.name }, 401);
  await api("GET", "friends?token=invalid", null, 401);
  await api("POST", "friends", null, 401);
  await send(a, a, 400);
  await send(a, { name: "NoSuchPal99999" }, 404);
  await action(b, "preferences", { allowInvites: false });
  await Promise.all(Array.from({ length: 5 }, () => send(a, { name: b.name.toLowerCase() })));
  privatePending(await list(a), "outgoing", b);
  privatePending(await list(b), "incoming", a);
  assert.equal((await mapPeer(a, b)).friend, false, "pending peers remain ordinary public players, not green friends");
  const requestId = (await list(b)).incoming[0].id;
  assert.equal((await send(b, a)).status, "incoming", "crossed requests never auto-accept");
  await action(a, "accept", { requestId }, 404);
  await action(a, "decline", { requestId }, 404);
  await action(b, "cancel", { requestId }, 404);
  await action(c, "accept", { requestId }, 404);
  await action(b, "accept", { requestId: "bad" }, 400);
  await action(b, "decline", { requestId });
  assert.deepEqual((await list(a)).outgoing, []);
  await action(b, "accept", { requestId }, 404);
  await send(a, b);
  const cancelledId = (await list(a)).outgoing[0].id;
  await action(a, "cancel", { requestId: cancelledId });
  await send(a, b);
  await action(b, "accept", { requestId: cancelledId }, 404);
  // A block clears both incoming and outgoing requests and is serialized with
  // repeated sends/accepts by the same ordered participant locks.
  const blockedId = (await list(b)).incoming[0].id;
  await action(b, "block", { targetId: a.id });
  await Promise.all(Array.from({ length: 5 }, () => send(a, b, 403)));
  await send(b, a, 403);
  await action(b, "accept", { requestId: blockedId }, 404);
  assert.deepEqual((await list(a)).outgoing, []);
  assert.deepEqual((await list(b)).incoming, []);
  assert.equal((await list(b)).allowInvites, false);
  await action(b, "unblock", { targetId: a.id });
  assert.deepEqual((await list(a)).friends, [], "unblocking does not restore a request or friend");
  await send(b, a);
  await action(b, "block", { targetId: a.id });
  assert.deepEqual((await list(b)).outgoing, []);
  await action(b, "unblock", { targetId: a.id });
  // Race a block against requests in both directions; none may survive.
  await Promise.all([action(b, "block", { targetId: a.id }),
    ...Array.from({ length: 5 }, async () => {
      const r = await fetch(`${require("./friends-support.cjs").base}/api/friends`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: a.token, name: b.name }) });
      assert([200, 403].includes(r.status));
    })]);
  assert.deepEqual((await list(a)).outgoing, []);
  await action(b, "unblock", { targetId: a.id });
  await send(a, b);
  const acceptedId = (await list(b)).incoming[0].id;
  await action(b, "accept", { requestId: acceptedId });
  const accepted = await list(a);
  assert.equal(accepted.friends[0].id, b.id);
  assert.equal(typeof accepted.friends[0].district, "string");
  assert.equal(typeof accepted.friends[0].x, "number");
  assert.equal((await list(b)).friends[0].id, a.id);
  assert.equal((await mapPeer(a, b)).friend, true, "only accepted peers get friend map markers");
  assert.equal((await list(b)).allowInvites, false, "friend acceptance preserves trade opt-out");
  assert.equal((await send(a, b)).status, "friends");
  assert.deepEqual((await list(a)).outgoing, []);
  // Existing reciprocal rows survive unchanged; no migration revokes old friends.
  await pool.query("INSERT INTO friendships(player_id,friend_id) VALUES ($1,$2),($2,$1)", [a.id, c.id]);
  assert((await list(a)).friends.some(f => f.id === c.id));
  await api("DELETE", "friends", { token: a.token, friendId: b.id });
  assert.deepEqual((await list(b)).friends, []);
  await send(a, b);
  privatePending(await list(b), "incoming", a);
  // Even stale rows cannot be accepted through a block.
  await action(b, "block", { targetId: a.id });
  const { rows: [stale] } = await pool.query("INSERT INTO friend_requests(sender_id,recipient_id) VALUES($1,$2) RETURNING id", [a.id, b.id]);
  await action(b, "accept", { requestId: stale.id }, 403);
  await send(a, b, 403);
  assert.deepEqual((await list(b)).friends, []);
  console.log("PASS friendship API: consent, role authorization, duplicates/crossed requests, decline/cancel, stale IDs, blocks/races, location privacy, legacy friends, trade preferences");
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(cleanup);
