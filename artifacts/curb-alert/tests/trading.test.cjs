const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./game-fixtures.cjs");
const { defaultState } = require("../src/lib/game/types.ts");
const { activeTrade, tradeLocks, validateOffer, exchangeItems, completionReceipt,
  tradeHistoryOf, tradeHistoryMetadata, tradeHistoryPage } = require("../src/lib/game/trading.ts");
const { PlayerSaves } = require("../src/lib/game/player-saves.ts");

test("offers accept only owned integer quantities of known carried non-food items", () => {
  const owned = { phone: 2, food_apple: 1, hotdog: 1 };
  assert.deepEqual(validateOffer({ phone: 2 }, owned), { phone: 2 });
  assert.deepEqual(validateOffer({}, owned), {});
  for (const offer of [null, [], { phone: 3 }, { phone: 0 }, { phone: -1 }, { phone: 1.5 },
    { phone: Infinity }, { food_apple: 1 }, { hotdog: 1 }, { constructor: 1 }, { bogus: 1 }]) {
    assert.throws(() => validateOffer(offer, owned));
  }
});

test("exchange checks both net bag capacities, never mutates sources, and supports gifts", () => {
  const a = { ...defaultState(), inventory: { fridge: 1 } };
  const b = { ...defaultState(), inventory: { cans: 29 } };
  assert.throws(() => exchangeItems(a, b, [{ fridge: 1 }, {}]), /capacity/);
  assert.deepEqual(exchangeItems(a, b, [{ fridge: 1 }, { cans: 20 }]), [{ cans: 20 }, { cans: 9, fridge: 1 }]);
  assert.deepEqual(a.inventory, { fridge: 1 });
  assert.deepEqual(b.inventory, { cans: 29 });
  assert.throws(() => exchangeItems(a, b, [{}, {}]), /at least one/);
  assert.deepEqual(exchangeItems({ ...a, inventory: { phone: 1 } }, defaultState(), [{ phone: 1 }, {}]), [{}, { phone: 1 }]);
});

test("only the inviter locks before acceptance, both lock after it, and expired trades unlock", () => {
  const now = Date.now();
  const t = { inviter: 1, status: "invited", created: now, seen: [now, 0] };
  assert.equal(activeTrade(t, now), true);
  assert.equal(tradeLocks({ _trade: t }, 1), true);
  assert.equal(tradeLocks({ _trade: t }, 2), false);
  t.status = "negotiating"; t.seen[1] = now;
  assert.equal(tradeLocks({ _trade: t }, 2), true);
  assert.equal(activeTrade(t, now + 30001), false);
  t.status = "completed";
  assert.equal(activeTrade(t, now), false);
});

test("trade writer saves before inviting, freezes saves, and reloads rather than rebasing transferred inventory", async () => {
  const original = global.fetch;
  const requests = [], messages = [];
  const engine = { myId: 1, state: { inventory: { phone: 1 } }, x: 0, y: 0, angle: 0, paused: true };
  let completed = false;
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    requests.push({ url, body });
    if (url === "/api/sync") return Response.json({ saveVersion: 5 });
    return Response.json({ saveVersion: completed ? 6 : 5,
      trade: { id: "t", inviter: 1, status: completed ? "completed" : "invited" } });
  };
  try {
    const saves = new PlayerSaves(engine, "test-token", 4, msg => messages.push(msg));
    await saves.trade("invite", { targetId: 2 });
    assert.equal(requests[0].url, "/api/sync");
    assert.equal(requests[1].body.saveVersion, 5);
    assert.equal(saves.tradeHeld, true);
    await assert.rejects(saves.sync(), /trade/);
    assert.equal(requests.length, 2);
    completed = true;
    await saves.trade("poll");
    assert.equal(saves.blocked, true);
    assert.equal(engine.paused, true);
    assert.match(messages[0], /Trade completed/);
    assert.deepEqual(engine.state.inventory, { phone: 1 }, "no transfer revision is attached to the old snapshot");
    await assert.rejects(saves.sync(), /Reload/);
    const reloaded = new PlayerSaves(engine, "test-token", 6, () => assert.fail("already-loaded completion must not cause a reload loop"));
    await reloaded.trade("poll");
    assert.equal(reloaded.blocked, false);
  } finally { global.fetch = original; }
});

