const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./game-fixtures.cjs");
const { tradeSafety, inviteRejection, inviteRetryAt, recordInvite, recordDecline,
  INVITE_WINDOW_MS, DECLINE_WINDOW_MS } = require("../src/lib/server/trade-safety.ts");
const state = safety => ({ _tradeSafety: safety });

test("privacy is opt-out, blocks are bilateral, and friendship cannot override preferences", () => {
  assert.equal(tradeSafety(null).allowInvites, true);
  assert.equal(inviteRejection({}, 1, {}, 2), null);
  assert.match(inviteRejection(state({ blocked: [2] }), 1, {}, 2), /blocked/);
  assert.match(inviteRejection({}, 1, state({ blocked: [1] }), 2), /blocked/);
  assert.match(inviteRejection({}, 1, state({ allowInvites: false }), 2), /not accepting/);
});

test("invites have a durable 30-second gap and five-per-ten-minute budget", () => {
  const now = 2_000_000;
  let raw = {};
  for (let i = 0; i < 5; i++) raw = state(recordInvite(raw, now + i * 30_000));
  assert.equal(inviteRetryAt(raw, 2, now + 120_001), now + INVITE_WINDOW_MS);
  assert.equal(inviteRetryAt(raw, 3, now + 120_001), now + INVITE_WINDOW_MS);
  assert(inviteRetryAt(raw, 2, now + INVITE_WINDOW_MS) <= now + INVITE_WINDOW_MS);
  assert.equal(recordInvite(raw, now + INVITE_WINDOW_MS * 2).sent.length, 1);
});

test("declines escalate per recipient and reset after a day without mutating prior state", () => {
  const now = DECLINE_WINDOW_MS * 2;
  const original = state({ declines: {} });
  const one = state(recordDecline(original, 2, now));
  assert.deepEqual(original._tradeSafety.declines, {});
  assert.equal(inviteRetryAt(one, 2, now), now + 5 * 60_000);
  assert.equal(inviteRetryAt(one, 3, now), 0);
  const two = state(recordDecline(one, 2, now + 5 * 60_000));
  assert.equal(two._tradeSafety.declines["2"].until, now + 35 * 60_000);
  const three = state(recordDecline(two, 2, now + 35 * 60_000));
  assert.equal(three._tradeSafety.declines["2"].count, 3);
  assert.equal(three._tradeSafety.declines["2"].until, now + 35 * 60_000 + DECLINE_WINDOW_MS);
  const later = recordDecline(three, 2, now + 36 * 60_000 + DECLINE_WINDOW_MS);
  assert.equal(later.declines["2"].count, 1);
});
