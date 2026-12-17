const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
require("./game-fixtures.cjs");
const { defaultState } = require("../src/lib/game/types.ts");
const { currentSeason } = require("../src/lib/season.ts");

test("a failed second completion write rolls back both inventories and receipts; retry commits once", async () => {
  const now = Date.now();
  const trade = { id: "atomic-receipt", inviter: 1, recipient: 2, names: ["A", "B"],
    status: "negotiating", revision: 2, offers: [{ phone: 1 }, {}],
    confirmed: [true, false], versions: [5, 5], seen: [now, now], created: now };
  let rows = [1, 2].map(id => ({ id, name: id === 1 ? "A" : "B", season: currentSeason(),
    state: { ...defaultState(), inventory: id === 1 ? { phone: 1 } : {},
      _saveVersion: 5, _trade: structuredClone(trade), _tradeHistory: [] } }));
  let failSecond = true;
  let writes = 0;
  const db = {
    async transaction(work) {
      const before = structuredClone(rows);
      const locked = structuredClone(rows);
      writes = 0;
      const tx = {
        select() {
          return { from: () => ({ where: () => ({ orderBy: () => ({ for: async () => locked }) }) }) };
        },
        update() {
          return { set: values => ({ where: async () => {
            if (++writes === 2 && failSecond) throw new Error("Injected second inventory write failure");
            // The completion handler writes in inviter/recipient order.
            rows[writes - 1] = { ...rows[writes - 1], ...structuredClone(values) };
          } }) };
        },
      };
      try { return await work(tx); }
      catch (error) { rows = before; throw error; }
    },
  };
  const originalLoad = Module._load;
  let handler;
  Module._load = function(request, parent, isMain) {
    if (request === "@/db") return { db };
    if (request === "@/lib/server/players") return { getPlayerByToken: async () => ({ player: structuredClone(rows[1]) }) };
    if (request === "@/lib/server/gameplay") return { compatibilityResponse: () => assert.fail("No replay compatibility check on completion") };
    if (request === "next/server") return { NextResponse: Response };
    if (request.startsWith("@/")) request = path.resolve(__dirname, "../../api-server/src/legacy", request.slice(2)) + ".ts";
    return originalLoad.call(this, request, parent, isMain);
  };
  try { handler = require("../../api-server/src/legacy/api/trade/route.ts").POST; }
  finally { Module._load = originalLoad; }
  const confirm = () => handler(new Request("http://test/api/trade", {
    method: "POST", body: JSON.stringify({ action: "confirm", token: "test-token",
      id: trade.id, revision: trade.revision, saveVersion: 5 }),
  }));
  const before = structuredClone(rows);
  await assert.rejects(confirm(), /Injected second/);
  assert.equal(writes, 2, "fault happens only after the first participant write");
  assert.deepEqual(rows, before, "neither inventory, version nor receipt survives a failed transfer");
  failSecond = false;
  assert.equal((await confirm()).status, 200);
  assert.deepEqual(rows[0].state.inventory, {});
  assert.deepEqual(rows[1].state.inventory, { phone: 1 });
  assert.equal(rows[0].state._tradeHistory.length, 1);
  assert.equal(rows[1].state._tradeHistory.length, 1);
  assert.equal(rows[0].state._tradeHistory[0].completedAt, rows[1].state._tradeHistory[0].completedAt);
  const committed = structuredClone(rows);
  assert.equal((await confirm()).status, 200);
  assert.equal(writes, 0, "duplicate confirmation performs no completion writes");
  assert.deepEqual(rows, committed);
});