test("server trade lock pauses a reconnected writer without turning it into a stale-save retry", async () => {
  const original = global.fetch;
  const engine = { myId: 1, state: {}, x: 0, y: 0, angle: 0, paused: false };
  const statuses = [];
  const saves = new PlayerSaves(engine, "test-token", 3, () => assert.fail(), status => statuses.push(status));
  global.fetch = async () => Response.json({ code: "TRADE_LOCKED", error: "Open Friends" }, { status: 409 });
  try {
    await assert.rejects(saves.sync(), /Friends/);
    assert.equal(engine.paused, true);
    assert.equal(saves.tradeHeld, true);
    assert.deepEqual(statuses, ["trading"]);
    global.fetch = async () => Response.json({ trade: { id: "t", status: "cancelled" }, saveVersion: 3 });
    await saves.trade("poll");
    assert.equal(engine.paused, false);
    assert.equal(saves.tradeHeld, false);
    assert.equal(saves.blocked, false);
  } finally { global.fetch = original; }
});

test("completion receipts are participant-only immutable offer snapshots, including gifts", () => {
  const t = { id: "gift", inviter: 1, recipient: 2, names: ["Sender", "Receiver"],
    status: "completed", offers: [{ phone: 2 }, {}] };
  const sent = completionReceipt(t, 1, 12345), received = completionReceipt(t, 2, 12345);
  assert.deepEqual(sent, { id: "gift", peerId: 2, peerName: "Receiver", completedAt: 12345, sent: { phone: 2 }, received: {} });
  assert.deepEqual(received.sent, {});
  assert.deepEqual(received.received, { phone: 2 });
  t.offers[0].phone = 99;
  assert.equal(sent.sent.phone, 2);
  assert.equal(received.received.phone, 2);
  assert.throws(() => completionReceipt(t, 3, 12345), /participants/);
  assert.throws(() => completionReceipt({ ...t, status: "cancelled" }, 1, 12345), /participants/);
});

test("history pagination preserves older records across new completions and rejects foreign cursors", () => {
  assert.deepEqual(tradeHistoryOf(null), []);
  const history = Array.from({ length: 45 }, (_, i) => ({ id: String(45 - i) }));
  const raw = { _tradeHistory: history };
  assert.deepEqual(tradeHistoryMetadata(raw), { _tradeHistory: history });
  const first = tradeHistoryPage(raw);
  assert.equal(first.receipts.length, 20);
  assert.equal(first.nextCursor, "26");
  const newer = { _tradeHistory: [{ id: "46" }, ...history] };
  const second = tradeHistoryPage(newer, first.nextCursor);
  assert.equal(second.receipts[0].id, "25");
  const last = tradeHistoryPage(newer, second.nextCursor);
  assert.equal(last.receipts.length, 5);
  assert.equal(last.nextCursor, null);
  assert.throws(() => tradeHistoryPage(raw, "foreign"), /Refresh/);
});

test("history reads never acknowledge versions, release holds, resume gameplay or require an unblocked writer", async () => {
  const original = global.fetch;
  const engine = { myId: 1, state: {}, paused: true };
  const saves = new PlayerSaves(engine, "test-token", 3, () => assert.fail());
  saves.tradeHeld = true;
  saves.blocked = true;
  global.fetch = async (url, options) => {
    assert.equal(url, "/api/trade");
    assert.deepEqual(JSON.parse(options.body), { action: "history", token: "test-token", before: "cursor" });
    return Response.json({ receipts: [], nextCursor: null, saveVersion: 999 });
  };
  try {
    assert.deepEqual((await saves.tradeHistory("cursor")).receipts, []);
    assert.equal(saves.tradeHeld, true);
    assert.equal(saves.blocked, true);
    assert.equal(engine.paused, true);
    assert.equal(saves.version, 3);
    global.fetch = async () => Response.json({ error: "unauthorized" }, { status: 401 });
    await assert.rejects(saves.tradeHistory(), /unauthorized/);
  } finally { global.fetch = original; }
});
