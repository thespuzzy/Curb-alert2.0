const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
require.extensions[".ts"] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState, sanitizeState } = require("../src/lib/game/types.ts");
const { simulationOf, exportSimulation, replayInputs, pendingInputs, canonical } = require("../src/lib/game/simulation.ts");
const { REPLAY_VERSION } = require("../src/lib/game/replay-version.ts");
const { tickStreetEvents } = require("../src/lib/game/street-events-engine.ts");
const { INTERACTIVE_STEPS } = require("../src/lib/game/interactive-tutorial.ts");
const cb = { toast() {}, modal() {}, heist() {}, died() {}, busted() {} };
function pair(state = defaultState()) {
  const p = { id: 9821, state, lastSeen: new Date() }, sim = simulationOf(p);
  return { p, a: new Engine(p.id, structuredClone(state), 32, 32, cb, sim), b: new Engine(p.id, structuredClone(state), 32, 32, cb, sim) };
}
function parity(a, b, p) {
  replayInputs(b, pendingInputs(a), Date.now() + 300000, p.lastSeen.getTime() - 300000);
  assert.equal(canonical(a.state), canonical(b.state));
  assert.equal(canonical(exportSimulation(a).runtime), canonical(exportSimulation(b).runtime));
  assert.equal(exportSimulation(a).seed, exportSimulation(b).seed);
}
test("existing saves do not enroll again and new characters are explicitly enrolled", () => {
  const s = sanitizeState({ cash: 702, skills: { driving: 99 } });
  assert.equal(s.trainingStep, 6);
  assert.equal(s.cash, 702);
  const registration = fs.readFileSync(path.join(__dirname, "../src/app/api/auth/register/route.ts"), "utf8");
  assert.match(registration, /trainingStep: 0, _tutorialStep: 0/);
});
test("camera lesson progress/reward is journaled, persisted and paid once", () => {
  const { a, b, p } = pair({ ...defaultState(), trainingStep: 1 });
  for (let i = 0; i < 4; i++) a.trainingLook(90);
  assert.equal(a.state.trainingStep, 2);
  assert.equal(a.state.cash, 40 + INTERACTIVE_STEPS[1].rewardCash);
  a.trainingLook(180);
  parity(a, b, p);
  const simulation = exportSimulation(a);
  const resumed = new Engine(p.id, structuredClone(a.state), a.x, a.y, cb, simulation);
  resumed.trainingLook(180);
  assert.equal(resumed.state.cash, a.state.cash);
});
test("movement and real strikes advance training without granting fake reward commands", () => {
  const { a, b, p } = pair({ ...defaultState(), trainingStep: 0 });
  a.input.x = 1;
  for (let i = 0; i < 60; i++) a.update(.05);
  assert.equal(a.state.trainingStep, 1);
  parity(a, b, p);
  const combat = pair({ ...defaultState(), trainingStep: 3 });
  for (let i = 0; i < 3; i++) {
    combat.a.attack();
    for (let j = 0; j < 10; j++) combat.a.update(.05);
  }
  assert.equal(combat.a.state.trainingStep, 4);
  assert(combat.a.cars.some(c => c.model === "bicycle"));
  parity(combat.a, combat.b, combat.p);
});
test("training progress cannot be jumped by unknown inputs or out-of-range look values", () => {
  for (const event of [{ method: "completeTraining", args: [6] }, { method: "trainingLook", args: [Infinity] }, { method: "trainingLook", args: [360] }]) {
    const { a, p } = pair({ ...defaultState(), trainingStep: 0 });
    assert.throws(() => replayInputs(a, [{ ...event, at: p.lastSeen.getTime() }], Date.now(), p.lastSeen.getTime()), /Invalid gameplay input/);
  }
});
test("new street events and cooldowns survive reload without rerolling RNG", () => {
  const { a, b, p } = pair();
  // The first street event waits out the relaxed opening cooldown (120s) and
  // never overlaps a world event, so run until one actually starts.
  for (let i = 0; i < 20000 && !a.streetEvent; i++) a.update(.05);
  assert(a.streetEvent);
  parity(a, b, p);
  const sim = exportSimulation(a);
  const resumed = new Engine(p.id, structuredClone(a.state), a.x, a.y, cb, sim);
  assert.equal(canonical(exportSimulation(resumed)), canonical(sim));
});
test("wallet awards once and race gates require a real vehicle", () => {
  const { a } = pair();
  a.streetEvent = { id: "wallet", kind: "lost_wallet", title: "Wallet", desc: "", x: a.x, y: a.y, startedAt: 0, expiresAt: 60, reward: 180, done: false, gates: [], gateIndex: 0, npcId: null, dealerId: null, curbId: null };
  tickStreetEvents(a, .05); tickStreetEvents(a, .05);
  assert.equal(a.state.cash, 220);
  a.streetEvent = { id: "race", kind: "street_race", title: "Race", desc: "", x: a.x, y: a.y, startedAt: 0, expiresAt: 60, reward: 420, done: false, gates: [{ x: a.x, y: a.y }], gateIndex: 0, npcId: null, dealerId: null, curbId: null };
  tickStreetEvents(a, .05);
  assert.equal(a.streetEvent.gateIndex, 0);
});
test("missing event NPCs do not prove a takedown", () => {
  const { a } = pair();
  a.streetEvent = { id: "mug", kind: "mugging", title: "Mugging", desc: "", x: a.x, y: a.y, startedAt: 0, expiresAt: 60, reward: 260, done: false, gates: [], gateIndex: 0, npcId: 999999, dealerId: null, curbId: null };
  tickStreetEvents(a, .05);
  assert.equal(a.state.cash, 40);
  assert.equal(a.streetEvent, null);
});
test("the previous release runtime migrates without changing committed world or assets", () => {
  const { a, p } = pair();
  a.update(.05);
  const sim = exportSimulation(a);
  sim.replayVersion = { protocol: 5, rules: 8 };
  const migrated = simulationOf({ ...p, state: { ...a.state, _simulation: sim } });
  assert.deepEqual(migrated.replayVersion, REPLAY_VERSION);
  assert.deepEqual(migrated.runtime, sim.runtime);
  assert.equal(migrated.seed, sim.seed);
  sim.runtime.streetEventCd = -1;
  assert.throws(() => simulationOf({ ...p, state: { ...a.state, _simulation: sim } }), e => e.code === "SAVE_RUNTIME_INCOMPATIBLE");
});
test("real combat records a replayed strike, not arbitrary remote damage", () => {
  const { a, b, p } = pair();
  a.attack();
  assert.equal(a.lastStrike.serial, 1);
  a.attack();
  assert.equal(a.lastStrike.serial, 1, "cooldown does not create a usable strike");
  parity(a, b, p);
});
test("guest preview interception and training bypasses are not shipped", () => {
  const entry = fs.readFileSync(path.join(__dirname, "../src/main.tsx"), "utf8");
  assert(!entry.includes("installOfflinePreview") && !entry.includes("preview/offline-api"));
  for (const name of ["Tutorial", "InteractiveTutorialHud"]) {
    const source = fs.readFileSync(path.join(__dirname, `../src/components/${name}.tsx`), "utf8");
    assert.doesNotMatch(source, /onSkipAll|Skip Step|Skip All|Skip to Streets/);
    assert(!source.includes("state.cash +="));
  }
});
