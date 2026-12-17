const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), ts = require("typescript");
require.extensions[".ts"] = (m,f) => m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"), {
  compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText,f);
const { Engine } = require("../src/lib/game/engine.ts");
const { defaultState } = require("../src/lib/game/types.ts");
const { hidingSpots, clearPoliceSight } = require("../src/lib/game/hiding.ts");
const { getWorld, collidesBuilding } = require("../src/lib/game/world.ts");
const world = getWorld();
const make = () => new Engine(1,defaultState(),world.spawn.x,world.spawn.y,
  {toast(){},modal(){},heist(){},died(){},busted(){}});

test("buildings occlude police vision; empty streets do not", () => {
  const w = { buildings:[{x:20,y:10,w:3,h:30}] };
  assert.equal(clearPoliceSight(w,{x:0,y:20},{x:50,y:20}),false);
  assert.equal(clearPoliceSight(w,{x:0,y:0},{x:50,y:0}),true);
  assert.equal(clearPoliceSight(w,{x:21,y:0},{x:21,y:50}),false);
});
test("bush locations are shared, accessible, and dumpsters retain their identities", () => {
  const spots = hidingSpots(world);
  assert(spots.some(s=>s.kind==="bush"));
  for (const s of spots.filter(s=>s.kind==="bush")) assert.equal(collidesBuilding(world,s.x,s.y,18),null);
  assert.equal(spots.filter(s=>s.kind==="dumpster").length,world.trash.filter(b=>b.kind==="dumpster").length);
});
test("police seeing you block hiding; concealment loses stars and close search reveals you", () => {
  for (const kind of ["bush","dumpster"]) {
    const e = make(), spot = hidingSpots(world).find(s=>s.kind===kind);
    e.x=spot.x; e.y=spot.y; e.state.stars=2; e.chaseMax=2;
    e.npcs=[{kind:"cop",mode:"chase",x:e.x,y:e.y+10}];
    assert.equal(e.tryHide(spot),false);
    e.npcs=[];
    assert.equal(e.tryHide(spot),true);
    e.updateWanted(9.1);
    assert.equal(e.state.stars,1);
    e.updateWanted(9.1);
    assert.equal(e.state.stars,0);
    e.hiding=null; e.state.stars=2;
    assert.equal(e.tryHide(spot),true);
    e.npcs=[{kind:"cop",mode:"chase",x:e.x,y:e.y}];
    e.updateWanted(.1);
    assert.equal(e.hiding,null);
    assert.equal(e.state.stars,2);
  }
});
test("hiding cannot be used while driving; movement, attacking and leaving break concealment", () => {
  const e=make(), spot=hidingSpots(world).find(s=>s.kind==="bush");
  e.x=spot.x;e.y=spot.y;e.car={model:"beater"};
  assert.equal(e.tryHide(spot),false);
  e.car=null; e.tryHide(spot); e.attack(); assert.equal(e.hiding,null);
  e.tryHide(spot); e.computeTarget(); assert.equal(e.target.type,"unhide");
  e.interact(); assert.equal(e.hiding,null);
  e.tryHide(spot); e.keys.add("d"); e.update(.02); assert.equal(e.hiding,null);
});
test("chop mission waits for a car, routes to correct district, ignores bicycles and cancels cleanly", () => {
  const e=make();
  assert.equal(e.selectMission("es4"),true);
  assert.equal(e.navigation.active,false);
  assert.match(e.missionInstruction(),/steal a car/);
  e.car=e.newCar("bicycle",e.x,e.y,0,"player");
  e.updateMissionGuidance(); assert.equal(e.navigation.active,false);
  e.car=e.newCar("beater",e.x,e.y,0,"player");
  e.updateMissionGuidance();
  assert.equal(e.navigation.active,true);
  assert(e.navigation.route);
  assert.match(e.navigation.label,/Chop Shop Hustle/);
  const goal=e.navigation.destination;
  assert(world.buildings.some(b=>b.kind==="pawn" && b.district==="eastside" && b.doorX===goal.x));
  e.navigation.start(world,e);
  assert.equal(e.navigation.label,"Home");
  assert.equal(e.navigation.destination,null);
  e.cancelMission(); assert.equal(e.activeMissionId,null);
  assert.equal(e.selectMission("no-such-mission"),false);
  e.state.done.push("es4"); assert.equal(e.selectMission("es4"),false);
});
test("selected mission rewards still complete once and clear guidance", () => {
  const e=make(), shop=world.buildings.find(b=>b.kind==="pawn" && b.district==="downtown");
  e.x=shop.doorX;e.y=shop.doorY+18;
  e.car=e.newCar("beater",e.x,e.y,0,"player");
  e.cars.push(e.car); e.selectMission("dt4");
  e.chopCar(shop); e.updateMissionGuidance();
  assert(e.state.done.includes("dt4")); assert.equal(e.activeMissionId,null);
  const cash=e.state.cash;
  e.emit("chop"); assert.equal(e.state.cash,cash);
});
test("Remy's errands stay locked until loyalty is earned, then count city-wide once", () => {
  const { MISSIONS } = require("../src/lib/game/types.ts");
  const toasts = [];
  const e = new Engine(1, { ...defaultState(), cash: 100000 }, world.spawn.x, world.spawn.y,
    { toast(m) { toasts.push(m); }, modal(){}, heist(){}, died(){}, busted(){} });
  const remy = world.dealers.find(d => d.id === "tweety");
  const errands = MISSIONS.filter(m => m.dealerId === "tweety" && m.minLoyalty);
  assert.equal(errands.length, 3);
  const runner = errands.find(m => m.type === "steal"), chop = errands.find(m => m.type === "chop");
  // Locked: cannot be tracked and events do not count.
  assert.equal(e.selectMission(runner.id), false);
  e.emit("steal");
  assert.equal(e.state.missions[runner.id], undefined);
  // Buying earns loyalty and announces the unlock exactly once.
  for (let i = 0; i < 3; i++) e.buyFromDealer(remy, 5);
  assert(e.state.loyalty.tweety >= 5 && e.state.loyalty.tweety < 8);
  assert.equal(toasts.filter(t => t.includes("Remy: Errand Runner")).length, 1);
  assert.equal(e.selectMission(runner.id), true);
  assert.equal(e.selectMission(chop.id), false, "higher tier still locked");
  // Errands count anywhere, not just near Remy or in his district.
  const cash = e.state.cash;
  e.emit("steal"); e.emit("steal"); e.emit("steal");
  assert(e.state.done.includes(runner.id));
  assert.equal(e.state.cash, cash + runner.reward);
  assert.equal(e.state.missions[runner.id], 2);
  assert.match(e.missionInstruction() || "Counts anywhere", /anywhere|^$/);
  // Other dealers' loyalty never unlocks Remy's jobs.
  const other = make(); other.state.loyalty.spooky = 10;
  assert.equal(other.selectMission(runner.id), false);
});
