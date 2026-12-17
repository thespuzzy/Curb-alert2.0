import assert from 'node:assert/strict';
import { Engine } from '../src/lib/game/engine';
import { getWorld } from '../src/lib/game/world';
import { defaultState } from '../src/lib/game/types';
import { rollHeist } from '../src/lib/game/heist';
import { inSimulation } from '../src/lib/game/simulation-random';
const cb = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
const w = getWorld(), house = w.buildings.find(b => b.kind === 'house')!;
const e = new Engine(10, defaultState(), house.doorX, house.doorY + 15, cb);
assert.equal(e.beginBreakIn(house), null);
const br = e.breaking!;
// Merely waiting no longer bypasses the lockpicking challenge.
e.updateBreaking(br.need + 1);
assert.ok(e.breaking); assert.equal(e.heist, null);
for (let pin = 0; pin < 3; pin++) {
  while (e.lockpickPosition() < .33 || e.lockpickPosition() > .67 || br.t - (br.lastAttempt ?? -1) < .35) br.t += .02;
  assert.match(e.pickLock(), /Pin set/);
}
e.updateBreaking(.01);
assert.ok(e.heist); assert.equal(e.breaking, null);
const h = rollHeist(house, { alarm: false, timeLimit: 30 });
e.heist = h;
h.startedAt = 1000; h.lastMoveAt = 1000; h.playerX = 50; h.playerY = 84;
const spot = h.loot[0]; spot.x = 80; spot.y = 84;
assert.equal(e.lootInReach(spot), false);
assert.match(e.takeLoot(spot)!, /closer/);
for (let i = 1; i <= 5; i++) inSimulation(() => .5, 1000 + i * 200, () => e.moveHeist(1, 0));
assert.equal(e.lootInReach(spot), true);
assert.equal(e.takeLoot(spot), null);
console.log('Lockpicking, time requirement, interior movement and loot reach passed.');

// Replaying the move and loot inputs must enforce proximity on the server too.
import { REPLAY_VERSION, RUNTIME_VERSION } from '../src/lib/game/replay-version';
import { exportSimulation, replayInputs } from '../src/lib/game/simulation';
const at = Date.now();
const sim = { replayVersion: REPLAY_VERSION, runtimeVersion: RUNTIME_VERSION, seed: 123, at, credit: 1 };
const base = new Engine(20, defaultState(), house.doorX, house.doorY + 15, cb, sim);
const hi = rollHeist(house, { alarm: false, timeLimit: 30 });
hi.startedAt = at; hi.lastMoveAt = at; hi.playerX = 50; hi.playerY = 84;
hi.loot = [{ id: 0, key: 'cash', qty: 10, x: 80, y: 84, taken: false }];
base.heist = hi; base.paused = true;
const snapshot = exportSimulation(base);
const verify = () => new Engine(20, defaultState(), house.doorX, house.doorY + 15, cb, structuredClone(snapshot));
assert.throws(() => replayInputs(verify(), [{ method: 'takeLoot', args: [0], at: at + 2000 }], at + 3000, at));
const server = verify();
const steps = Array.from({ length: 5 }, (_, i) => ({ method: 'moveHeist', args: [1, 0], at: at + (i + 1) * 200 }));
replayInputs(server, [...steps, { method: 'takeLoot', args: [0], at: at + 2000 }], at + 3000, at);
assert.equal(server.state.cash, defaultState().cash + 10);
console.log('Server replay rejects remote loot and accepts reachable loot.');
